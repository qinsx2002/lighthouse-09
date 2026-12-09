import http from 'http';
import crypto from 'crypto';

const DEFAULT_PORT = Number(process.env.MP_PORT || 8787);
const DEFAULT_HOST = process.env.MP_HOST || '127.0.0.1';
const WS_MAGIC_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const OPCODE_TEXT = 0x1;
const OPCODE_CLOSE = 0x8;
const OPCODE_PING = 0x9;
const OPCODE_PONG = 0xa;

// 房间状态映射：roomId -> Map<client, characterState>
const rooms = new Map();

function getRoomMap(roomId) {
  if (!rooms.has(roomId)) {
    rooms.set(roomId, new Map());
  }
  return rooms.get(roomId);
}

function encodeFrame(payloadBuf, opcode = OPCODE_TEXT) {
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

function sendJson(socket, obj) {
  if (socket.destroyed) return;
  socket.write(encodeFrame(Buffer.from(JSON.stringify(obj), 'utf8')));
}

function broadcast(roomMap, sender, obj) {
  const frame = encodeFrame(Buffer.from(JSON.stringify(obj), 'utf8'));
  for (const client of roomMap.keys()) {
    if (client !== sender && !client.destroyed) {
      client.write(frame);
    }
  }
}

function parseFrames(buffer, onFrame) {
  let offset = 0;
  while (offset + 2 <= buffer.length) {
    const first = buffer[offset];
    const second = buffer[offset + 1];
    const opcode = first & 0x0f;
    const masked = (second & 0x80) !== 0;
    let payloadLen = second & 0x7f;
    let headerLen = 2;

    if (payloadLen === 126) {
      if (offset + 4 > buffer.length) break;
      payloadLen = buffer.readUInt16BE(offset + 2);
      headerLen = 4;
    } else if (payloadLen === 127) {
      if (offset + 10 > buffer.length) break;
      payloadLen = Number(buffer.readBigUInt64BE(offset + 2));
      headerLen = 10;
    }

    const maskLen = masked ? 4 : 0;
    const totalLen = headerLen + maskLen + payloadLen;
    if (offset + totalLen > buffer.length) break;

    const payloadStart = offset + headerLen + maskLen;
    const payload = Buffer.allocUnsafe(payloadLen);
    if (masked) {
      const maskOffset = offset + headerLen;
      for (let i = 0; i < payloadLen; i++) {
        payload[i] = buffer[payloadStart + i] ^ buffer[maskOffset + (i % 4)];
      }
    } else {
      buffer.copy(payload, 0, payloadStart, payloadStart + payloadLen);
    }

    onFrame(opcode, payload);
    offset += totalLen;
  }
  return buffer.subarray(offset);
}

function handleClientMessage(roomMap, socket, msg) {
  if (!msg || !msg.type) return;
  const data = msg.data || {};
  const existing = roomMap.get(socket);

  switch (msg.type) {
    case 'join': {
      const character = { ...data, timestamp: Date.now() };
      roomMap.set(socket, character);
      const others = [];
      for (const [peer, state] of roomMap.entries()) {
        if (peer !== socket && state) others.push(state);
      }
      sendJson(socket, { type: 'initial-state', characters: others });
      broadcast(roomMap, socket, { type: 'character-joined', character });
      break;
    }
    case 'move':
    case 'color': {
      const updated = { ...(existing || {}), ...data, timestamp: Date.now() };
      roomMap.set(socket, updated);
      broadcast(roomMap, socket, { type: 'character-updated', character: updated });
      break;
    }
    case 'leave': {
      const characterId = data.id || existing?.id;
      roomMap.delete(socket);
      if (characterId) {
        broadcast(roomMap, socket, { type: 'character-left', characterId });
      }
      break;
    }
  }
}

function attachWebSocket(socket, roomId) {
  const roomMap = getRoomMap(roomId);
  roomMap.set(socket, null);
  let stash = Buffer.alloc(0);

  const cleanup = () => {
    const state = roomMap.get(socket);
    roomMap.delete(socket);
    if (state?.id) {
      broadcast(roomMap, socket, { type: 'character-left', characterId: state.id });
    }
    if (roomMap.size === 0) {
      rooms.delete(roomId);
    }
  };

  socket.on('data', (chunk) => {
    stash = parseFrames(Buffer.concat([stash, chunk]), (opcode, payload) => {
      if (opcode === OPCODE_PING) {
        socket.write(encodeFrame(payload, OPCODE_PONG));
        return;
      }
      if (opcode === OPCODE_CLOSE) {
        socket.end();
        return;
      }
      if (opcode === OPCODE_TEXT) {
        try {
          handleClientMessage(roomMap, socket, JSON.parse(payload.toString('utf8')));
        } catch (err) {
          console.warn('[multiplayer-server] Ignored malformed JSON payload:', err.message);
        }
      }
    });
  });

  socket.on('close', cleanup);
  socket.on('error', cleanup);
}

const server = http.createServer((req, res) => {
  if (req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, rooms: rooms.size }));
    return;
  }
  res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('SMSY-Gen02 本地多人 WebSocket 服务运行中\n');
});

server.on('upgrade', (req, socket) => {
  const key = req.headers['sec-websocket-key'];
  if (!key) {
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

  const pathname = (req.url || '/').split('?')[0];
  const segments = pathname.split('/').filter(Boolean);
  const roomId = segments[segments.length - 1] || 'portfolio-world';
  attachWebSocket(socket, roomId);
});

server.listen(DEFAULT_PORT, DEFAULT_HOST, () => {
  console.log(`本地多人同步服务已启动: ws://${DEFAULT_HOST}:${DEFAULT_PORT}`);
});
