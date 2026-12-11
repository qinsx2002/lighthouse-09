import {
  DataTexture,
  DoubleSide,
  LinearFilter,
  Mesh,
  Object3D,
  PlaneGeometry,
  RGBAFormat,
  SRGBColorSpace,
  VideoTexture,
} from 'three/webgpu';
import { vec4 } from 'three/tsl';
import VirtualScroll from 'virtual-scroll';
import worksRaw from '../data/works.json';
import { eventBus, Events } from '../config/events.js';
import {
  AVATAR_HEIGHT_SCALE,
  CAMERA_OFFSET,
  CDN_BASE_URL,
  WORLD_FOG_RADIUS,
  setCameraOffset,
} from '../config/constants.js';
import { IS_DESKTOP, IS_IOS, IS_MOBILE, SUPPORTS_WEBM, useCdn } from '../config/env.js';
import { AppState, appState } from '../config/states.js';
import { assetLoader } from '../engine/AssetLoader.js';
import { globals } from '../engine/Globals.js';
import { PluginBasicNodeMaterial, videoTransitionPlugin } from '../graphics/NodeMaterialPlugins.js';
import { WorksText3D } from './WorksText3D.js';

function createOrderedWorksData() {
  const copy = JSON.parse(JSON.stringify(worksRaw));
  copy.reverse();
  const last = copy.pop();
  copy.unshift(last);
  return { content: copy };
}

export const orderedWorksData = createOrderedWorksData();

// 严格限制最多 3 个活跃视频解码器（prev / current / next），防止 iOS Safari 硬件解码器爆仓
const MAX_VIDEO_LRU_SLOTS = 3;

function easeInOutQuad(t) {
  return t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t;
}

function getPosterUrl(project) {
  const base = project.video.replace(/\.(mp4|webm)$/i, '');
  return `/videos/posters/${base}.webp`;
}

