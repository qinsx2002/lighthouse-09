import { BufferAttribute, BufferGeometry } from 'three/webgpu';
import { createBMFontLayout } from './BMFontLayout.js';

function createQuadIndices(count) {
  const out = new Uint16Array(count * 6);
  for (let i = 0, v = 0; i < out.length; i += 6, v += 4) {
    out[i + 0] = v + 0;
    out[i + 1] = v + 1;
    out[i + 2] = v + 2;
    out[i + 3] = v + 0;
    out[i + 4] = v + 2;
    out[i + 5] = v + 3;
  }
  return out;
}

function buildGlyphPositions(glyphs) {
  const out = new Float32Array(glyphs.length * 4 * 2);
  let idx = 0;
  glyphs.forEach((g) => {
    const d = g.data;
    const x = g.position[0] + d.xoffset;
    const y = g.position[1] + d.yoffset;
    const { width, height } = d;
    out[idx++] = x;
    out[idx++] = y;
    out[idx++] = x;
    out[idx++] = y + height;
    out[idx++] = x + width;
    out[idx++] = y + height;
    out[idx++] = x + width;
    out[idx++] = y;
  });
  return out;
}

function buildGlyphUVs(glyphs, scaleW, scaleH, flipY) {
  const out = new Float32Array(glyphs.length * 4 * 2);
  let idx = 0;
  glyphs.forEach(({ data }) => {
    const u0 = data.x / scaleW;
    const u1 = (data.x + data.width) / scaleW;
    let v0 = data.y / scaleH;
    let v1 = (data.y + data.height) / scaleH;
    if (flipY) {
      v0 = (scaleH - data.y) / scaleH;
      v1 = (scaleH - (data.y + data.height)) / scaleH;
    }
    out[idx++] = u0;
    out[idx++] = v0;
    out[idx++] = u0;
    out[idx++] = v1;
    out[idx++] = u1;
    out[idx++] = v1;
    out[idx++] = u1;
    out[idx++] = v0;
  });
  return out;
}

function buildGlyphPages(glyphs) {
  const out = new Float32Array(glyphs.length * 4);
  let idx = 0;
  glyphs.forEach((g) => {
    const page = g.data.page || 0;
    out[idx++] = page;
    out[idx++] = page;
    out[idx++] = page;
    out[idx++] = page;
  });
  return out;
}

export function buildInstancedUVs(glyphs, scaleW, scaleH) {
  return glyphs.map(({ data }) => [
    data.x / scaleW,
    data.y / scaleH,
    data.width / scaleW,
    data.height / scaleH,
  ]);
}

export function buildInstancedGlyphSizes(glyphs, textScale, align = 'center', centerY = false) {
  const sizes = [];
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  glyphs.forEach((g) => {
    const d = g.data;
    const x = g.position[0] + d.xoffset;
    const y = g.position[1] + d.yoffset;
    const entry = {
      offset: {
        x: textScale * ((x + x + d.width) * 0.5),
        y: -textScale * ((y + y + d.height) * 0.5),
      },
      size: {
        x: textScale * d.width * 0.5,
        y: textScale * d.height * 0.5,
      },
    };
    minX = Math.min(minX, entry.offset.x - entry.size.x);
    maxX = Math.max(maxX, entry.offset.x + entry.size.x);
    minY = Math.min(minY, entry.offset.y - entry.size.y);
    maxY = Math.max(maxY, entry.offset.y + entry.size.y);
    sizes.push(entry);
  });

  if (align === 'center' || centerY) {
    const midX = (maxX + minX) * 0.5;
    const midY = (maxY + minY) * 0.5;
    for (let i = 0; i < sizes.length; i++) {
      sizes[i].offset.x -= midX;
      if (centerY) sizes[i].offset.y -= midY;
    }
  }

  return sizes;
}

export class BMFontGeometry extends BufferGeometry {
  constructor(opt) {
    super();
    const config = typeof opt === 'string' ? { text: opt } : { ...opt };
    this._opt = config;
    if (opt) this.update(config);
  }

  update(opt) {
    const next = typeof opt === 'string' ? { text: opt } : opt;
    const config = { ...this._opt, ...next };
    if (!config.font) {
      throw new TypeError('must specify a { font } in options');
    }

    this.layout = createBMFontLayout(config);
    const flipY = config.flipY !== true;
    const { scaleW, scaleH } = config.font.common;
    const visibleGlyphs = this.layout.glyphs.filter(({ data }) => data.width * data.height > 0);
    this.visibleGlyphs = visibleGlyphs;

    const rawPos = buildGlyphPositions(visibleGlyphs);
    const rawUv = buildGlyphUVs(visibleGlyphs, scaleW, scaleH, flipY);
    const indices = createQuadIndices(visibleGlyphs.length);

    const positions = [];
    const colors = [];
    const vertCount = rawPos.length * 0.5;
    for (let i = 0; i < vertCount; i++) {
      positions.push(
        config.global_text_scale * rawPos[i * 2],
        config.global_text_scale * -rawPos[i * 2 + 1],
        0
      );
      colors.push(config.color[0], config.color[1], config.color[2]);
    }

    this.setIndex(new BufferAttribute(indices, 1));
    this.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
    this.setAttribute('color', new BufferAttribute(new Float32Array(colors), 3));
    this.setAttribute('uv', new BufferAttribute(rawUv, 2));

    if (!config.multipage && 'page' in this.attributes) {
      this.deleteAttribute('page');
    } else if (config.multipage) {
      this.setAttribute('page', new BufferAttribute(buildGlyphPages(visibleGlyphs), 1));
    }
  }
}

export class InstancedGlyphLayout {
  constructor(opt) {
    const config = typeof opt === 'string' ? { text: opt } : { ...opt };
    this.uvs = [];
    this.sizes = [];
    this._opt = config;
    if (opt) this.update(config);
  }

  update(opt) {
    const next = typeof opt === 'string' ? { text: opt } : opt;
    const config = { ...this._opt, ...next };
    if (!config.font) {
      throw new TypeError('must specify a { font } in options');
    }

    this.layout = createBMFontLayout(config);
    const { scaleW, scaleH } = config.font.common;
    const visibleGlyphs = this.layout.glyphs.filter(({ data }) => data.width * data.height > 0);
    this.visibleGlyphs = visibleGlyphs;
    this.sizes = buildInstancedGlyphSizes(visibleGlyphs, config.global_text_scale, config.align, true);
    this.uvs = buildInstancedUVs(visibleGlyphs, scaleW, scaleH);
  }
}
