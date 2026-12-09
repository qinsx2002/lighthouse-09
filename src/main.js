import './styles/base.css';
import { createApp } from 'vue';
import gsap from 'gsap';
import {
  IS_EDITOR_MODE,
  audioAutoplayStatus,
  resolveAudioUnlocked,
} from './config/env.js';
import { preloaderOverlay } from './preloader/PreloaderOverlay.js';
import { engineBridge } from './engine/EngineBridge.js';
import { store } from './store/index.js';
import { router } from './router/index.js';
import App from './App.vue';

const BOOT_TIMEOUT_MS = 45000;

function withTimeout(promise, ms, stageName) {
  let timerId = null;
  const timeoutPromise = new Promise((_, reject) => {
    timerId = setTimeout(() => {
      reject(new Error(`Boot stage "${stageName}" timed out after ${ms}ms`));
    }, ms);
  });
  return Promise.race([promise, timeoutPromise]).finally(() => {
    if (timerId != null) clearTimeout(timerId);
  });
}

// 应用总引导类：协调预加载、3D 引擎启动与 Vue UI 挂载
class ApplicationBootstrap {
  constructor() {
    this.vueApp = null;
    this.stage = 'init';
    this._onResize = () => {
      engineBridge.resize(window.innerWidth, window.innerHeight);
    };
    this.boot().catch((error) => {
      this.handleBootError(error);
    });
  }

  async boot() {
    // 调宽低帧率平滑阈值，避免软件渲染场景下文本入场与界面过渡动画过度降速
    gsap.ticker.lagSmoothing(2000, 100);

    this.stage = 'preloader';
    await withTimeout(preloaderOverlay.preload(), BOOT_TIMEOUT_MS, this.stage);

    this.stage = 'engine-preload';
    await withTimeout(engineBridge.preload(), BOOT_TIMEOUT_MS, this.stage);

    this.stage = 'engine-start';
    await withTimeout(engineBridge.start(), BOOT_TIMEOUT_MS, this.stage);

    this.stage = 'resize';
    await engineBridge.resize(window.innerWidth, window.innerHeight);
    window.addEventListener('resize', this._onResize);

    this.stage = 'preloader-fade';
    await preloaderOverlay.fade();

    this.stage = 'engine-play';
    await engineBridge.play();
    store.commit('setGraphicsLoaded', true);

    gsap.delayedCall(0.01, () => {
      if (audioAutoplayStatus.requiresUserGesture === false) {
        resolveAudioUnlocked();
      }
    });

    this.stage = 'preloader-stop';
    await preloaderOverlay.stop();

    this.stage = 'vue-mount';
    this.mountVue();
    this.stage = 'ready';
  }

  handleBootError(error) {
    console.error(`[ApplicationBootstrap] Failed during stage "${this.stage}":`, error);
    const preloaderEl = document.querySelector('#preloader');
    if (preloaderEl) {
      preloaderEl.style.display = 'none';
    }
    const existing = document.querySelector('#boot-error-overlay');
    if (existing) existing.remove();

    const overlay = document.createElement('div');
    overlay.id = 'boot-error-overlay';
    overlay.setAttribute('role', 'alert');
    overlay.style.cssText = [
      'position:fixed',
      'inset:0',
      'z-index:10000',
      'display:flex',
      'flex-direction:column',
      'align-items:center',
      'justify-content:center',
      'gap:16px',
      'padding:24px',
      'background:#0a0a0c',
      'color:#f5f5f7',
      'font-family:monospace',
      'text-align:center',
    ].join(';');

    const title = document.createElement('h1');
    title.textContent = '3D Engine Initialization Failed';
    title.style.cssText = 'margin:0;font-size:20px;color:#ff2a55;letter-spacing:0.08em;';

    const detail = document.createElement('p');
    detail.textContent = `[${this.stage}] ${error?.message || String(error)}`;
    detail.style.cssText = 'margin:0;max-width:560px;font-size:13px;opacity:0.8;word-break:break-word;';

    const retryBtn = document.createElement('button');
    retryBtn.type = 'button';
    retryBtn.textContent = 'RELOAD';
    retryBtn.style.cssText =
      'padding:10px 22px;border:1px solid #ff2a55;background:transparent;color:#fff;cursor:pointer;font-family:monospace;letter-spacing:0.12em;';
    retryBtn.addEventListener('click', () => window.location.reload());

    overlay.append(title, detail, retryBtn);
    document.body.appendChild(overlay);
  }

  mountVue() {
    if (IS_EDITOR_MODE === true) return;
    this.vueApp = createApp(App);
    this.vueApp.use(store);
    this.vueApp.use(router);
    this.vueApp.mount('#app');
  }
}

new ApplicationBootstrap();
