import gsap from 'gsap';

const BLOCK_TAGS = new Set(['DIV', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'P', 'UL', 'OL', 'LI']);
const SPACE_CHARS = new Set([' ', '\u00A0', '\u202F']);
const CJT_CHAR_REGEX = /[\u4E00-\u9FFF\u3400-\u4DBF\u3040-\u309F\u30A0-\u30FF\uAC00-\uD7AF\u0E00-\u0E7F]/;
const DEFAULT_LINE_HEIGHT_RATIO = 1.3;
const DEFAULT_STAGGER_AMOUNT = 0.6;
const MAX_BR_ITERATIONS = 100;

function toElementArray(target) {
  if (!target || target.length === 0) return [];
  if (target.nodeName) return [target];
  return Array.from(target[0]?.nodeName ? target : document.querySelectorAll(target));
}

function splitCjtWord(fragment, token, wordsOut, nodesOut, createSpan) {
  const parts = token.split(/(\s+)/).filter(Boolean);
  for (const part of parts) {
    if (/^\s+$/.test(part)) {
      nodesOut.push(document.createTextNode(part));
      continue;
    }
    let latinBuffer = '';
    const flushLatin = () => {
      if (!latinBuffer) return;
      const span = createSpan(fragment, 'word', latinBuffer);
      wordsOut.push(span);
      nodesOut.push(span);
      latinBuffer = '';
    };
    for (const ch of Array.from(part)) {
      if (CJT_CHAR_REGEX.test(ch)) {
        flushLatin();
        const span = createSpan(fragment, 'word', ch);
        span.__isCJT = true;
        wordsOut.push(span);
        nodesOut.push(span);
      } else {
        latinBuffer += ch;
      }
    }
    flushLatin();
  }
}

// 文本逐行拆分器，用于支撑多行遮罩上滑入场动画
export class LineSplitter {
  constructor(target, options = {}) {
    this.isSplit = false;
    this.words = [];
    this.lines = [];
    this.originals = [];
    this.lineParents = [];
    this.elements = toElementArray(target);
    this.options = {
      lineThreshold: typeof options.lineThreshold === 'number' ? options.lineThreshold : 0.2,
      handleCJT: Boolean(options.handleCJT),
    };
    this.split();
  }

  split() {
    if (this.isSplit) this.revert();
    this.elements.forEach((el, index) => {
      el.__isParent = true;
      this.originals[index] = el.innerHTML.trim();
      el.innerHTML = el.innerHTML.trim().split('\u200b').join('<wbr>');
      this.collectLineParents(el);

      const words = this.splitIntoWords(el);
      this.words.push(...words);
      this.detectLineTops(el, words);
      this.insertLineBreaks(words);
      this.splitInlineAcrossBreaks(el);
      this.restoreWordElements(el);
      const builtLines = this.wrapLines(el);
      this.lines.push(...builtLines);

      builtLines.forEach((lineEl) => {
        lineEl.__words.forEach((wordEl) => {
          wordEl.insertAdjacentHTML('beforebegin', wordEl.textContent);
          wordEl.remove();
        });
        lineEl.normalize();
      });
      this.words.length = 0;
    });
    this.isSplit = true;
  }

  revert() {
    if (this.originals.length === 0) return;
    this.elements.forEach((el, idx) => {
      el.innerHTML = this.originals[idx];
    });
    this.lines.length = 0;
    this.words.length = 0;
    this.originals.length = 0;
    this.isSplit = false;
  }

  collectLineParents(root) {
    this.lineParents = [];
    const markBlocks = (node) => {
      node.normalize();
      Array.from(node.childNodes).forEach((child) => {
        child.normalize();
        child.__lineParent = Boolean(child.tagName && child.hasChildNodes() && BLOCK_TAGS.has(child.tagName));
        if (child.__lineParent && node.__lineParent && !node.__isParent) {
          node.__lineParent = false;
        }
        markBlocks(child);
      });
    };
    const gather = (node) => {
      Array.from(node.childNodes).forEach((child) => {
        if (child.__lineParent) {
          child.__idx = null;
          if (child.textContent.replace(/\s+/g, ' ').trim().length > 0) {
            child.__lines = [this.createLineSpan()];
            this.lineParents.push(child);
          }
        }
        gather(child);
      });
    };
    markBlocks(root);
    gather(root);
    if (this.lineParents.length === 0) {
      root.__lines = [this.createLineSpan()];
      root.__lineParent = true;
      root.__idx = null;
      this.lineParents.push(root);
    }
    root.__lineParent = true;
  }

