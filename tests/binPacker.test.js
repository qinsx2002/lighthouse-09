import { describe, expect, it } from 'vitest';
import { BinPacker } from '../src/avatar/BinPacker.js';

describe('BinPacker', () => {
  it('能将多个矩形紧密装箱且不重叠', () => {
    const packer = new BinPacker(512, 512);
    const blocks = [
      { url: 'a', w: 128, h: 64 },
      { url: 'b', w: 256, h: 128 },
      { url: 'c', w: 128, h: 128 },
      { url: 'd', w: 64, h: 64 },
    ];

    const loops = packer.fit(blocks);
    expect(loops).toBe(0);
    expect(packer.maxSize.w).toBeLessThanOrEqual(512);
    expect(packer.maxSize.h).toBeLessThanOrEqual(512);

    // 任意两块矩形不重叠
    for (let i = 0; i < blocks.length; i++) {
      const a = blocks[i];
      expect(a.fit).toBeDefined();
      for (let j = i + 1; j < blocks.length; j++) {
        const b = blocks[j];
        const separated =
          a.fit.x + a.w <= b.fit.x ||
          b.fit.x + b.w <= a.fit.x ||
          a.fit.y + a.h <= b.fit.y ||
          b.fit.y + b.h <= a.fit.y;
        expect(separated).toBe(true);
      }
    }
  });

  it('相同 url 命中去重缓存并返回一致坐标', () => {
    const packer = new BinPacker(256, 256);
    const b1 = { url: 'dup', w: 64, h: 32 };
    const b2 = { url: 'dup', w: 64, h: 32 };

    packer.fit([b1, b2]);
    expect(b2.fit.x).toBe(b1.fit.x);
    expect(b2.fit.y).toBe(b1.fit.y);
    expect(b2.textureIndex).toBe(b1.textureIndex);
  });

  it('空间不足时自动翻页并重置状态', () => {
    const packer = new BinPacker(128, 128);
    const blocks = [
      { url: 'p1', w: 128, h: 128 },
      { url: 'p2', w: 64, h: 64 },
    ];

    const loops = packer.fit(blocks);
    expect(loops).toBe(1);
    expect(blocks[0].textureIndex).toBe(0);
    expect(blocks[1].textureIndex).toBe(1);

    packer.reset();
    expect(packer.maxSize).toEqual({ w: 0, h: 0 });
    expect(packer.loop).toBe(0);
  });
});
