import http from 'node:http';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const DEFAULT_PORT = Number(process.env.MP_PORT || 8787);
const DEFAULT_HOST = process.env.MP_HOST || '127.0.0.1';
const WS_MAGIC_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

export const OPCODE_CONTINUATION = 0x0;
export const OPCODE_TEXT = 0x1;
export const OPCODE_BINARY = 0x2;
export const OPCODE_CLOSE = 0x8;
export const OPCODE_PING = 0x9;
export const OPCODE_PONG = 0xa;

export const MAX_PAYLOAD_BYTES = 4096;
export const MAX_STASH_BYTES = 16384;
export const MAX_WRITABLE_BUFFER = 65536;
export const MAX_PLAYERS_PER_ROOM = 64;
export const ROOM_TICK_INTERVAL_MS = 50; // 20Hz 批量房间同步
export const HEARTBEAT_INTERVAL_MS = 30000;
const RATE_LIMIT_REFILL_PER_SEC = 40;
const RATE_LIMIT_BURST = 60;
const MAX_COORD_ABS = 50000;
const MAX_ID_LENGTH = 64;
const MAX_ANIM_LENGTH = 32;

const ALLOWED_ORIGINS = (process.env.MP_ALLOWED_ORIGINS || '')
  .split(',')
  .map((v) => v.trim())
  .filter(Boolean);

export function encodeFrame(payloadBuf, opcode = OPCODE_TEXT) {
  const len = payloadBuf.length;
  let header;
  if (len < 126) {
    header = Buffer.from([0x80 | opcode, len]);
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | opcode;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | opcode;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payloadBuf]);
}

export function encodeCloseFrame(code = 1000, reason = '') {
  const reasonBuf = Buffer.from(reason, 'utf8');
  const payload = Buffer.allocUnsafe(2 + reasonBuf.length);
  payload.writeUInt16BE(code, 0);
  reasonBuf.copy(payload, 2);
  return encodeFrame(payload, OPCODE_CLOSE);
}

// RFC 6455 严格帧解析：强制校验客户端掩码、限制载荷上限防 OOM DoS、保留 fin 位支持分片
export function parseFrames(buffer, onFrame, options = {}) {
  const maxPayload = options.maxPayload ?? MAX_PAYLOAD_BYTES;
  const requireMask = options.requireMask !== false;
  let offset = 0;

  while (offset + 2 <= buffer.length) {
    const first = buffer[offset];
    const second = buffer[offset + 1];
    const fin = (first & 0x80) !== 0;
    const rsv = first & 0x70;
    const opcode = first & 0x0f;
    const masked = (second & 0x80) !== 0;
    let payloadLen = second & 0x7f;
    let headerLen = 2;

    if (rsv !== 0) {
      return { errorCode: 1002, errorReason: 'Reserved bits must be 0', remaining: Buffer.alloc(0) };
    }
    if (requireMask && !masked) {
      return { errorCode: 1002, errorReason: 'Client frames must be masked', remaining: Buffer.alloc(0) };
    }

    if (payloadLen === 126) {
      if (offset + 4 > buffer.length) break;
      payloadLen = buffer.readUInt16BE(offset + 2);
      headerLen = 4;
    } else if (payloadLen === 127) {
      if (offset + 10 > buffer.length) break;
      const lenBig = buffer.readBigUInt64BE(offset + 2);
      if (lenBig > BigInt(maxPayload)) {
        return { errorCode: 1009, errorReason: 'Payload too large', remaining: Buffer.alloc(0) };
      }
      payloadLen = Number(lenBig);
      headerLen = 10;
    }

    if (payloadLen > maxPayload) {
      return { errorCode: 1009, errorReason: 'Payload too large', remaining: Buffer.alloc(0) };
    }

    const maskLen = masked ? 4 : 0;
    const totalLen = headerLen + maskLen + payloadLen;
    if (offset + totalLen > buffer.length) break;

    const payloadStart = offset + headerLen + maskLen;
    const payload = Buffer.allocUnsafe(payloadLen);
    if (masked) {
      const maskOffset = offset + headerLen;
      for (let i = 0; i < payloadLen; i++) {
        payload[i] = buffer[payloadStart + i] ^ buffer[maskOffset + (i & 3)];
      }
    } else {
      buffer.copy(payload, 0, payloadStart, payloadStart + payloadLen);
    }

    onFrame({ fin, opcode, payload });
    offset += totalLen;
  }

  return { errorCode: null, errorReason: '', remaining: buffer.subarray(offset) };
}