  splitIntoWords(container) {
    container.normalize();
    const collected = [];
    const fragment = document.createDocumentFragment();
    const keptNodes = [];

    Array.from(container.childNodes).forEach((child) => {
      if (child.tagName && !child.hasChildNodes()) {
        keptNodes.push(child);
        return;
      }
      if (child.childNodes.length > 0) {
        keptNodes.push(child);
        collected.push(...this.splitIntoWords(child));
        return;
      }
      this.wrapTextNodeWords(fragment, child, collected, keptNodes);
    });

    keptNodes.forEach((node) => fragment.appendChild(node));
    container.innerHTML = '';
    container.appendChild(fragment);
    return collected;
  }

  wrapTextNodeWords(fragment, textNode, wordsOut, nodesOut) {
    const raw = textNode.wholeText || '';
    if (!raw.trim().length) {
      nodesOut.push(document.createTextNode(raw));
      return;
    }
    if (SPACE_CHARS.has(raw[0])) {
      nodesOut.push(document.createTextNode(raw[0]));
    }
    const trimmed = raw.trim();
    if (this.options.handleCJT) {
      splitCjtWord(fragment, trimmed, wordsOut, nodesOut, this.createWordSpan.bind(this));
    } else {
      trimmed.split(/([\s\u00A0\u202F]+)/).forEach((part, idx) => {
        if (idx % 2 === 1) {
          nodesOut.push(document.createTextNode(part));
        } else if (part) {
          const span = this.createWordSpan(fragment, 'word', part);
          wordsOut.push(span);
          nodesOut.push(span);
        }
      });
    }
    if (SPACE_CHARS.has(raw[raw.length - 1])) {
      nodesOut.push(document.createTextNode(raw[raw.length - 1]));
    }
  }

  offsetTopRelative(el, root) {
    let top = 0;
    let cur = el;
    while (cur && cur !== root && cur !== root.offsetParent) {
      top += cur.offsetTop;
      cur = cur.offsetParent;
    }
    return top;
  }

  detectLineTops(root, words) {
    let currentTop = -999;
    const fontSize = parseFloat(window.getComputedStyle(root).fontSize || '0');
    const threshold = fontSize * this.options.lineThreshold;
    words.forEach((word) => {
      const top = Math.round(this.offsetTopRelative(word, root));
      if (Math.abs(top - currentTop) > threshold) {
        currentTop = top;
      }
      word.__top = currentTop;
    });
  }

  findLineParent(el) {
    let cur = el.parentElement;
    while (cur && !cur.__lineParent) {
      cur = cur.parentElement;
    }
    return cur;
  }

  insertLineBreaks(words) {
    let activeParent = null;
    let prevTop = words[0]?.__top || 0;
    words.forEach((word, index) => {
      const prev = words[index - 1];
      if (prevTop === word.__top || !prev) return;
      const parent = this.findLineParent(word);
      if (!parent) return;
      if (!parent.__idx) parent.__idx = `l${word.__top}`;
      const hasAdjacentBr =
        word.parentElement?.previousElementSibling?.tagName === 'BR' ||
        word.previousElementSibling?.tagName === 'BR' ||
        prev.nextElementSibling?.tagName === 'BR';
      if (!hasAdjacentBr && (!activeParent || activeParent.__idx === parent.__idx)) {
        word.insertAdjacentHTML('beforebegin', '<br>');
      }
      activeParent = parent;
      prevTop = word.__top;
    });
  }

  findAllBreaks(root, onlyOriginal = true) {
    const result = [];
    const walk = (node) => {
      node.normalize();
      Array.from(node.childNodes).forEach((child) => {
        if (child.tagName === 'BR' && (!onlyOriginal || !child.__newBR)) {
          result.push(child);
        } else {
          walk(child);
        }
      });
    };
    walk(root);
    return result;
  }

