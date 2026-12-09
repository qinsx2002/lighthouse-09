import {
  DoubleSide,
  LinearFilter,
  Mesh,
  Object3D,
  PlaneGeometry,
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

const LOADING_VIDEO_URL = '/videos/loading.mp4';

function easeInOutQuad(t) {
  return t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t;
}

export class WorksVideoScreen extends Object3D {
  constructor() {
    super();
    this._cacheCurrentIndex = 0;
    this._cacheNextIndex = 1;
    this.currentDirection = 0;
    this.currentData = null;
    this.videoLoadingTexture = null;
    this.scroller = null;
    this.updateEvent = null;
    this.keyDownEvent = null;
  }

  async preload() {
    const blob = await fetch(LOADING_VIDEO_URL).then((r) => r.blob());
    const blobUrl = URL.createObjectURL(blob);
    const video = document.createElement('video');
    video.crossOrigin = 'anonymous';
    video.src = blobUrl;
    video.loop = true;
    video.muted = true;
    video.playsInline = true;

    this.videoLoadingTexture = new VideoTexture(video);
    this.videoLoadingTexture.minFilter = LinearFilter;
    this.videoLoadingTexture.magFilter = LinearFilter;
    this.videoLoadingTexture.colorSpace = SRGBColorSpace;
    video.play().catch(console.warn);

    this.init();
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

    this.initVideo(orderedWorksData.content[0], 0);
    this.activeVideoIndices.add(0);

    this.material.videoMap = this.videoTextureCache.get(0);
    this.material.videoMap2 = this.videoTextureCache.get(1) || this.videoLoadingTexture;
    this.material.noiseTex = globals.noiseTex;
    this.material.transition = 0;
    this.material.isTransitionning = 0;
    this.material.intensity = 1;

    this.videoMesh = new Mesh(new PlaneGeometry(1, 1, 5, 5), this.material);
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
    video.setAttribute('playsinline', '');
    video.playsInline = true;

    const tex = new VideoTexture(video);
    tex.minFilter = LinearFilter;
    tex.magFilter = LinearFilter;
    tex.generateMipmaps = false;
    tex.colorSpace = SRGBColorSpace;

    let ready = false;
    video.addEventListener('canplay', () => {
      if (ready) return;
      if (this.activeVideoIndices.has(index)) {
        if (IS_MOBILE && IS_IOS) {
          document.body.appendChild(video);
          video.style.width = '5px';
          video.style.height = '5px';
        }
        video.play().catch(console.warn);
      }
      tex.loaded = true;
      this.updateVideoTextures(this._cacheCurrentIndex, this._cacheNextIndex);
      ready = true;
    });

    video.load();
    this.videoCache.set(index, video);
    this.videoTextureCache.set(index, tex);
    return { video, videoTexture: tex };
  }

  loadVideoIfNeeded(index) {
    if (!this.videoCache.has(index) && index < this.contentLength && index >= 0) {
      this.initVideo(orderedWorksData.content[index], index);
    }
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
        if (IS_MOBILE && IS_IOS) {
          document.body.appendChild(video);
          video.style.width = '5px';
          video.style.height = '5px';
        }
        video.play().catch(console.warn);
      }
    });
  }

  updateVideoTextures(curIdx, nextIdx) {
    this.loadVideoIfNeeded(curIdx);
    this.loadVideoIfNeeded(nextIdx);
    const texA = this.videoTextureCache.get(curIdx);
    const texB = this.videoTextureCache.get(nextIdx);

    if (texA && texB) {
      this.material.videoMap = texA.loaded ? texA : this.videoLoadingTexture;
      this.material.videoMap2 = texB.loaded ? texB : this.videoLoadingTexture;
      this.activeVideoIndices.clear();
      this.activeVideoIndices.add(curIdx);
      this.activeVideoIndices.add(nextIdx);
      this.pauseInactiveVideos();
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

    const prefetchIdx = (this.currentProjectIndex + 2) % this.contentLength;
    this.loadVideoIfNeeded(prefetchIdx);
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
    if (this.scroller == null) {
      this.scroller = new VirtualScroll();
      this._onWheelScroll = (e) => {
        const dir = e.deltaY > 0 ? 1 : -1;
        this.currentDirection = dir;
        this.transitionToProject(dir);
      };
      this.scroller.on(this._onWheelScroll);
    }
    this.playActiveVideos();
    if (this.text) this.add(this.text);
    this.addEvents();
  }

  desactivateWork() {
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
    this.removeEvents();
    this.videoCache.forEach((video) => {
      video.pause();
      video.src = '';
      if (IS_MOBILE && video.parentNode) video.parentNode.removeChild(video);
    });
    this.videoTextureCache.forEach((tex) => tex.dispose());
    this.videoCache.clear();
    this.videoTextureCache.clear();
    if (this.scroller) {
      this.scroller.destroy();
      this.scroller = null;
    }
  }
}
