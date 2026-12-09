import gsap from 'gsap';
import { Vector3 } from 'three/webgpu';
import { eventBus, Events } from '../config/events.js';
import {
  canvas,
  IS_DESKTOP,
  IS_MOBILE,
  IS_DEBUG,
  CUSTOM_FPS,
  PIXEL_RATIO,
  setViewport,
  setOrientation,
  setHasSkippedTutorial,
  resolveAudioUnlocked,
} from '../config/env.js';

const MAX_RENDER_RESOLUTION = { x: 3500, y: 1800 };

function clampRenderDimensions(width, height) {
  let targetW = width;
  let targetH = height;
  if (targetW * targetH > MAX_RENDER_RESOLUTION.x * MAX_RENDER_RESOLUTION.y) {
    targetW = MAX_RENDER_RESOLUTION.x;
    targetH = MAX_RENDER_RESOLUTION.y;
  }
  const side = Math.sqrt(targetW * targetH);
  const maxPixels = side * side;
  let outW = width;
  let outH = height;
  if (width * height > maxPixels) {
    const ratio = outH / outW;
    outW = side;
    outH = Math.floor(side * ratio);
    const scale = Math.sqrt(maxPixels / (outW * outH));
    outW = Math.floor(outW * scale);
    outH = Math.floor(outH * scale);
  }
  return { width: outW, height: outH };
}

const TOUCH_EVENTS = {
  TOUCH_MOVE: 'touchmove',
  TOUCH_START: 'touchstart',
  TOUCH_END: 'touchend',
  TOUCH_CANCEL: 'touchcancel',
};

const vrUpPos = new Vector3();
const vrDownPos = new Vector3();

class Mediator {
  constructor() {
    if (IS_DESKTOP && typeof document !== 'undefined') {
      document.addEventListener('contextmenu', (e) => e.preventDefault());
    }

    this._isPlaying = false;
    this._pausedByVisibility = false;
    this._visibilityListenerAttached = false;
    this.now = Date.now();
    this.absTimer = 0;
    this.w = 0;
    this.h = 0;
    this.lastW = 0;
    this.lastH = 0;
    this.fullFrameX = 0;
    this.fullFrameY = 0;
    this.timeStampTap = null;
    this.firstClick = false;

    this.mousemoveRef = this.mousemove.bind(this);
    this.mousedownRef = this.mousedown.bind(this);
    this.mouseDownRef2 = this.mousedown2.bind(this);
    this.mouseupRef = this.mouseup.bind(this);
    this.mouseLeaveRef = this.mouseLeave.bind(this);
    this.updateEvent = this.update.bind(this);
    this.mouseWheelRef = this.mouseWheel.bind(this);
    this.visibilityRef = this.visibility.bind(this);
    this.keydownRef = this.keydown.bind(this);
    this.keyupRef = this.keyup.bind(this);
    this.clickRef = this.click.bind(this);

    this.canvasBoundingRect = { left: 0, top: 0, width: 1, height: 1 };
    this.isDragging = false;
    this.touches = {};
    this.multitouch = false;
    this.isPinching = false;
    this.prevPinchDistance = null;

    this.mouseMovedStorage = null;
    this.mouseUpStorage = null;
    this.mouseDownStorage = null;
    this.mouseClickStorage = null;
    this.wheelStorage = null;
    this.mousemovePackets = [];
    this.pinchZoomStorage = null;
    this.pinchStartStorage = null;
    this.pinchEndStorage = null;
    this.lastMouseDown = {
      normalized: { x: 0, y: 0 },
      raw: { x: 0, y: 0 },
    };

    if (IS_DEBUG) {
      globalThis.mediator = this;
    }
  }

  play = () =>
    new Promise((resolve) => {
      this._pausedByVisibility = false;
      this.attachVisibilityListener();
      if (this._isPlaying) {
        resolve();
        return;
      }
      this.addEvents();
      this.now = Date.now();
      if (CUSTOM_FPS > 0) {
        gsap.ticker.fps(CUSTOM_FPS);
      }
      gsap.ticker.add(this.updateEvent);
      this._isPlaying = true;
      eventBus.emit(Events.PLAY, null);
      resolve();
    });

  pause = () =>
    new Promise((resolve) => {
      this._pausedByVisibility = false;
      if (!this._isPlaying) {
        resolve();
        return;
      }
      gsap.ticker.remove(this.updateEvent);
      this.removeEvents();
      this._isPlaying = false;
      eventBus.emit(Events.PAUSE, null);
      resolve();
    });

