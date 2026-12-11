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

// Copy-on-Write 事件总线：热路径 emit() 零数组分配，仅在派发途中发生变更时复制列表
export class EventEmitter {
  constructor() {
    this._events = Object.create(null);
    this._dispatching = Object.create(null);
  }

  _ensureWritableList(event) {
    let list = this._events[event];
    if (!list) {
      list = [];
      this._events[event] = list;
      return list;
    }
    if (this._dispatching[event] > 0) {
      list = list.slice();
      this._events[event] = list;
    }
    return list;
  }

  on(event, listener) {
    this._ensureWritableList(event).push(listener);
    return this;
  }

  on_prior(event, listener) {
    this._ensureWritableList(event).unshift(listener);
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
    const current = this._events[event];
    if (!current) return this;
    const idx = current.findIndex((fn) => fn === listener || fn._original === listener);
    if (idx === -1) return this;

    const list = this._dispatching[event] > 0 ? current.slice() : current;
    list.splice(idx, 1);
    if (list.length === 0) {
      delete this._events[event];
    } else {
      this._events[event] = list;
    }
    return this;
  }

  removeListener(event, listener) {
    return this.off(event, listener);
  }

  emit(event, ...args) {
    const list = this._events[event];
    if (!list || list.length === 0) return false;

    const depth = (this._dispatching[event] || 0) + 1;
    this._dispatching[event] = depth;
    try {
      for (let i = 0; i < list.length; i++) {
        list[i](...args);
      }
    } finally {
      if (depth === 1) {
        delete this._dispatching[event];
      } else {
        this._dispatching[event] = depth - 1;
      }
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