function createFallbackTexture() {
  const tex = new DataTexture(new Uint8Array([8, 8, 12, 255]), 1, 1, RGBAFormat);
  tex.colorSpace = SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export class WorksVideoScreen extends Object3D {
  constructor() {
    super();
    this._cacheCurrentIndex = 0;
    this._cacheNextIndex = 1;
    this.currentDirection = 0;
    this.currentData = null;
    this.fallbackTexture = createFallbackTexture();
    this.posterCache = new Map();
    this.scroller = null;
    this.updateEvent = null;
    this.keyDownEvent = null;
    this._isWorkActive = false;

    this._onVisibility = (visible) => {
      if (!visible) {
        this.pauseAllVideos();
      } else if (this._isWorkActive) {
        this.playActiveVideos();
      }
    };
    eventBus.on(Events.VISIBILITY, this._onVisibility);
  }

  async preload() {
    // 取消首屏下载 loading.mp4 及 Blob URL 泄漏，直接用 0 阻塞首帧 WebP Poster 秒开大屏
    this.init();
    this.loadPosterIfNeeded(0);
  }

  init() {
    this.contentLength = orderedWorksData.content.length;
    this.currentProjectIndex = 0;
    this.nextProjectIndex = 1;
    this.isTransitioning = false;
    this.transitionStartTime = 0;
    this.transitionDuration = 1200;
    this.lastScrollTime = 0;
    this.scrollCooldown = 1200;
    this.transitionDirection = 1;

    this.videoCache = new Map();
    this.videoTextureCache = new Map();
    this.activeVideoIndices = new Set();

    this.material = new PluginBasicNodeMaterial({
      name: 'video_screen',
      plugins: [videoTransitionPlugin],
      side: DoubleSide,
    });

    this.material.videoMap = this.fallbackTexture;
    this.material.videoMap2 = this.fallbackTexture;
    this.material.noiseTex = globals.noiseTex;
    this.material.transition = 0;
    this.material.isTransitionning = 0;
    this.material.intensity = 1;

    this.videoMesh = new Mesh(new PlaneGeometry(1, 1, 1, 1), this.material);
    this.videoMesh.material.emissiveNode = vec4(0, 0, 0, 1);
    this.videoMesh.scale.set(WORLD_FOG_RADIUS, WORLD_FOG_RADIUS, 1);
    this.videoMesh.rotation.y = Math.PI;
    this.videoMesh.position.z = CAMERA_OFFSET.z;
    this.add(this.videoMesh);

    setCameraOffset({
      x: this.videoMesh.position.x,
      y: this.videoMesh.position.y,
      z: this.videoMesh.position.z,
    });

    this.text = new WorksText3D(this);
    this.text.initText(orderedWorksData);
    this.resize();
  }

  loadPosterIfNeeded(index) {
    if (index < 0 || index >= this.contentLength) return this.fallbackTexture;
    if (this.posterCache.has(index)) {
      return this.posterCache.get(index);
    }
    const project = orderedWorksData.content[index];
    const tex = assetLoader.loadTexture(getPosterUrl(project));
    tex.minFilter = LinearFilter;
    tex.magFilter = LinearFilter;
    tex.generateMipmaps = false;
    tex.colorSpace = SRGBColorSpace;
    this.posterCache.set(index, tex);

    if (index === this._cacheCurrentIndex && !this.videoTextureCache.get(index)?.loaded) {
      this.material.videoMap = tex;
    } else if (index === this._cacheNextIndex && !this.videoTextureCache.get(index)?.loaded) {
      this.material.videoMap2 = tex;
    }
    return tex;
  }

  _touchLru(index) {
    if (!this.videoCache.has(index)) return;
    const video = this.videoCache.get(index);
    this.videoCache.delete(index);
    this.videoCache.set(index, video);
  }

  _evictLruIfNeeded() {
    while (this.videoCache.size > MAX_VIDEO_LRU_SLOTS) {
      let victimKey = null;
      for (const key of this.videoCache.keys()) {
        if (!this.activeVideoIndices.has(key)) {
          victimKey = key;
          break;
        }
      }
      if (victimKey == null) break;
      this._releaseVideoSlot(victimKey);
    }
  }

  _releaseVideoSlot(index) {
    const video = this.videoCache.get(index);
    if (video) {
      video.pause();
      video.removeAttribute('src');
      video.load();
      if (IS_MOBILE && video.parentNode) {
        video.parentNode.removeChild(video);
      }
      this.videoCache.delete(index);
    }
    const tex = this.videoTextureCache.get(index);
    if (tex) {
      tex.dispose();
      this.videoTextureCache.delete(index);
    }
  }

  initVideo(project, index) {
    const video = document.createElement('video');
    video.crossOrigin = 'anonymous';
    let src = useCdn ? CDN_BASE_URL + project.video : `/videos/${project.video}`;
    if (SUPPORTS_WEBM) {
      src = src.replace('.mp4', '.webm');
    }
    video.src = src;
    video.loop = true;
    video.muted = true;
    video.preload = 'auto';
    video.setAttribute('playsinline', '');
    video.playsInline = true;

    const tex = new VideoTexture(video);
    tex.minFilter = LinearFilter;
    tex.magFilter = LinearFilter;
    tex.generateMipmaps = false;
    tex.colorSpace = SRGBColorSpace;

    let ready = false;
    video.addEventListener('canplay', () => {
      if (ready || !this.videoCache.has(index)) return;
      tex.loaded = true;
      ready = true;
      if (this._isWorkActive && this.activeVideoIndices.has(index)) {
        this._attachAndPlayVideo(video);
      }
      this._applyBoundTextures(this._cacheCurrentIndex, this._cacheNextIndex);
    });

    video.load();
    this.videoCache.set(index, video);
    this.videoTextureCache.set(index, tex);
    this._evictLruIfNeeded();
    return { video, videoTexture: tex };
  }

  _attachAndPlayVideo(video) {
    if (IS_MOBILE && IS_IOS && !video.parentNode) {
      document.body.appendChild(video);
      video.style.width = '5px';
      video.style.height = '5px';
    }
    video.play().catch((err) => {
      console.debug('[WorksVideoScreen] Video playback deferred:', err);
    });
  }

  loadVideoIfNeeded(index) {
    if (index < 0 || index >= this.contentLength) return;
    this.loadPosterIfNeeded(index);
    if (this.videoCache.has(index)) {
      this._touchLru(index);
      return;
    }
    this.initVideo(orderedWorksData.content[index], index);
  }

  pauseInactiveVideos() {
    this.videoCache.forEach((video, idx) => {
      if (!this.activeVideoIndices.has(idx) && !video.paused) {
        video.pause();
        if (IS_MOBILE && video.parentNode) {
          video.parentNode.removeChild(video);
        }
      }
    });
  }

  playActiveVideos() {
    this.activeVideoIndices.forEach((idx) => {
      const video = this.videoCache.get(idx);
      if (video && video.paused) {
        this._attachAndPlayVideo(video);
      }
    });
  }

  _applyBoundTextures(curIdx, nextIdx) {
    const texA = this.videoTextureCache.get(curIdx);
    const texB = this.videoTextureCache.get(nextIdx);
    const posterA = this.loadPosterIfNeeded(curIdx);
    const posterB = this.loadPosterIfNeeded(nextIdx);

    this.material.videoMap = texA?.loaded ? texA : posterA;
    this.material.videoMap2 = texB?.loaded ? texB : posterB;
  }

  updateVideoTextures(curIdx, nextIdx) {
    this.activeVideoIndices.clear();
    this.activeVideoIndices.add(curIdx);
    this.activeVideoIndices.add(nextIdx);

    this.loadVideoIfNeeded(curIdx);
    this.loadVideoIfNeeded(nextIdx);
    this._applyBoundTextures(curIdx, nextIdx);
    this.pauseInactiveVideos();
    if (this._isWorkActive) {
      this.playActiveVideos();
    }
    this._cacheCurrentIndex = curIdx;
    this._cacheNextIndex = nextIdx;
  }

  setState(state) {
    this.material.intensity = 1;
    switch (state) {
      case AppState.VOID:
      case AppState.IDLE:
        this.desactivateWork();
        break;
      case AppState.WORKS:
        this.material.intensity = 0.5;
        this.activateWork();
        this.text.show(this.currentProjectIndex, -1, true);
        break;
      case AppState.INFO:
        this.material.intensity = 1;
        if (this.text) {
          this.remove(this.text);
          this.text.reset();
        }
        break;
    }
  }

  resize() {
    this.videoMesh.scale.set(WORLD_FOG_RADIUS * AVATAR_HEIGHT_SCALE, WORLD_FOG_RADIUS, 1);
    this.videoMesh.position.x = WORLD_FOG_RADIUS * AVATAR_HEIGHT_SCALE * 0.5;
    this.videoMesh.position.y = this.videoMesh.scale.y * 0.5;
    this.videoMesh.position.z = CAMERA_OFFSET.z;
    this.text.resize(WORLD_FOG_RADIUS * AVATAR_HEIGHT_SCALE);
    setCameraOffset({
      x: this.videoMesh.position.x,
      y: this.videoMesh.position.y,
      z: this.videoMesh.position.z,
    });
  }

  update() {
    if (appState.current === AppState.WORKS && IS_DESKTOP) {
      this.text.performRaycast();
    }

    const now = performance.now();
    if (this.isTransitioning) {
      const progress = Math.min((now - this.transitionStartTime) / this.transitionDuration, 1);
      const eased = easeInOutQuad(progress);
      this.material.transition = this.transitionDirection > 0 ? eased : 1 - eased;
      this.material.isTransitionning =
        this.material.transition !== 0 && this.material.transition !== 1 ? 1 : 0;

      if (progress >= 1) {
        this.isTransitioning = false;
        this.material.transition = 0;
        this.nextProjectIndex = (this.currentProjectIndex + 1) % this.contentLength;
        this.updateVideoTextures(this.currentProjectIndex, this.nextProjectIndex);
      }
    }

    if (!this.isTransitioning) {
      this.text.show(this.currentProjectIndex, this.currentDirection);
    } else {
      this.text.hide(this.currentDirection);
    }

    // 预热第 3 槽 Poster（解码器严格控制在 3 槽 LRU 内，切页不触发多余下载）
    const prefetchIdx = (this.currentProjectIndex + 1) % this.contentLength;
    this.loadPosterIfNeeded(prefetchIdx);
  }

  transitionToProject(direction, explicitIndex = null) {
    const now = performance.now();
    if (
      now - this.lastScrollTime < this.scrollCooldown ||
      this.isTransitioning ||
      (explicitIndex == null && this.currentProjectIndex === 0 && direction > 0)
    ) {
      return;
    }

    this.lastScrollTime = now;
    let nextIdx = this.currentProjectIndex + direction;
    if (nextIdx >= this.contentLength) nextIdx = 0;
    else if (nextIdx < 0) nextIdx = this.contentLength - 1;
    if (explicitIndex != null) nextIdx = explicitIndex;

    this.isTransitioning = true;
    this.transitionStartTime = now;
    this.transitionDirection = direction;

    if (direction > 0) {
      this.updateVideoTextures(this.currentProjectIndex, nextIdx);
    } else {
      this.updateVideoTextures(nextIdx, this.currentProjectIndex);
    }

    this.currentProjectIndex = nextIdx;
    if (explicitIndex == null) {
      eventBus.emit(Events.CUSTOM, {
        type: 'videoTransition',
        content: orderedWorksData.content[nextIdx],
      });
    }
  }

  activateWork() {
    this._isWorkActive = true;
    if (this.scroller == null) {
      this.scroller = new VirtualScroll();
      this._onWheelScroll = (e) => {
        const dir = e.deltaY > 0 ? 1 : -1;
        this.currentDirection = dir;
        this.transitionToProject(dir);
      };
      this.scroller.on(this._onWheelScroll);
    }
    this.updateVideoTextures(
      this.currentProjectIndex,
      (this.currentProjectIndex + 1) % this.contentLength
    );
    if (this.text) this.add(this.text);
    this.addEvents();
  }

  desactivateWork() {
    this._isWorkActive = false;
    if (this.scroller != null) {
      if (this._onWheelScroll) {
        this.scroller.off(this._onWheelScroll);
        this._onWheelScroll = null;
      }
      this.scroller.destroy();
      this.scroller = null;
    }
    this.pauseAllVideos();
    if (this.text) this.remove(this.text);
    this.removeEvents();
  }

  pauseAllVideos() {
    if (!this.videoCache) return;
    this.videoCache.forEach((video) => {
      if (!video.paused) {
        video.pause();
        if (IS_MOBILE && video.parentNode) {
          video.parentNode.removeChild(video);
        }
      }
    });
  }

  setCurrentWork({ short }) {
    const idx = orderedWorksData.content.findIndex((item) => item.short === short);
    if (idx === -1) return;
    this.currentDirection = -1;
    this.transitionToProject(-1, idx);
  }

  keyDown(e) {
    if (e.code === 'ArrowLeft' || e.code === 'KeyQ') {
      this.transitionToProject(-1);
    } else if (e.code === 'ArrowRight' || e.code === 'KeyD') {
      this.transitionToProject(1);
    }
  }

  addEvents() {
    if (this.updateEvent == null) {
      this.updateEvent = this.update.bind(this);
      eventBus.on(Events.PRE_UPDATE, this.updateEvent);
    }
    if (this.keyDownEvent == null) {
      this.keyDownEvent = this.keyDown.bind(this);
      eventBus.on(Events.KEY_DOWN, this.keyDownEvent);
    }
    this.text.addEvents();
  }

  removeEvents() {
    if (this.updateEvent != null) {
      eventBus.off(Events.PRE_UPDATE, this.updateEvent);
      this.updateEvent = null;
    }
    if (this.keyDownEvent != null) {
      eventBus.off(Events.KEY_DOWN, this.keyDownEvent);
      this.keyDownEvent = null;
    }
    this.text.removeEvents();
  }

  dispose() {
    eventBus.off(Events.VISIBILITY, this._onVisibility);
    this.removeEvents();
    for (const key of [...this.videoCache.keys()]) {
      this._releaseVideoSlot(key);
    }
    this.posterCache.forEach((tex) => tex.dispose());
    this.posterCache.clear();
    this.fallbackTexture.dispose();
    if (this.scroller) {
      this.scroller.destroy();
      this.scroller = null;
    }
  }
}