  update(forceZeroDt = false) {
    const now = Date.now();
    const rawDt = forceZeroDt === true ? 0 : (now - this.now) / 1000;
    const dt = Math.min(Math.max(rawDt, 0), 0.1);

    if (this.mouseDownStorage != null) {
      eventBus.emit(Events.MOUSE_DOWN, this.mouseDownStorage);
      this.mouseDownStorage = null;
    }
    if (this.mouseMovedStorage != null) {
      this.mouseMovedStorage.mousemovePackets = this.mousemovePackets;
      eventBus.emit(Events.MOUSE_MOVE, this.mouseMovedStorage);
      this.mouseMovedStorage = null;
      this.mousemovePackets = [];
    }
    if (this.mouseUpStorage != null) {
      eventBus.emit(Events.MOUSE_UP, this.mouseUpStorage);
      this.mouseUpStorage = null;
    }
    if (this.mouseClickStorage != null) {
      eventBus.emit(Events.CLICK, this.mouseClickStorage);
      this.mouseClickStorage = null;
    }
    if (this.wheelStorage != null) {
      eventBus.emit(Events.WHEEL, this.wheelStorage);
      this.wheelStorage = null;
    }
    if (this.pinchStartStorage != null) {
      eventBus.emit(Events.PINCH_START, this.pinchStartStorage);
      this.pinchStartStorage = null;
    }
    if (this.pinchEndStorage != null) {
      eventBus.emit(Events.PINCH_END, this.pinchEndStorage);
      this.pinchEndStorage = null;
    }
    if (this.pinchZoomStorage != null) {
      eventBus.emit(Events.PINCH_ZOOM, this.pinchZoomStorage);
      this.pinchZoomStorage = null;
    }

    this.now = now;
    this.absTimer += dt;

    eventBus.emit(Events.DAWN_UPDATE, dt, this.absTimer);
    eventBus.emit(Events.PRE_UPDATE, dt, this.absTimer);
    eventBus.emit(Events.BEFORE_RENDER, dt, this.absTimer);
    eventBus.emit(Events.UPDATE, dt, this.absTimer);
    eventBus.emit(Events.POST_UPDATE, dt, this.absTimer);
    eventBus.emit(Events.DUSK_UPDATE, dt, this.absTimer);
  }

  addEvents() {
    if (IS_MOBILE) {
      canvas.addEventListener(TOUCH_EVENTS.TOUCH_MOVE, this.mousemoveRef);
      canvas.addEventListener(TOUCH_EVENTS.TOUCH_START, this.mousedownRef);
      canvas.addEventListener(TOUCH_EVENTS.TOUCH_END, this.mouseupRef);
      canvas.addEventListener(TOUCH_EVENTS.TOUCH_CANCEL, this.mouseupRef);
      window.addEventListener(Events.CLICK, this.mouseDownRef2);
    } else {
      window.addEventListener(Events.MOUSE_LEAVE, this.mouseLeaveRef);
      canvas.addEventListener(Events.MOUSE_MOVE, this.mousemoveRef);
      canvas.addEventListener(Events.MOUSE_DOWN, this.mousedownRef);
      canvas.addEventListener(Events.MOUSE_UP, this.mouseupRef);
      window.addEventListener(Events.KEY_DOWN, this.keydownRef);
      window.addEventListener(Events.KEY_UP, this.keyupRef);
      window.addEventListener(Events.CLICK, this.clickRef);
      canvas.addEventListener(Events.WHEEL, this.mouseWheelRef, false);
    }
    this.attachVisibilityListener();
  }

  attachVisibilityListener() {
    if (!this._visibilityListenerAttached && typeof document !== 'undefined') {
      document.addEventListener(Events.VISIBILITY, this.visibilityRef);
      this._visibilityListenerAttached = true;
    }
  }

  removeEvents() {
    if (IS_MOBILE) {
      canvas.removeEventListener(TOUCH_EVENTS.TOUCH_MOVE, this.mousemoveRef);
      canvas.removeEventListener(TOUCH_EVENTS.TOUCH_START, this.mousedownRef);
      canvas.removeEventListener(TOUCH_EVENTS.TOUCH_END, this.mouseupRef);
      canvas.removeEventListener(TOUCH_EVENTS.TOUCH_CANCEL, this.mouseupRef);
      window.removeEventListener(Events.CLICK, this.mouseDownRef2);
    } else {
      window.removeEventListener(Events.MOUSE_LEAVE, this.mouseLeaveRef);
      canvas.removeEventListener(Events.MOUSE_MOVE, this.mousemoveRef);
      canvas.removeEventListener(Events.MOUSE_DOWN, this.mousedownRef);
      canvas.removeEventListener(Events.MOUSE_UP, this.mouseupRef);
      window.removeEventListener(Events.KEY_DOWN, this.keydownRef);
      window.removeEventListener(Events.KEY_UP, this.keyupRef);
      window.removeEventListener(Events.CLICK, this.clickRef);
      canvas.removeEventListener(Events.WHEEL, this.mouseWheelRef);
    }
  }