function clampFinite(value, fallback, min, max) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, value));
}

function sanitizeId(raw, fallback) {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_ID_LENGTH) return fallback;
  return /^[a-zA-Z0-9_-]+$/.test(trimmed) ? trimmed : fallback;
}

function sanitizeAnimation(raw, fallback) {
  if (typeof raw !== 'string') return fallback;
  const upper = raw.trim().toUpperCase();
  if (!upper || upper.length > MAX_ANIM_LENGTH) return fallback;
  return /^[A-Z0-9_]+$/.test(upper) ? upper : fallback;
}

function sanitizeEmissiveFace(raw, fallback) {
  if (!Array.isArray(raw) || raw.length !== 4) return fallback;
  return [
    clampFinite(raw[0], fallback[0], 0, 10),
    clampFinite(raw[1], fallback[1], 0, 10),
    clampFinite(raw[2], fallback[2], 0, 10),
    Math.floor(clampFinite(raw[3], fallback[3], 0, 15)),
  ];
}

// 严格白名单校验，杜绝原型污染（__proto__ / constructor）与任意字段注入
export function sanitizeCharacterState(rawData, existing = null) {
  const base = existing || {
    id: '',
    x: 0,
    y: 0,
    z: 0,
    direction: 0,
    animation: 'IDLE',
    color: 0x242424,
    emissiveAndFaceIndex: [1.5, 0, 0, 0],
    isSamsy: false,
    timestamp: 0,
  };
  const data = rawData && typeof rawData === 'object' ? rawData : {};

  const id = existing ? existing.id : sanitizeId(data.id, '');
  if (!id) return null;

  return {
    id,
    x: clampFinite(data.x, base.x, -MAX_COORD_ABS, MAX_COORD_ABS),
    y: clampFinite(data.y, base.y, -MAX_COORD_ABS, MAX_COORD_ABS),
    z: clampFinite(data.z, base.z, -MAX_COORD_ABS, MAX_COORD_ABS),
    direction: clampFinite(data.direction, base.direction, -Math.PI * 4, Math.PI * 4),
    animation: sanitizeAnimation(data.animation, base.animation),
    color: Math.floor(clampFinite(data.color, base.color, 0, 0xffffff)),
    emissiveAndFaceIndex: sanitizeEmissiveFace(data.emissiveAndFaceIndex, base.emissiveAndFaceIndex),
    isSamsy: existing ? base.isSamsy : Boolean(data.isSamsy),
    timestamp: Date.now(),
  };
}

export class TokenBucket {
  constructor(burst = RATE_LIMIT_BURST, refillPerSec = RATE_LIMIT_REFILL_PER_SEC, now = Date.now()) {
    this.burst = burst;
    this.refillPerSec = refillPerSec;
    this.tokens = burst;
    this.lastRefill = now;
  }

  consume(now = Date.now()) {
    const elapsedSec = Math.max(0, (now - this.lastRefill) / 1000);
    if (elapsedSec > 0) {
      this.tokens = Math.min(this.burst, this.tokens + elapsedSec * this.refillPerSec);
      this.lastRefill = now;
    }
    if (this.tokens < 1) return false;
    this.tokens -= 1;
    return true;
  }
}

function safeWrite(socket, frame) {
  if (socket.destroyed || !socket.writable) return false;
  if (socket.writableLength > MAX_WRITABLE_BUFFER) {
    // 慢客户端背压保护：丢弃积压超限连接以保护房间吞吐
    socket.destroy();
    return false;
  }
  socket.write(frame);
  return true;
}

function sendJson(socket, obj) {
  safeWrite(socket, encodeFrame(Buffer.from(JSON.stringify(obj), 'utf8')));
}

function broadcastImmediate(room, sender, obj) {
  const frame = encodeFrame(Buffer.from(JSON.stringify(obj), 'utf8'));
  for (const client of room.clients.keys()) {
    if (client !== sender) {
      safeWrite(client, frame);
    }
  }
}

