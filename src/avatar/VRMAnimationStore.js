import animData from '../data/vrmAnimations.json';
import { EventEmitter } from '../config/events.js';

class VRMAnimationStore extends EventEmitter {
  constructor() {
    super();
    this._jsonCache = {};
    this._anims = null;
    this._animMap = {};
    this.setAnimationJSON(animData.clips);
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
      throw new Error('VRMAnimationStore: animation JSON not set');
    }
    return this._anims;
  }

  loadDefault() {
    return this.loadPacked(animData.emotes);
  }

  loadPacked(emotes) {
    const clips = animData.clips;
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