  visibility() {
    const visible = typeof document === 'undefined' ? true : document.visibilityState !== 'hidden';
    if (!visible && this._isPlaying) {
      gsap.ticker.remove(this.updateEvent);
      this._isPlaying = false;
      this._pausedByVisibility = true;
    } else if (visible && this._pausedByVisibility) {
      this._pausedByVisibility = false;
      this.now = Date.now();
      gsap.ticker.add(this.updateEvent);
      this._isPlaying = true;
    }
    eventBus.emit(Events.VISIBILITY, visible);
  }

  toggleFirstClick() {
    if (!this.firstClick) {
      resolveAudioUnlocked();
      this.firstClick = true;
    }
  }

  mousedown(e) {
    this.toggleFirstClick();
    this.isDragging = true;
    if (e.changedTouches) {
      for (let i = 0; i < e.changedTouches.length; i++) {
        const touch = e.changedTouches[i];
        this.touches[touch.identifier] = {
          startX: touch.clientX,
          startY: touch.clientY,
          clientX: touch.clientX,
          clientY: touch.clientY,
          dx: 0,
          dy: 0,
        };
      }
    }
    this.timeStampTap = Date.now();
    this.mouseDownStorage = this.getMouseData(e);
    this.lastMouseDown = this.getMouseData(e);
  }

  mousedown2() {
    this.toggleFirstClick();
  }

  mouseLeave(e) {
    if (this.isDragging) {
      this.mouseup(e);
    }
    eventBus.emit(Events.MOUSE_LEAVE, e);
  }

  mouseup(e) {
    this.isDragging = false;
    if (e.changedTouches) {
      for (let i = 0; i < e.changedTouches.length; i++) {
        delete this.touches[e.changedTouches[i].identifier];
      }
      if (e.targetTouches.length !== 2) {
        this.prevPinchDistance = null;
        this.pinchZoomStorage = null;
        if (this.isPinching) {
          this.pinchEndStorage = {};
          this.isPinching = false;
        }
        this.pinchStartStorage = null;
      }
      if (e.targetTouches.length < 2) {
        this.multitouch = false;
      }
    }
    if (this.multitouch) return;

    this.mouseUpStorage = this.getMouseData(e);
    let dist = Infinity;
    if (e.isVR) {
      vrUpPos.setFromMatrixPosition(this.mouseUpStorage.controller.matrixWorld);
      vrDownPos.setFromMatrixPosition(this.lastMouseDown.controller.matrixWorld);
      if (vrUpPos.distanceToSquared(vrDownPos) < 0.1) {
        this.mouseClickStorage = this.mouseUpStorage;
      }
    } else {
      const dx = this.mouseUpStorage.raw.x - this.lastMouseDown.raw.x;
      const dy = this.mouseUpStorage.raw.y - this.lastMouseDown.raw.y;
      dist = Math.sqrt(dx * dx + dy * dy);
    }

    const elapsed = Date.now() - this.timeStampTap;
    if (dist < 10 && elapsed < 1000) {
      this.mouseClickStorage = this.getMouseData(e);
    }
  }

  click(e) {
    this.toggleFirstClick();
    this.mouseClickStorage = this.getMouseData(e);
  }

  mousemove(e) {
    setHasSkippedTutorial(true);
    if (e.changedTouches) {
      for (let i = 0; i < e.changedTouches.length; i++) {
        const touch = e.changedTouches[i];
        const tracked = this.touches[touch.identifier];
        if (tracked) {
          tracked.dx = touch.clientX - tracked.clientX;
          tracked.dy = touch.clientY - tracked.clientY;
          tracked.clientX = touch.clientX;
          tracked.clientY = touch.clientY;
        }
      }
      if (e.targetTouches.length === 2) {
        this.handlePinchZoom(e);
      }
      if (this.multitouch) return;
    }

    const data = this.getMouseData(e);
    if (!e.isVR) {
      data.origin = {
        normalized: this.lastMouseDown.normalized,
        raw: this.lastMouseDown.raw,
      };
    }
    this.mousemovePackets.push(data);
    this.mouseMovedStorage = data;
  }

