import { describe, expect, it } from 'vitest';
import { radixSort } from '../src/graphics/radixSort.js';

describe('radixSort', () => {
  it('能正确升序排序包含 32 位边界值与重复键的大数组', () => {
    const arr = Array.from({ length: 500 }, (_, i) => ((i * 2654435761) >>> 0));
    arr.push(0, 1, 0xffffffff, 42, 42, 0x7fffffff, 0x80000000);
    const expected = [...arr].sort((a, b) => a - b);

    radixSort(arr);
    expect(arr).toEqual(expected);
  });

  it('能按 reversed 选项正确降序排序对象数组并复用 aux', () => {
    const items = Array.from({ length: 128 }, (_, i) => ({
      id: i,
      z: (i * 7919) % 100000,
    }));
    const aux = new Array(items.length);

    radixSort(items, {
      get: (item) => item.z,
      aux,
      reversed: true,
    });

    for (let i = 1; i < items.length; i++) {
      expect(items[i - 1].z).toBeGreaterThanOrEqual(items[i].z);
    }
  });

  it('对空数组和单元素数组安全返回', () => {
    expect(radixSort([])).toEqual([]);
    expect(radixSort([99])).toEqual([99]);
  });
});
