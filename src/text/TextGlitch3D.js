const KATAKANA_CHARS = [
  'ア', 'イ', 'ウ', 'エ', 'オ', 'カ', 'キ', 'ク', 'ケ', 'コ',
  'サ', 'シ', 'ス', 'セ', 'ソ', 'タ', 'チ', 'ツ', 'テ', 'ト',
  'ナ', 'ニ', 'ヌ', 'ネ', 'ノ', 'ハ', 'ヒ', 'フ', 'ヘ', 'ホ',
  'ヤ', 'ユ', 'ヨ', 'ラ', 'リ', 'ル', 'レ', 'ロ', 'ワ', 'ン',
  'ガ', 'ギ', 'グ', 'ゲ', 'ゴ', 'ザ', 'ジ', 'ズ', 'ゼ', 'ゾ',
];

const ASCII_CHARS =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!@#$%^&*()-_+=[]{}|\\:;"\'<>,.?/'.split(
    ''
  );

export class TextGlitch3D {
  constructor(text, options = {}) {
    this.originalText = text;
    this.originalLength = text.length;
    this.countBack = this.originalLength;
    this.countLimit = this.originalLength;
    this.renderEvent = this.render.bind(this);
    this.newlinePositions = [];

    for (let i = 0; i < text.length; i++) {
      if (text[i] === '\n') this.newlinePositions.push(i);
    }

    this.callback = options.callback || (() => {});
    this.characterType = options.characterType || 'normal';
    this.currentText = '';
    this.timer = null;
    this.callback(this.currentText);
  }

  setNewText(text) {
    this.originalText = text;
    this.originalLength = text.length;
    this.countBack = this.originalLength;
    this.countLimit = this.originalLength;
    this.newlinePositions = [];
    for (let i = 0; i < text.length; i++) {
      if (text[i] === '\n') this.newlinePositions.push(i);
    }
    this.currentText = text;
    this.callback(this.currentText);
  }

  reset() {
    this.currentText = '';
    this.callback(this.currentText);
  }

  setCharacterType(type) {
    this.characterType = type;
  }

  setCallback(cb) {
    this.callback = cb || (() => {});
  }

  start(step = 0.3, speed = 0.025) {
    this.speed = speed || 0.025;
    this.countPlus = step;
    this.count = 0;
    if (this.timer) clearTimeout(this.timer);
    this.render();
  }

  render() {
    const remaining = this.countLimit - this.count;
    if (remaining <= this.originalLength) {
      const revealed = this.originalLength - remaining;
      const str = this.originalText.slice(0, revealed) + this.randomString(remaining);
      this.currentText = this.preserveNewlines(str);
    } else if (this.count + 2 < this.originalLength) {
      this.currentText = this.preserveNewlines(this.randomString(Math.min(this.count + 2, 9)));
    } else {
      this.currentText = this.preserveNewlines(this.randomString(9));
    }

    this.callback(this.currentText);

    if (this.count < this.countLimit) {
      this.count += this.countPlus;
      this.timer = setTimeout(this.renderEvent, this.speed * 1000);
    } else {
      this.currentText = this.originalText;
      this.callback(this.currentText);
    }
  }

  setRandom(length) {
    this.currentText = this.randomString(length);
    this.callback(this.currentText);
  }

  randomString(length) {
    const pool = this.characterType === 'katakana' ? KATAKANA_CHARS : ASCII_CHARS;
    let out = '';
    for (let i = 0; i < length; i++) {
      out += pool[Math.floor(Math.random() * pool.length)];
    }
    return out;
  }

  stop() {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  getCurrentText() {
    return this.currentText;
  }

  preserveNewlines(str) {
    if (this.newlinePositions.length === 0) return str;
    let out = str;
    for (const pos of this.newlinePositions) {
      if (pos < out.length) {
        out = `${out.slice(0, pos)}\n${out.slice(pos + 1)}`;
      } else if (pos === out.length) {
        out += '\n';
      }
    }
    return out;
  }
}
