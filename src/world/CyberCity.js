import {
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  SRGBColorSpace,
  VideoTexture,
} from 'three/webgpu';
import cityLayout from '../data/cityLayout.json';
import { CDN_BASE_URL } from '../config/constants.js';
import { eventBus, Events } from '../config/events.js';
import { AppState } from '../config/states.js';
import {
  IS_DEBUG,
  IS_EDITOR_MODE,
  IS_IOS,
  IS_MOBILE,
  SUPPORTS_WEBM,
  getDebugGui,
  runtimeFlags,
  useCdn,
} from '../config/env.js';
import { assetLoader } from '../engine/AssetLoader.js';
import { CityInstancer } from './CityInstancer.js';

const BILLBOARD_HEIGHT = 350;
const BILLBOARD_ASPECT = 16 / 9;

export class CyberCity extends Group {
  constructor() {
    super();
    this.lastScene = null;
    this.isLobbyScene = true;
    this._decorativeVideoEl = null;
    this._decorativeVideoStarted = false;
    this._decorativeActive = false;

    if (IS_DEBUG) {
      getDebugGui().then((gui) => {
        if (!gui) return;
        this.gui = gui.addFolder('Instancer');
        this.gui.add(this, 'export').name('export');
        this.gui.add(this, 'copyClipboard').name('copy to clipboard');
      });
    }

    this._onVisibility = (visible) => {
      if (!this._decorativeVideoEl) return;
      if (!visible) {
        this._decorativeVideoEl.pause();
      } else if (this._decorativeActive) {
        this._decorativeVideoEl.play().catch((err) => {
          console.debug('[CyberCity] Decorative video resume deferred:', err);
        });
      }
    };
    eventBus.on(Events.VISIBILITY, this._onVisibility);
  }

  _ensureDecorativeVideo() {
    if (
      this._decorativeVideoStarted ||
      runtimeFlags.lowPowerMode !== false ||
      typeof document === 'undefined'
    ) {
      return;
    }
    this._decorativeVideoStarted = true;

    const video = document.createElement('video');
    video.crossOrigin = 'anonymous';
    video.loop = true;
    video.muted = true;
    video.playsInline = true;
    video.setAttribute('playsinline', '');
    let attached = false;

    if (IS_MOBILE && IS_IOS) {
      document.body.appendChild(video);
      video.style.width = '5px';
      video.style.height = '5px';
    }

    video.addEventListener('canplay', () => {
      if (attached) return;
      const tex = new VideoTexture(video);
      tex.colorSpace = SRGBColorSpace;
      this.decorativeVideo = new Mesh(
        new PlaneGeometry(1, 1),
        new MeshBasicMaterial({ map: tex, side: DoubleSide })
      );
      this.decorativeVideo.scale.set(
        BILLBOARD_HEIGHT * BILLBOARD_ASPECT,
        BILLBOARD_HEIGHT,
        BILLBOARD_HEIGHT
      );
      this.decorativeVideo.position.set(-550, this.decorativeVideo.scale.y * 0.5, -350);
      this.decorativeVideo.rotation.set(0, Math.PI * 0.5, 0);
      this.add(this.decorativeVideo);
      if (this._decorativeActive) {
        video.play().catch((err) => {
          console.debug('[CyberCity] Decorative video autoplay deferred:', err);
        });
      }
      attached = true;
    });

    video.addEventListener('error', () => {
      console.debug('[CyberCity] Decorative skyline video unavailable');
    });

    let src = useCdn ? `${CDN_BASE_URL}derivative.mp4` : '/videos/derivative.mp4';
    if (useCdn && SUPPORTS_WEBM) {
      src = src.replace('.mp4', '.webm');
    }
    video.src = src;
    video.load();
    this._decorativeVideoEl = video;
  }

  _setDecorativeVideoPlayback(active) {
    this._decorativeActive = active;
    if (active) {
      this._ensureDecorativeVideo();
      if (this._decorativeVideoEl && this._decorativeVideoEl.paused) {
        this._decorativeVideoEl.play().catch((err) => {
          console.debug('[CyberCity] Decorative video play deferred:', err);
        });
      }
    } else if (this._decorativeVideoEl && !this._decorativeVideoEl.paused) {
      this._decorativeVideoEl.pause();
    }
  }

  async preload() {
    this.kitScene = await assetLoader.loadKit('/models/cyberfix.glb');
    this.instancer = new CityInstancer(this.kitScene);
  }

  async setState(nextState) {
    switch (nextState) {
      case AppState.VOID:
        this.initScene({ hasNotId: 'about' });
        this._setDecorativeVideoPlayback(false);
        break;
      case AppState.IDLE:
        this.initScene({ hasNotId: 'about' });
        this._setDecorativeVideoPlayback(true);
        break;
      case AppState.WORKS:
        this.initScene({ hasNotId: 'about' });
        this._setDecorativeVideoPlayback(false);
        break;
      case AppState.ABOUT:
        this.initScene({ hasInId: 'about' });
        this._setDecorativeVideoPlayback(false);
        break;
    }
  }

  initScene(filter = {}) {
    const cfg = { hasInId: null, hasNotId: null, ...filter };
    if (IS_EDITOR_MODE) {
      cfg.hasInId = null;
      cfg.hasNotId = null;
    }
    if (
      this.lastScene != null &&
      this.lastScene.hasInId === cfg.hasInId &&
      this.lastScene.hasNotId === cfg.hasNotId
    ) {
      return;
    }
    if (this.lastScene != null) {
      this.clean();
      this.lastScene = null;
    }
    this.create(cfg);
    this.lastScene = cfg;
  }

  clean() {
    if (this.instancer) this.instancer.clear();
  }

  create(filter) {
    const categories = Object.keys(cityLayout);
    for (let i = 0; i < categories.length; i++) {
      const cat = categories[i];
      const entries = cityLayout[cat];
      if (!this.instancer.items[cat]) continue;

      for (let j = 0; j < entries.length; j++) {
        const entry = entries[j];
        if (filter.hasInId != null && (entry.scriptData == null || entry.scriptData.id !== filter.hasInId)) {
          continue;
        }
        if (filter.hasNotId != null && entry.scriptData != null && entry.scriptData.id === filter.hasNotId) {
          continue;
        }

        const transform = {
          position: entry.position,
          rotation: entry.rotation,
          scale: entry.scale,
        };
        if (entry.scriptData != null) {
          transform.scriptData = entry.scriptData;
        }
        this.instancer.items[cat].spawn(transform);
      }
    }
  }

  export() {
    const payload = { kit: this.instancer.export() };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'instancer_data.json';
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  copyClipboard() {
    const payload = { kit: this.instancer.export() };
    if (navigator.clipboard) {
      navigator.clipboard.writeText(JSON.stringify(payload, null, 2)).catch((err) => {
        console.warn('[CyberCity] Clipboard write failed:', err);
      });
    }
  }
}
