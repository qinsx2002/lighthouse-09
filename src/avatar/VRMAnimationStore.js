import { EventEmitter } from '../config/events.js';

class VRMAnimationStore extends EventEmitter {
  constructor() {
    super();
    this._jsonCache = {};
    this._rawAnimData = null;
    this._loadPromise = null;
    this._anims = null;
    this._animMap = {};
  }

  async ensureLoaded() {
    if (this._anims != null) {
      return this._anims;
    }
    if (this._loadPromise == null) {
      this._loadPromise = import('../data/vrmAnimations.json').then((mod) => {
        this._rawAnimData = mod.default || mod;
        const packed = this.loadPacked(this._rawAnimData.emotes);
        this.setAnimationJSON(packed.anims);
        return this._anims;
      });
    }
    return this._loadPromise;
  }

  setAnimationJSON(map) {
    this._animMap = map;
    this._anims = Object.values(map);
    this.emit('setAnimationJSON', this._anims);
  }

  get hasAnimations() {
    return this._anims != null;
  }

  get animations() {
    if (this._anims == null) {
      throw new Error('VRMAnimationStore: animation JSON not loaded yet. Call ensureLoaded() first.');
    }
    return this._anims;
  }

  loadDefault() {
    if (!this._rawAnimData) {
      throw new Error('VRMAnimationStore: call ensureLoaded() before loadDefault().');
    }
    return this.loadPacked(this._rawAnimData.emotes);
  }

  loadPacked(emotes) {
    const clips = this._rawAnimData.clips;
    const anims = {};
    Object.keys(clips).forEach((key) => {
      if (emotes[key]) {
        const action = this.getAction(clips[key], emotes[key]);
        anims[action.name] = action;
      } else if (clips[key].clip && clips[key].emote) {
        anims[key] = clips[key];
      }
    });
    return { json: clips, anims };
  }

  getAction(clip, emote) {
    clip.name = emote.name;
    const upper = emote.name.toUpperCase();
    return {
      name: upper,
      clip,
      emote: {
        name: upper,
        loop: emote.loop,
        sync: emote.sync,
        timeScale: emote.timeScale,
      },
    };
  }

  getByName(name) {
    return this._animMap[name?.toUpperCase?.()];
  }
}

export const vrmAnimationStore = new VRMAnimationStore();
