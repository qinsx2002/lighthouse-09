export const Events = Object.freeze({
  BEFORE_RENDER: 'before_render',
  UPDATE: 'update',
  DAWN_UPDATE: 'dawn_update',
  PRE_UPDATE: 'pre_update',
  POST_UPDATE: 'post_update',
  DUSK_UPDATE: 'dusk_update',
  PAUSE: 'pause',
  PLAY: 'play',
  RESIZE: 'resize',
  PRE_RENDER: 'pre_render',
  MIRROR: 'mirror',
  OCCLUSION: 'occlusion',
  LIGHTING: 'lighting',
  KEY_DOWN: 'keydown',
  KEY_UP: 'keyup',
  MOUSE_DOWN: 'mousedown',
  MOUSE_MOVE: 'mousemove',
  MOUSE_UP: 'mouseup',
  MOUSE_LEAVE: 'mouseleave',
  CLICK: 'click',
  WHEEL: 'wheel',
  PINCH_ZOOM: 'pinch_zoom',
  PINCH_START: 'pinch_start',
  PINCH_END: 'pinch_end',
  TUTORIAL_COMPLETED: 'tutorial_completed',
  NOTIFICATION: 'notification',
  WAVING: 'waving',
  JUMP: 'jump',
  HOVER: 'hover',
  VISIBILITY: 'visibilitychange',
  CUSTOM: 'custom',
  JOYSTICK_MOVE: 'joystick_move',
  BUTTON_PRESSED: 'button_pressed',
  SOUND_TOGGLE: 'sound_toggle',
  PROXIMITY: 'proximity',
  KONAMI_CODE: 'konami_code',
  PRELOAD: 'preload',
  QUEST_COMPLETED: 'quest_completed',
  TEXT: 'text',
  SKIP_TIMER: 'skip_timer',
  NIGHTCLUB_TOGGLE: 'nightclub_toggle',
});

export class EventEmitter {
  constructor() {
    this._events = Object.create(null);
  }

  on(event, listener) {
    if (!this._events[event]) {
      this._events[event] = [];
    }
    this._events[event].push(listener);
    return this;
  }

  on_prior(event, listener) {
    if (!this._events[event]) {
      this._events[event] = [];
    }
    this._events[event].unshift(listener);
    return this;
  }

  prependListener(event, listener) {
    return this.on_prior(event, listener);
  }

  once(event, listener) {
    const wrapped = (...args) => {
      this.off(event, wrapped);
      listener(...args);
    };
    wrapped._original = listener;
    return this.on(event, wrapped);
  }

  off(event, listener) {
    const list = this._events[event];
    if (!list) return this;
    const idx = list.findIndex((fn) => fn === listener || fn._original === listener);
    if (idx !== -1) {
      list.splice(idx, 1);
      if (list.length === 0) {
        delete this._events[event];
      }
    }
    return this;
  }

  removeListener(event, listener) {
    return this.off(event, listener);
  }

  emit(event, ...args) {
    const list = this._events[event];
    if (!list || list.length === 0) return false;
    const snapshot = list.slice();
    for (let i = 0; i < snapshot.length; i++) {
      snapshot[i](...args);
    }
    return true;
  }

  removeAllListeners(event) {
    if (event) {
      delete this._events[event];
    } else {
      this._events = Object.create(null);
    }
    return this;
  }

  getEventCount() {
    const keys = Object.keys(this._events);
    let totalListeners = 0;
    for (let i = 0; i < keys.length; i++) {
      totalListeners += this._events[keys[i]].length;
    }
    return { events: keys.length, listeners: totalListeners };
  }
}

export const eventBus = new EventEmitter();
