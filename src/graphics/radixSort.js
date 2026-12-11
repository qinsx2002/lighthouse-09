const POWER = 3;
const BIT_MAX = 32;
const BIN_BITS = 1 << POWER;
const BIN_SIZE = 1 << BIN_BITS;
const BIN_MASK = BIN_SIZE - 1;
const PASSES = BIT_MAX / BIN_BITS;
const INSERTION_THRESHOLD = 32;

const bins = new Array(PASSES + 1);
const binBuffer = new ArrayBuffer((PASSES + 1) * BIN_SIZE * 4);
{
  let offset = 0;
  for (let i = 0; i < PASSES + 1; i++) {
    bins[i] = new Uint32Array(binBuffer, offset, BIN_SIZE);
    offset += BIN_SIZE * 4;
  }
}

const identityGet = (v) => v;

function accumulateAsc(bin) {
  for (let i = 1; i < BIN_SIZE; i++) bin[i] += bin[i - 1];
}

function accumulateDesc(bin) {
  for (let i = BIN_SIZE - 2; i >= 0; i--) bin[i] += bin[i + 1];
}

export function radixSort(arr, options = {}) {
  const len = arr.length;
  if (len <= 1) return arr;

  const aux = options.aux || new arr.constructor(len);
  const get = options.get || identityGet;
  const reversed = Boolean(options.reversed);
  const buffers = [arr, aux];
  const accumulate = reversed ? accumulateDesc : accumulateAsc;

  function insertionSort(depth, start, count) {
    const src = buffers[depth & 1];
    const dst = buffers[(depth + 1) & 1];
    for (let i = start + 1; i < start + count; i++) {
      const item = src[i];
      const key = get(item) >>> 0;
      let j = i;
      while (j > start) {
        const prevKey = get(src[j - 1]) >>> 0;
        const shouldSwap = reversed ? prevKey < key : prevKey > key;
        if (!shouldSwap) break;
        src[j] = src[--j];
      }
      src[j] = item;
    }
    if ((depth & 1) === 1) {
      for (let i = start; i < start + count; i++) dst[i] = src[i];
    }
  }

  function recurseBuckets(bin, depth, start) {
    let prev = 0;
    if (reversed) {
      for (let i = BIN_MASK; i >= 0; i--) {
        const cur = bin[i];
        const count = cur - prev;
        if (count !== 0) {
          if (count > INSERTION_THRESHOLD) sortPass(depth + 1, start + prev, count);
          else insertionSort(depth + 1, start + prev, count);
          prev = cur;
        }
      }
      return;
    }
    for (let i = 0; i < BIN_SIZE; i++) {
      const cur = bin[i];
      const count = cur - prev;
      if (count !== 0) {
        if (count > INSERTION_THRESHOLD) sortPass(depth + 1, start + prev, count);
        else insertionSort(depth + 1, start + prev, count);
        prev = cur;
      }
    }
  }

  function sortPass(depth, start, count) {
    const src = buffers[depth & 1];
    const dst = buffers[(depth + 1) & 1];
    const shift = (3 - depth) << POWER;
    const end = start + count;
    const curBin = bins[depth];
    const nextBin = bins[depth + 1];

    nextBin.fill(0);
    for (let i = start; i < end; i++) {
      nextBin[(get(src[i]) >>> shift) & BIN_MASK]++;
    }
    accumulate(nextBin);
    curBin.set(nextBin);

    for (let i = end - 1; i >= start; i--) {
      dst[start + --nextBin[(get(src[i]) >>> shift) & BIN_MASK]] = src[i];
    }

    if (depth !== PASSES - 1) {
      recurseBuckets(curBin, depth, start);
    }
  }

  sortPass(0, 0, len);
  return arr;
}