  handlePinchZoom(e) {
    const t0 = e.targetTouches[0];
    const t1 = e.targetTouches[1];
    if (this.touches[t0.identifier] != null && this.touches[t1.identifier] != null) {
      const pinchDistance = Math.hypot(
        Math.abs(t0.clientX - t1.clientX),
        Math.abs(t0.clientY - t1.clientY)
      );
      if (this.prevPinchDistance) {
        if (this.pinchZoomStorage == null) {
          this.pinchZoomStorage = { pinchDelta: 0, pinchDistance };
        }
        const delta = pinchDistance - this.prevPinchDistance;
        this.pinchZoomStorage.pinchDelta += delta;
        this.pinchZoomStorage.direction = Math.sign(delta);
        this.isPinching = true;
      }
      this.prevPinchDistance = pinchDistance;
    }
  }

  canHandleKeyEvent(e) {
    return (
      e.target === canvas ||
      e.target === canvas?.parentElement ||
      e.target === document.body ||
      e.target !== document.activeElement
    );
  }

  keydown(e) {
    setHasSkippedTutorial(true);
    if (this.canHandleKeyEvent(e)) {
      eventBus.emit(Events.KEY_DOWN, e);
    }
  }

  keyup(e) {
    if (this.canHandleKeyEvent(e)) {
      eventBus.emit(Events.KEY_UP, e);
    }
  }

  getMouseData(rawEvent) {
    if (rawEvent.isVR) {
      return {
        isVR: true,
        isDragging: this.isDragging,
        controller: rawEvent.controller,
        index: rawEvent.index,
      };
    }

    let dx = 0;
    let dy = 0;
    let multitouch = false;
    let evt = rawEvent;

    if (rawEvent.changedTouches && rawEvent.changedTouches[0]) {
      if (rawEvent.changedTouches.length > 1) multitouch = true;
      evt = rawEvent.changedTouches[0];
      const tracked = this.touches[evt.identifier];
      if (tracked != null) {
        dx = tracked.dx;
        dy = tracked.dy;
      }
    } else {
      dx = rawEvent.movementX ?? 0;
      dy = rawEvent.movementY ?? 0;
    }

    const rect = this.canvasBoundingRect;
    return {
      rawEvent: evt,
      multitouch,
      isDragging: this.isDragging,
      time: Date.now(),
      normalized: {
        x: ((evt.clientX - rect.left) / (rect.width || 1)) * 2 - 1,
        y: ((evt.clientY - rect.top) / (rect.height || 1)) * 2 - 1,
      },
      raw: {
        x: evt.clientX,
        y: evt.clientY,
        dx,
        dy,
        screenX: evt.screenX,
        screenY: evt.screenY,
        ctrlKey: evt.ctrlKey,
        shiftKey: evt.shiftKey,
        metaKey: evt.metaKey,
        button: evt.button ?? 0,
      },
    };
  }

  mouseWheel(e) {
    this.wheelStorage = e;
  }

  resize(opts) {
    let size = opts;
    if (size == null || (!size.w && !size.h)) {
      size = { w: this.lastW, h: this.lastH, ...size };
    }
    this.w = size.w;
    this.h = size.h;
    this.fullFrameX = size.w;
    this.fullFrameY = size.h;

    if (!size.force) {
      this.lastW = size.w;
      this.lastH = size.h;
      const { width, height } = clampRenderDimensions(
        this.fullFrameX * PIXEL_RATIO,
        this.fullFrameY * PIXEL_RATIO
      );
      this.w = Math.round(width / PIXEL_RATIO);
      this.h = Math.round(height / PIXEL_RATIO);
    }

    setTimeout(() => this.updateCanvasBounds());
    setViewport(this.w, this.h);
    setOrientation(
      window.matchMedia('(orientation: landscape)').matches ? 'landscape' : 'portrait'
    );
    eventBus.emit(Events.RESIZE, this.w, this.h);

    if (canvas != null) {
      canvas.style.width = `${this.fullFrameX}px`;
      canvas.style.height = `${this.fullFrameY}px`;
    }

    if (!this._isPlaying) {
      this.update(true);
    }
  }

  updateCanvasBounds() {
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    this.canvasBoundingRect.left = rect.left;
    this.canvasBoundingRect.top = rect.top;
    this.canvasBoundingRect.width = rect.width;
    this.canvasBoundingRect.height = rect.height;
  }
}

export const mediator = new Mediator();
