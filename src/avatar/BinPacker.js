const DUMMY_FIT = {
  textureIndex: 5,
  fit: {
    dummy: true,
    x: 0,
    y: 0,
    w: 1024,
    h: 1024,
    used: true,
    down: { x: 0, y: 256, w: 1024, h: 768 },
    right: { x: 256, y: 0, w: 768, h: 256 },
  },
};

export class BinPacker {
  constructor(width, height) {
    this.init(width, height);
  }

  init(width, height) {
    this.root = { x: 0, y: 0, w: width, h: height };
    this.loop = 0;
    this.size = { w: width, h: height };
    this.seen = {};
    this.index = 0;
    this.packingNB = 0;
    this.maxSize = { w: 0, h: 0 };
  }

  setSize(width, height) {
    this.size.w = width;
    this.size.h = height;
  }

  reset() {
    this.seen = {};
    this.root = { x: 0, y: 0, w: this.size.w, h: this.size.h };
    this.loop = 0;
    this.index = 0;
    this.packingNB = 0;
    this.maxSize = { w: 0, h: 0 };
  }

  fit(blocks, options = {}) {
    const needsFitData = options.needsFitData;
    const freeRects = [{ x: 0, y: 0, w: this.size.w, h: this.size.h }];
    const sorted = [...blocks].sort((a, b) => b.w * b.h - a.w * a.h);

    for (let i = 0; i < sorted.length; i++) {
      let block = sorted[i];
      if (options.max == null || options.max >= this.loop + 1) {
        delete block.textureIndex;
        delete block.fit;
        if (options.sort) {
          this.refitWaste(block, freeRects);
        } else {
          this.refit(block);
        }
      } else {
        block = Object.assign(block, DUMMY_FIT);
        block.textureIndex = DUMMY_FIT.textureIndex;
      }

      this.maxSize.w = Math.max(this.maxSize.w, block.fit.x + block.w);
      this.maxSize.h = Math.max(this.maxSize.h, block.fit.y + block.h);

      if (needsFitData != null) {
        block.uvScale = { x: block.w / needsFitData, y: block.h / needsFitData };
        block.uvPos = { x: block.fit.x / needsFitData, y: block.fit.y / needsFitData };
      }
    }

    return this.loop;
  }

  refitWaste(block, freeRects) {
    this.packingNB++;
    let placed = false;
    freeRects.sort((a, b) => b.w * b.h - a.w * a.h);

    for (let i = 0; i < freeRects.length && !placed; i++) {
      const rect = freeRects[i];
      if (block.w <= rect.w && block.h <= rect.h) {
        block.fit = { x: rect.x, y: rect.y };
        block.textureIndex = this.loop;
        if (rect.w - block.w > 0) {
          freeRects.push({ x: rect.x + block.w, y: rect.y, w: rect.w - block.w, h: block.h });
        }
        if (rect.h - block.h > 0) {
          freeRects.push({ x: rect.x, y: rect.y + block.h, w: block.w, h: rect.h - block.h });
        }
        freeRects.splice(i, 1);
        placed = true;
      }
    }

    if (!placed) {
      this.loop++;
      this.root = { x: 0, y: 0, w: this.size.w, h: this.size.h };
      this.refit(block);
    }
  }

  refit(block) {
    if (this.seen[block.url]) {
      const prev = this.seen[block.url];
      block.fit = { ...prev.fit };
      block.textureIndex = prev.textureIndex;
      return;
    }

    this.packingNB++;
    let bestNode = null;
    let bestGrowth = Number.MAX_SAFE_INTEGER;

    const evaluate = (node) => {
      const growth = Math.max(this.maxSize.w, node.x + block.w) - this.maxSize.w;
      if (growth < bestGrowth) {
        bestNode = node;
        bestGrowth = growth;
      }
    };

    const search = (node) => {
      if (!node) return;
      if (!node.used && block.w <= node.w && block.h <= node.h) {
        evaluate(node);
      }
      search(node.right);
      search(node.down);
    };

    search(this.root);

    if (bestNode) {
      block.fit = this.splitNode(bestNode, block.w, block.h);
      block.textureIndex = this.loop;
      this.seen[block.url] = block;
    } else {
      this.loop++;
      this.root = { x: 0, y: 0, w: this.size.w, h: this.size.h };
      this.refit(block);
    }
  }

  splitNode(node, width, height) {
    node.used = true;
    node.down = { x: node.x, y: node.y + height, w: node.w, h: node.h - height };
    node.right = { x: node.x + width, y: node.y, w: node.w - width, h: height };
    return node;
  }
}
