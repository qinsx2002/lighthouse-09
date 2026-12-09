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

// 应用总引导类：协调预加载、3D 引擎启动与 Vue UI 挂载
class ApplicationBootstrap {
  constructor() {
    this.vueApp = null;
    this.boot();
  }

  async boot() {
    // 调宽低帧率平滑阈值，避免软件渲染场景下文本入场与界面过渡动画过度降速
    gsap.ticker.lagSmoothing(2000, 100);
    await preloaderOverlay.preload();
    await engineBridge.preload();
    await engineBridge.start();
    await engineBridge.resize(window.innerWidth, window.innerHeight);

    window.addEventListener('resize', () => {
      engineBridge.resize(window.innerWidth, window.innerHeight);
    });

    await preloaderOverlay.fade();
    await engineBridge.play();
    store.commit('setGraphicsLoaded', true);

    gsap.delayedCall(0.01, () => {
      if (audioAutoplayStatus.requiresUserGesture === false) {
        resolveAudioUnlocked();
      }
    });

    await preloaderOverlay.stop();
    this.mountVue();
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
