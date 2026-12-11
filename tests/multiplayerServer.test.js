import crypto from 'node:crypto';
import net from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import {
  OPCODE_CONTINUATION,
  OPCODE_TEXT,
  TokenBucket,
  createMultiplayerServer,
  encodeFrame,
  parseFrames,
  sanitizeCharacterState,
} from '../server/multiplayer-server.mjs';

function buildMaskedClientFrame(payloadBuf, opcode = OPCODE_TEXT, fin = true) {
  const mask = Buffer.from([0x12, 0x34, 0x56, 0x78]);
  const len = payloadBuf.length;
  let header;
  if (len < 126) {
    header = Buffer.from([(fin ? 0x80 : 0x00) | opcode, 0x80 | len]);
  } else {
    header = Buffer.alloc(4);
    header[0] = (fin ? 0x80 : 0x00) | opcode;
    header[1] = 0x80 | 126;
    header.writeUInt16BE(len, 2);
  }
  const masked = Buffer.allocUnsafe(len);
  for (let i = 0; i < len; i++) {
    masked[i] = payloadBuf[i] ^ mask[i & 3];
  }
  return Buffer.concat([header, mask, masked]);
}

function connectRawWs(port, room = 'test-room') {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection({ host: '127.0.0.1', port }, () => {
      const key = crypto.randomBytes(16).toString('base64');
      socket.write(
        [
          `GET /parties/main/${room} HTTP/1.1`,
          `Host: 127.0.0.1:${port}`,
          'Upgrade: websocket',
          'Connection: Upgrade',
          `Sec-WebSocket-Key: ${key}`,
          'Sec-WebSocket-Version: 13',
          '\r\n',
        ].join('\r\n')
      );
    });

    const receivedMessages = [];
    let upgraded = false;
    let stash = Buffer.alloc(0);

    socket.on('data', (chunk) => {
      if (!upgraded) {
        const str = chunk.toString('utf8');
        const headerEnd = str.indexOf('\r\n\r\n');
        if (headerEnd === -1) return;
        upgraded = true;
        const rest = chunk.subarray(headerEnd + 4);
        if (rest.length > 0) {
          stash = Buffer.concat([stash, rest]);
        }
        resolve({ socket, receivedMessages });
        return;
      }

      const merged = Buffer.concat([stash, chunk]);
      const parsed = parseFrames(
        merged,
        ({ opcode, payload }) => {
          if (opcode === OPCODE_TEXT) {
            receivedMessages.push(JSON.parse(payload.toString('utf8')));
          }
        },
        { requireMask: false }
      );
      stash = parsed.remaining;
    });

    socket.on('error', reject);
  });
}

let activeInstance = null;

afterEach(async () => {
  if (activeInstance) {
    await activeInstance.shutdown();
    activeInstance = null;
  }
});

describe('multiplayer-server 协议安全与 20Hz 房间广播', () => {
  it('未掩码客户端帧返回 1002 协议错误', () => {
    const unmasked = encodeFrame(Buffer.from('{"type":"join"}'), OPCODE_TEXT);
    const res = parseFrames(unmasked, () => {}, { requireMask: true });
    expect(res.errorCode).toBe(1002);
  });

  it('超过 4096 字节的大载荷声明直接返回 1009 拒绝（防 OOM DoS）', () => {
    // 构造 64 位长度声明 100MB 的恶意帧头（仅 10 字节）
    const evilHeader = Buffer.alloc(10);
    evilHeader[0] = 0x80 | OPCODE_TEXT;
    evilHeader[1] = 0x80 | 127;
    evilHeader.writeBigUInt64BE(BigInt(100 * 1024 * 1024), 2);

    const res = parseFrames(evilHeader, () => {}, { maxPayload: 4096, requireMask: true });
    expect(res.errorCode).toBe(1009);
  });

  it('白名单校验彻底阻断原型污染与非法坐标', () => {
    const malicious = JSON.parse(
      '{"id":"player_1","x":9999999,"y":"bad","z":-2,"animation":"sprint","__proto__":{"polluted":true},"evil":"hack"}'
    );
    const sanitized = sanitizeCharacterState(malicious);

    expect(sanitized.id).toBe('player_1');
    expect(sanitized.x).toBe(50000);
    expect(sanitized.y).toBe(0);
    expect(sanitized.animation).toBe('SPRINT');
    expect(sanitized.evil).toBeUndefined();
    expect(({}).polluted).toBeUndefined();
  });

  it('TokenBucket 正确限制突发流量并按时间恢复令牌', () => {
    const t0 = 1000;
    const bucket = new TokenBucket(3, 10, t0);
    expect(bucket.consume(t0)).toBe(true);
    expect(bucket.consume(t0)).toBe(true);
    expect(bucket.consume(t0)).toBe(true);
    expect(bucket.consume(t0)).toBe(false);
    // 200ms 后恢复 2 个令牌
    expect(bucket.consume(t0 + 200)).toBe(true);
  });

  it('支持分片帧重组与双客户端 20Hz 同步广播', async () => {
    const instance = createMultiplayerServer({ tickIntervalMs: 30, heartbeatIntervalMs: 60000 });
    activeInstance = instance;
    await new Promise((resolve) => instance.server.listen(0, '127.0.0.1', resolve));
    const port = instance.server.address().port;

    const c1 = await connectRawWs(port, 'room-alpha');
    const c2 = await connectRawWs(port, 'room-alpha');

    // c1 用分片帧发送 join
    const joinPayload = Buffer.from(
      JSON.stringify({ type: 'join', data: { id: 'p1', x: 10, y: 0, z: 20 } })
    );
    const half = Math.floor(joinPayload.length / 2);
    c1.socket.write(buildMaskedClientFrame(joinPayload.subarray(0, half), OPCODE_TEXT, false));
    c1.socket.write(buildMaskedClientFrame(joinPayload.subarray(half), OPCODE_CONTINUATION, true));

    // c2 正常 join
    c2.socket.write(
      buildMaskedClientFrame(
        Buffer.from(JSON.stringify({ type: 'join', data: { id: 'p2', x: 30, y: 0, z: 40 } }))
      )
    );

    await new Promise((r) => setTimeout(r, 80));

    // c1 发送 move，验证 20Hz Tick 推给 c2
    c1.socket.write(
      buildMaskedClientFrame(
        Buffer.from(JSON.stringify({ type: 'move', data: { id: 'p1', x: 15, y: 0, z: 25 } }))
      )
    );

    await new Promise((r) => setTimeout(r, 90));

    expect(c2.receivedMessages.some((m) => m.type === 'character-updated' && m.character.x === 15)).toBe(
      true
    );

    c1.socket.destroy();
    c2.socket.destroy();
  });
});