  splitInlineAcrossBreaks(root) {
    const breaks = this.findAllBreaks(root, true);
    for (const br of breaks) {
      let steps = 0;
      let parent = br.parentElement;
      if (!parent) return;
      while (parent && !parent.__lineParent && steps < MAX_BR_ITERATIONS) {
        steps++;
        if (!parent.parentElement) return;
        const inner = parent.innerHTML;
        const clone = parent.cloneNode();
        const tag = clone.tagName.toLowerCase();
        const openTag = clone.outerHTML.split(`</${tag}>`).join('');
        const replaced = inner.split(/<br\b[^>]*>/).join(`</${tag}><br>${openTag.trim()}`);
        parent = parent.parentElement;
        parent.innerHTML = parent.innerHTML.replace(inner.trim(), replaced.trim());
        Array.from(parent.childNodes).forEach((child) => {
          if (child.tagName === 'BR') child.__newBR = true;
          else if (child.nodeType !== 3 && child.textContent.trim().length === 0) child.remove();
        });
      }
    }
  }

  restoreWordElements(root) {
    Array.from(root.getElementsByClassName('word')).forEach((el, idx) => {
      if (this.words[idx]) {
        el.replaceWith(this.words[idx]);
      }
    });
  }

  wrapLines(root) {
    const linesOut = [];
    this.findAllBreaks(root, false).forEach((br) => {
      const parent = this.findLineParent(br);
      const lineSpan = this.createLineSpan();
      parent?.__lines?.push(lineSpan);
    });

    this.lineParents.forEach((parent) => {
      let lineIdx = 0;
      Array.from(parent.childNodes).forEach((child) => {
        if (child.tagName === 'BR') {
          lineIdx++;
          child.remove();
        } else if (parent.__lines[lineIdx]) {
          parent.__lines[lineIdx].appendChild(child);
        }
      });
      parent.__lines.forEach((lineEl) => parent.appendChild(lineEl));
      linesOut.push(...parent.__lines);
    });

    linesOut.forEach((lineEl) => {
      lineEl.__words = Array.from(lineEl.getElementsByClassName('word'));
      lineEl.__wordCount = lineEl.__words.length;
    });
    return linesOut;
  }

  createLineSpan() {
    const span = document.createElement('span');
    span.style.setProperty('display', 'block');
    span.className = 'line';
    return span;
  }

  createWordSpan(fragment, className, text) {
    const span = document.createElement('span');
    span.style.setProperty('display', 'inline-block');
    span.className = className;
    span.textContent = text;
    span.setAttribute('aria-hidden', 'true');
    return fragment.appendChild(span);
  }
}

// 对目标元素集合执行分拆与逐行遮罩上滑入场动画
export async function animateLinesIn(elements, duration = 2, delay = 0) {
  const splitters = [];
  const animatedLines = [];
  const list = Array.from(elements || []);

  for (const el of list) {
    const splitter = new LineSplitter(el, {
      lineThreshold: 0,
      handleCJT: true,
    });
    splitters.push(splitter);

    splitter.lines.forEach((lineEl) => {
      const mask = document.createElement('div');
      mask.style.overflow = 'hidden';
      const style = window.getComputedStyle(lineEl);
      if (style.lineHeight !== 'normal' && style.lineHeight !== 'auto') {
        mask.style.height = `${parseFloat(style.lineHeight) + 1}px`;
      } else {
        mask.style.height = `${parseFloat(style.fontSize || '16') * DEFAULT_LINE_HEIGHT_RATIO}px`;
      }
      if (lineEl.parentNode) {
        lineEl.parentNode.insertBefore(mask, lineEl);
        mask.appendChild(lineEl);
      }
      gsap.set(lineEl, { y: '120%' });
      animatedLines.push(lineEl);
    });
  }

  if (animatedLines.length > 0) {
    gsap.to(animatedLines, {
      y: 0,
      delay,
      duration,
      ease: 'power2.inOut',
      stagger: {
        amount: DEFAULT_STAGGER_AMOUNT,
        from: 'start',
      },
    });
  }

  const revertAll = () => {
    splitters.forEach((s) => s.revert());
  };

  window.addEventListener('resize', revertAll);

  const cleanup = () => {
    window.removeEventListener('resize', revertAll);
  };
  cleanup._force = () => {
    gsap.killTweensOf(animatedLines);
    revertAll();
    cleanup();
  };

  return cleanup;
}
