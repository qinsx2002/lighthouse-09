const X_HEIGHT_CHARS = ['x', 'e', 'a', 'o', 'n', 's', 'r', 'c', 'u', 'm', 'v', 'w', 'z'];
const M_WIDTH_CHARS = ['m', 'w'];
const CAP_HEIGHT_CHARS = ['H', 'I', 'N', 'E', 'F', 'K', 'L', 'T', 'U', 'V', 'W', 'X', 'Y', 'Z'];

const TAB_CODE = 9;
const SPACE_CODE = 32;
const ALIGN_LEFT = 0;
const ALIGN_CENTER = 1;
const ALIGN_RIGHT = 2;

const NEWLINE_RE = /\n/;
const WHITESPACE_RE = /\s/;

function findCharIndex(chars, id, start = 0) {
  for (let i = start; i < chars.length; i++) {
    if (chars[i].id === id) return i;
  }
  return -1;
}

function getGlyphById(font, id) {
  if (!font.chars || font.chars.length === 0) return null;
  const idx = findCharIndex(font.chars, id);
  return idx >= 0 ? font.chars[idx] : null;
}

function getXHeight(font) {
  for (const ch of X_HEIGHT_CHARS) {
    const idx = findCharIndex(font.chars, ch.charCodeAt(0));
    if (idx >= 0) return font.chars[idx].height;
  }
  return 0;
}

function getMGlyph(font) {
  for (const ch of M_WIDTH_CHARS) {
    const idx = findCharIndex(font.chars, ch.charCodeAt(0));
    if (idx >= 0) return font.chars[idx];
  }
  return null;
}

function getCapHeight(font) {
  for (const ch of CAP_HEIGHT_CHARS) {
    const idx = findCharIndex(font.chars, ch.charCodeAt(0));
    if (idx >= 0) return font.chars[idx].height;
  }
  return 0;
}

function getKerning(font, first, second) {
  if (!font.kernings || font.kernings.length === 0) return 0;
  for (let i = 0; i < font.kernings.length; i++) {
    const k = font.kernings[i];
    if (k.first === first && k.second === second) return k.amount;
  }
  return 0;
}

function parseAlign(align) {
  if (align === 'center') return ALIGN_CENTER;
  if (align === 'right') return ALIGN_RIGHT;
  return ALIGN_LEFT;
}

function numberOr(val, fallback) {
  return typeof val === 'number' ? val : fallback;
}

function defaultMeasure(text, start, end, width) {
  const len = Math.min(width, end - start);
  return { start, end: start + len };
}

function nextNewline(text, start, end) {
  const idx = text.indexOf('\n', start);
  return idx === -1 || idx > end ? end : idx;
}

function computeLinesPre(measure, text, start, end, width) {
  const lines = [];
  let lineStart = start;
  for (let i = start; i < end && i < text.length; i++) {
    const isNl = NEWLINE_RE.test(text.charAt(i));
    if (isNl || i === end - 1) {
      const lineEnd = isNl ? i : i + 1;
      lines.push(measure(text, lineStart, lineEnd, width));
      lineStart = i + 1;
    }
  }
  return lines;
}

function computeLinesGreedy(measure, text, start, end, width, mode) {
  const lines = [];
  const limit = mode === 'nowrap' ? Number.MAX_VALUE : width;
  let cursor = start;

  while (cursor < end && cursor < text.length) {
    const nl = nextNewline(text, cursor, end);
    while (cursor < nl && WHITESPACE_RE.test(text.charAt(cursor))) {
      cursor++;
    }
    const measured = measure(text, cursor, nl, limit);
    let lineEnd = cursor + (measured.end - measured.start);
    let nextStart = lineEnd + 1;

    if (lineEnd < nl) {
      while (lineEnd > cursor && !WHITESPACE_RE.test(text.charAt(lineEnd))) {
        lineEnd--;
      }
      if (lineEnd === cursor) {
        if (nextStart > cursor + 1) nextStart--;
        lineEnd = nextStart;
      } else {
        nextStart = lineEnd;
        while (lineEnd > cursor && WHITESPACE_RE.test(text.charAt(lineEnd - 1))) {
          lineEnd--;
        }
      }
    }

    if (lineEnd >= cursor) {
      lines.push(measure(text, cursor, lineEnd, limit));
    }
    cursor = nextStart;
  }
  return lines;
}

function wrapLines(text, opt = {}) {
  if (opt.width === 0 && opt.mode !== 'nowrap') return [];
  const str = text || '';
  const width = typeof opt.width === 'number' ? opt.width : Number.MAX_VALUE;
  const start = Math.max(0, opt.start || 0);
  const end = typeof opt.end === 'number' ? opt.end : str.length;
  const measure = opt.measure || defaultMeasure;

  if (opt.mode === 'pre') {
    return computeLinesPre(measure, str, start, end, width);
  }
  return computeLinesGreedy(measure, str, start, end, width, opt.mode);
}

