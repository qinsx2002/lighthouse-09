import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { Mesh, Raycaster, Vector3 } from 'three/webgpu';
import { hydrateBakedAtlasPayload, normalizeBaseUrl } from '../src/avatar/BakedAtlasLoader.js';
import { unpackCollisionBinary } from '../src/engine/CollisionManager.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_BAKED_DIR = path.resolve(__dirname, '../public/baked');

describe('离线预烘焙 VRM 图集与 BVH 碰撞树', () => {
  it('能正确剥离模型 URL 查询参数并还原预烘焙 3x4 Half-Float 图集', async () => {
    expect(normalizeBaseUrl('/vrm/owo7.vrm?gpu=true&faceAtlasPlugin')).toBe('/vrm/owo7.vrm');

    const meta = JSON.parse(await fs.readFile(path.join(PUBLIC_BAKED_DIR, 'owo7.atlas.meta.json'), 'utf8'));
    const binBuf = await fs.readFile(path.join(PUBLIC_BAKED_DIR, 'owo7.atlas.f16.bin'));
    const rawArrayBuffer = binBuf.buffer.slice(binBuf.byteOffset, binBuf.byteOffset + binBuf.byteLength);

    const hydrated = hydrateBakedAtlasPayload(meta, rawArrayBuffer);
    expect(hydrated.format).toBe('affine3x4-f16');
    expect(hydrated.texelsPerBone).toBe(3);
    expect(hydrated.fps).toBe(30);
    expect(hydrated.boneMap.size).toBe(meta.boneCount);
    expect(hydrated.ids).toContain('IDLE');
    expect(hydrated.ids).toContain('SPRINT');
    expect(hydrated.texture.image.width).toBe(meta.width);
    expect(hydrated.texture.image.height).toBe(meta.height);
  });

  it('能反序列化离线世界 BVH 并通过加速射线检测命中地面', async () => {
    const binBuf = await fs.readFile(path.join(PUBLIC_BAKED_DIR, 'world-collision.bvh.bin'));
    const rawArrayBuffer = binBuf.buffer.slice(binBuf.byteOffset, binBuf.byteOffset + binBuf.byteLength);

    const geometry = unpackCollisionBinary(rawArrayBuffer);
    expect(geometry.boundsTree).toBeDefined();
    expect(geometry.attributes.position.count).toBeGreaterThan(100);

    const mesh = new Mesh(geometry);
    const raycaster = new Raycaster(new Vector3(0, 10, 0), new Vector3(0, -1, 0));
    raycaster.firstHitOnly = true;
    const hits = raycaster.intersectObject(mesh, false);

    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0].point.y).toBeCloseTo(0, 2);
  });
});
