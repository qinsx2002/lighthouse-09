import gsap from 'gsap';

const KATAKANA_CHARS = [
  'ア', 'イ', 'ウ', 'エ', 'オ',
  'カ', 'キ', 'ク', 'ケ', 'コ',
  'サ', 'シ', 'ス', 'セ', 'ソ',
  'タ', 'チ', 'ツ', 'テ', 'ト',
  'ナ', 'ニ', 'ヌ', 'ネ', 'ノ',
  'ハ', 'ヒ', 'フ', 'ヘ', 'ホ',
  'ヤ', 'ユ', 'ヨ',
  'ラ', 'リ', 'ル', 'レ', 'ロ',
  'ワ', 'ン',
  'ガ', 'ギ', 'グ', 'ゲ', 'ゴ',
  'ザ', 'ジ', 'ズ', 'ゼ', 'ゾ',
];

const NORMAL_CHARS = Array.from(
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!@#$%^&*()-_+=[]{}|\\:;"\'<>,.?/'
);

const DEFAULT_STEP = 0.3;
const DEFAULT_SPEED_SECONDS = 0.025;
const MAX_SCRAMBLE_PREVIEW = 9;

// 2D DOM 文本故障解码动画器
export class TextGlitch2D {
  constructor(element, options = {}) {
    this.element = element;
    this.originalText = element.innerHTML;
    this.originalLength = this.originalText.length;
    this.countBack = this.originalLength;
    this.countLimit = this.originalLength;
    this.characterType = options.characterType || 'katakana';
    this.renderEvent = this.render.bind(this);
    this.timer = null;

    this.originalWidth = element.offsetWidth;
    if (this.originalWidth > 0) {
      this.element.style.width = `${this.originalWidth}px`;
    }
    this.element.style.overflow = 'hidden';
    this.element.style.whiteSpace = 'nowrap';
    this.element.innerHTML = '';
  }

  setNewText(text) {
    this.element.innerHTML = text;
    this.originalText = text;
    this.originalLength = this.originalText.length;
    this.countBack = this.originalLength;
    this.countLimit = this.originalLength;
  }

  reset() {
    this.element.innerHTML = '';
  }

  restoreOriginalStyling() {
    this.element.style.width = '';
    this.element.style.overflow = '';
    this.element.style.whiteSpace = '';
  }

  setCharacterType(type) {
    this.characterType = type;
  }

  start(step = DEFAULT_STEP, speedSeconds = DEFAULT_SPEED_SECONDS) {
    this.speed = speedSeconds || DEFAULT_SPEED_SECONDS;
    this.countPlus = step;
    this.count = 0;
    if (this.timer) {
      this.timer.kill();
    }
    this.timer = gsap.delayedCall(this.speed, this.renderEvent);
  }

  render() {
    const remaining = this.countLimit - this.count;
    if (remaining <= this.originalLength) {
      const revealedLen = this.originalLength - remaining;
      const prefix = this.originalText.slice(0, revealedLen);
      this.element.innerHTML = prefix + this.randomString(remaining);
    } else if (this.count + 2 < this.originalLength) {
      this.element.innerHTML = this.randomString(Math.min(this.count + 2, MAX_SCRAMBLE_PREVIEW));
    } else {
      this.element.innerHTML = this.randomString(MAX_SCRAMBLE_PREVIEW);
    }

    if (this.count < this.countLimit) {
      this.count += this.countPlus;
      this.timer = gsap.delayedCall(this.speed, this.renderEvent);
    } else {
      this.element.innerHTML = this.originalText;
    }
  }

  setRandom(length) {
    this.element.innerHTML = this.randomString(length);
  }

  resize() {
    const currentHtml = this.element.innerHTML;
    this.restoreOriginalStyling();
    this.element.innerHTML = this.originalText;
    this.originalWidth = this.element.offsetWidth;
    if (this.originalWidth > 0) {
      this.element.style.width = `${this.originalWidth}px`;
    }
    this.element.style.overflow = 'hidden';
    this.element.style.whiteSpace = 'nowrap';
    this.element.innerHTML = currentHtml;
  }

  randomString(length) {
    const pool = this.characterType === 'katakana' ? KATAKANA_CHARS : NORMAL_CHARS;
    const count = Math.max(0, Math.ceil(length));
    let output = '';
    for (let i = 0; i < count; i++) {
      output += pool[Math.floor(Math.random() * pool.length)];
    }
    return output;
  }

  destroy() {
    if (this.timer) {
      this.timer.kill();
      this.timer = null;
    }
  }
}