export class BMFontLayout {
  constructor(opt) {
    this.glyphs = [];
    this._measure = this.computeMetrics.bind(this);
    this.update(opt);
  }

  update(opt) {
    const config = { measure: this._measure, ...opt };
    this._opt = config;
    this._opt.tabSize = numberOr(config.tabSize, 4);

    if (!config.font) {
      throw new Error('must provide a valid bitmap font');
    }

    const font = config.font;
    const text = config.text || '';
    this._setupSpaceGlyphs(font);

    const lines = wrapLines(text, config);
    const minWidth = config.width || 0;
    this.glyphs.length = 0;

    const maxLineWidth = lines.reduce((acc, l) => Math.max(acc, l.width, minWidth), 0);
    const lineHeight = numberOr(config.lineHeight, font.common.lineHeight);
    const baseline = font.common.base;
    const descender = lineHeight - baseline;
    const letterSpacing = config.letterSpacing || 0;
    const totalHeight = lineHeight * lines.length - descender;
    const align = parseAlign(config.align);

    let penY = -totalHeight;
    this._width = maxLineWidth;
    this._height = totalHeight;
    this._descender = descender;
    this._baseline = baseline;
    this._xHeight = getXHeight(font);
    this._capHeight = getCapHeight(font);
    this._lineHeight = lineHeight;
    this._ascender = lineHeight - descender - this._xHeight;

    lines.forEach((line, lineIdx) => {
      let penX = 0;
      let prevGlyph = null;
      for (let i = line.start; i < line.end; i++) {
        const glyph = this.getGlyph(font, text.charCodeAt(i));
        if (glyph) {
          if (prevGlyph) {
            penX += getKerning(font, prevGlyph.id, glyph.id);
          }
          let xPos = penX;
          if (align === ALIGN_CENTER) xPos += (maxLineWidth - line.width) / 2;
          else if (align === ALIGN_RIGHT) xPos += maxLineWidth - line.width;

          this.glyphs.push({
            position: [xPos, penY],
            data: glyph,
            index: i,
            line: lineIdx,
          });
          penX += glyph.xadvance + letterSpacing;
          prevGlyph = glyph;
        }
      }
      penY += lineHeight;
    });

    this._linesTotal = lines.length;
  }

  _setupSpaceGlyphs(font) {
    this._fallbackSpaceGlyph = null;
    this._fallbackTabGlyph = null;
    if (!font.chars || font.chars.length === 0) return;
    const space = getGlyphById(font, SPACE_CODE) || getMGlyph(font) || font.chars[0];
    this._fallbackSpaceGlyph = space;
    this._fallbackTabGlyph = {
      ...space,
      x: 0,
      y: 0,
      xadvance: this._opt.tabSize * space.xadvance,
      id: TAB_CODE,
      xoffset: 0,
      yoffset: 0,
      width: 0,
      height: 0,
    };
  }

  getGlyph(font, charCode) {
    const glyph = getGlyphById(font, charCode);
    if (glyph) return glyph;
    if (charCode === TAB_CODE) return this._fallbackTabGlyph;
    if (charCode === SPACE_CODE) return this._fallbackSpaceGlyph;
    return null;
  }

  computeMetrics(text, start, end, maxWidth) {
    const letterSpacing = this._opt.letterSpacing || 0;
    const font = this._opt.font;
    if (!font.chars || font.chars.length === 0) {
      return { start, end: start, width: 0 };
    }

    let curPen = 0;
    let curWidth = 0;
    let count = 0;
    let prevGlyph = null;
    const limit = Math.min(text.length, end);

    for (let i = start; i < limit; i++) {
      const glyph = this.getGlyph(font, text.charCodeAt(i));
      if (glyph) {
        if (prevGlyph) {
          curPen += getKerning(font, prevGlyph.id, glyph.id);
        }
        const nextPen = curPen + glyph.xadvance + letterSpacing;
        const nextWidth = curPen + glyph.width;
        if (nextWidth >= maxWidth || nextPen >= maxWidth) {
          break;
        }
        curPen = nextPen;
        curWidth = nextWidth;
        prevGlyph = glyph;
      }
      count++;
    }

    if (prevGlyph) {
      curWidth += prevGlyph.xoffset;
    }

    return { start, end: start + count, width: curWidth };
  }

  get width() { return this._width; }
  get height() { return this._height; }
  get descender() { return this._descender; }
  get ascender() { return this._ascender; }
  get xHeight() { return this._xHeight; }
  get baseline() { return this._baseline; }
  get capHeight() { return this._capHeight; }
  get lineHeight() { return this._lineHeight; }
}

export function createBMFontLayout(opt) {
  return new BMFontLayout(opt);
}
