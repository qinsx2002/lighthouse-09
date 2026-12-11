import gsap from 'gsap';
import preloaderAtlas from '../data/preloaderAtlas.json';
import { SpriteSheetPlayer } from './SpriteSheetPlayer.js';

const PRELOADER_FPS = 24;
const MIN_DISPLAY_DURATION_MS = 300;
const FADE_OUT_DURATION_SECONDS = 0.45;
const PRELOADER_WEBP_PATH = `${import.meta.env.BASE_URL}preloader/preloader.webp`;
const PRELOADER_PNG_PATH = `${import.meta.env.BASE_URL}preloader/preloader.png`;

function loadImageWithFallback(primaryUrl, fallbackUrl) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => {
      if (!fallbackUrl || img.src.endsWith(fallbackUrl)) {
        reject(new Error(`预加载图集图片加载失败: ${primaryUrl}`));
        return;
      }
      img.src = fallbackUrl;
    };
    img.src = primaryUrl;
  });
}

// 入口全屏预加载遮罩控制器（取消 4s 强锁屏，关键路径就绪后仅保留 300ms 防闪烁）
export class PreloaderOverlay {
  constructor() {
    this.container = typeof document !== 'undefined' ? document.querySelector('#preloader') : null;
    this.sprite = null;
    this.startTimestamp = 0;

    if (this.container) {
      this.container.style.display = 'block';
      this.container.style.opacity = '1';
      this.container.style.width = '100%';
      this.container.style.height = '100%';
      this.container.style.position = 'fixed';
      this.container.style.top = '0';
      this.container.style.left = '0';
      this.container.style.zIndex = '9999';
      this.container.style.background = 'black';
    }
  }

  async preload() {
    const image = await loadImageWithFallback(PRELOADER_WEBP_PATH, PRELOADER_PNG_PATH);
    this.sprite = new SpriteSheetPlayer([image], [preloaderAtlas], {
      fps: PRELOADER_FPS,
      retina: false,
      autoplay: true,
      loop: true,
    });
    if (this.container) {
      this.container.appendChild(this.sprite.canvasTarget);
    }
    this.startTimestamp = Date.now();
  }

  fade() {
    return new Promise((resolve) => {
      const elapsed = Date.now() - this.startTimestamp;
      if (elapsed < MIN_DISPLAY_DURATION_MS) {
        gsap.delayedCall((MIN_DISPLAY_DURATION_MS - elapsed) / 1000, resolve);
      } else {
        resolve();
      }
    });
  }

  stop() {
    return new Promise((resolve) => {
      if (!this.container) {
        resolve();
        return;
      }
      gsap.to(this.container, {
        duration: FADE_OUT_DURATION_SECONDS,
        opacity: 0,
        onComplete: () => {
          if (this.sprite) {
            this.sprite.pause();
          }
          this.container.style.display = 'none';
          if (this.container.parentNode) {
            this.container.parentNode.removeChild(this.container);
          }
          resolve();
        },
      });
    });
  }
}

export const preloaderOverlay = new PreloaderOverlay();