export function createMultiplayerServer(options = {}) {
  const maxPayload = options.maxPayload ?? MAX_PAYLOAD_BYTES;
  const maxPlayersPerRoom = options.maxPlayersPerRoom ?? MAX_PLAYERS_PER_ROOM;
  const tickIntervalMs = options.tickIntervalMs ?? ROOM_TICK_INTERVAL_MS;
  const heartbeatIntervalMs = options.heartbeatIntervalMs ?? HEARTBEAT_INTERVAL_MS;
  const allowedOrigins = options.allowedOrigins ?? ALLOWED_ORIGINS;

  // roomId -> { clients: Map<socket, state>, dirty: Set<socket> }
  const rooms = new Map();

  function getOrCreateRoom(roomId) {
    let room = rooms.get(roomId);
    if (!room) {
      room = { clients: new Map(), dirty: new Set() };
      rooms.set(roomId, room);
    }
    return room;
  }

  function flushDirtyRooms() {
    for (const room of rooms.values()) {
      if (room.dirty.size === 0) continue;
      const dirtyEntries = [];
      for (const sender of room.dirty) {
        const state = room.clients.get(sender);
        if (state) dirtyEntries.push({ sender, state });
      }
      room.dirty.clear();
      if (dirtyEntries.length === 0) continue;

      if (dirtyEntries.length === 1) {
        const { sender, state } = dirtyEntries[0];
        broadcastImmediate(room, sender, { type: 'character-updated', character: state });
        continue;
      }

      // 多名玩家同 tick 变更时打包一次 batch-updated 帧给每个客户端（过滤自身）
      for (const client of room.clients.keys()) {
        const updates = [];
        for (let i = 0; i < dirtyEntries.length; i++) {
          if (dirtyEntries[i].sender !== client) {
            updates.push(dirtyEntries[i].state);
          }
        }
        if (updates.length > 0) {
          sendJson(client, { type: 'batch-updated', characters: updates });
        }
      }
    }
  }

  function runHeartbeat() {
    for (const room of rooms.values()) {
      for (const client of [...room.clients.keys()]) {
        if (client._mpAlive === false) {
          client.destroy();
          continue;
        }
        client._mpAlive = false;
        safeWrite(client, encodeFrame(Buffer.alloc(0), OPCODE_PING));
      }
    }
  }

  const tickTimer = setInterval(flushDirtyRooms, tickIntervalMs);
  const heartbeatTimer = setInterval(runHeartbeat, heartbeatIntervalMs);

  function handleClientMessage(room, socket, msg) {
    if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string') return;
    const existing = room.clients.get(socket);

    switch (msg.type) {
      case 'join': {
        const character = sanitizeCharacterState(msg.data, null);
        if (!character) return;
        room.clients.set(socket, character);
        const others = [];
        for (const [peer, state] of room.clients.entries()) {
          if (peer !== socket && state) others.push(state);
        }
        sendJson(socket, { type: 'initial-state', characters: others });
        broadcastImmediate(room, socket, { type: 'character-joined', character });
        break;
      }
      case 'move':
      case 'color': {
        const updated = sanitizeCharacterState(msg.data, existing);
        if (!updated) return;
        room.clients.set(socket, updated);
        room.dirty.add(socket);
        break;
      }
      case 'leave': {
        const characterId = existing?.id || sanitizeId(msg.data?.id, '');
        room.dirty.delete(socket);
        room.clients.delete(socket);
        if (characterId) {
          broadcastImmediate(room, socket, { type: 'character-left', characterId });
        }
        break;
      }
    }
  }

  function attachWebSocket(socket, roomId) {
    const room = getOrCreateRoom(roomId);
    room.clients.set(socket, null);
    socket._mpAlive = true;

    const bucket = new TokenBucket();
    let stash = Buffer.alloc(0);
    let fragChunks = null;
    let fragOpcode = 0;
    let fragBytes = 0;
    let cleaned = false;

    const closeWithError = (code, reason) => {
      if (!socket.destroyed && socket.writable) {
        socket.end(encodeCloseFrame(code, reason));
      }
      socket.destroy();
    };

    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      const state = room.clients.get(socket);
      room.dirty.delete(socket);
      room.clients.delete(socket);
      if (state?.id) {
        broadcastImmediate(room, socket, { type: 'character-left', characterId: state.id });
      }
      if (room.clients.size === 0) {
        rooms.delete(roomId);
      }
    };

    const processCompleteText = (payloadBuf) => {
      if (!bucket.consume()) return;
      try {
        handleClientMessage(room, socket, JSON.parse(payloadBuf.toString('utf8')));
      } catch (err) {
        console.warn('[multiplayer-server] Ignored malformed JSON payload:', err.message);
      }
    };

    socket.on('data', (chunk) => {
      socket._mpAlive = true;
      if (stash.length + chunk.length > MAX_STASH_BYTES) {
        closeWithError(1009, 'Buffer limit exceeded');
        return;
      }
      const merged = stash.length > 0 ? Buffer.concat([stash, chunk]) : chunk;

      const parsed = parseFrames(
        merged,
        ({ fin, opcode, payload }) => {
          if (opcode === OPCODE_PING) {
            safeWrite(socket, encodeFrame(payload, OPCODE_PONG));
            return;
          }
          if (opcode === OPCODE_PONG) {
            socket._mpAlive = true;
            return;
          }
          if (opcode === OPCODE_CLOSE) {
            if (!socket.destroyed && socket.writable) {
              socket.end(encodeCloseFrame(1000, 'Normal closure'));
            }
            return;
          }

          // 支持 RFC 6455 分片与续帧重组
          if (opcode === OPCODE_TEXT || opcode === OPCODE_BINARY) {
            if (fin) {
              fragChunks = null;
              fragBytes = 0;
              if (opcode === OPCODE_TEXT) processCompleteText(payload);
            } else {
              fragOpcode = opcode;
              fragChunks = [payload];
              fragBytes = payload.length;
            }
            return;
          }

          if (opcode === OPCODE_CONTINUATION && fragChunks) {
            fragBytes += payload.length;
            if (fragBytes > maxPayload) {
              closeWithError(1009, 'Fragmented message too large');
              fragChunks = null;
              return;
            }
            fragChunks.push(payload);
            if (fin) {
              const full = Buffer.concat(fragChunks);
              const doneOpcode = fragOpcode;
              fragChunks = null;
              fragBytes = 0;
              if (doneOpcode === OPCODE_TEXT) processCompleteText(full);
            }
          }
        },
        { maxPayload, requireMask: true }
      );

      if (parsed.errorCode != null) {
        closeWithError(parsed.errorCode, parsed.errorReason);
        return;
      }
      stash = parsed.remaining;
    });

    socket.on('close', cleanup);
    socket.on('error', cleanup);
  }

  const server = http.createServer((req, res) => {
    if (req.url === '/health') {
      let totalPlayers = 0;
      for (const room of rooms.values()) {
        totalPlayers += room.clients.size;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, rooms: rooms.size, players: totalPlayers }));
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('SMSY-Gen02 本地多人 WebSocket 服务运行中\n');
  });

  server.on('upgrade', (req, socket) => {
    const key = req.headers['sec-websocket-key'];
    if (!key) {
      socket.write('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }

    if (allowedOrigins.length > 0) {
      const origin = req.headers.origin || '';
      if (!allowedOrigins.includes(origin)) {
        socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
        socket.destroy();
        return;
      }
    }

    const pathname = (req.url || '/').split('?')[0];
    const segments = pathname.split('/').filter(Boolean);
    const roomId = sanitizeId(segments[segments.length - 1], 'portfolio-world');
    const existingRoom = rooms.get(roomId);
    if (existingRoom && existingRoom.clients.size >= maxPlayersPerRoom) {
      socket.write('HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }

    const accept = crypto
      .createHash('sha1')
      .update(key + WS_MAGIC_GUID)
      .digest('base64');

    socket.write(
      [
        'HTTP/1.1 101 Switching Protocols',
        'Upgrade: websocket',
        'Connection: Upgrade',
        `Sec-WebSocket-Accept: ${accept}`,
        '\r\n',
      ].join('\r\n')
    );

    attachWebSocket(socket, roomId);
  });

  function shutdown() {
    clearInterval(tickTimer);
    clearInterval(heartbeatTimer);
    for (const room of rooms.values()) {
      for (const client of room.clients.keys()) {
        client.destroy();
      }
    }
    rooms.clear();
    server.closeAllConnections?.();
    return new Promise((resolve) => server.close(resolve));
  }

  server.on('close', () => {
    clearInterval(tickTimer);
    clearInterval(heartbeatTimer);
  });

  return { server, rooms, flushDirtyRooms, shutdown };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { server } = createMultiplayerServer();
  server.listen(DEFAULT_PORT, DEFAULT_HOST, () => {
    console.log(`本地多人同步服务已启动: ws://${DEFAULT_HOST}:${DEFAULT_PORT}`);
  });
}
