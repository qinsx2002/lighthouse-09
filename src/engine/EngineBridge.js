import { EventEmitter, eventBus, Events } from '../config/events.js';
import { AppState } from '../config/states.js';
import { audioUnlockedPromise } from '../config/env.js';
import { WorldApp } from './WorldApp.js';
import { mediator } from './Mediator.js';
import { audioManager } from '../audio/AudioEngine.js';
import { store } from '../store/index.js';

// 连接 3D 世界引擎、音频系统与 Vue 应用层的桥接服务
class EngineBridge extends EventEmitter {
  constructor() {
    super();
    this.world = new WorldApp();

    eventBus.on(Events.CUSTOM, (payload) => {
      if (payload && payload.type) {
        this.emit(payload.type, payload.content);
      }
    });

    audioUnlockedPromise.then(() => {
      store.commit('setIsFirstClick', true);
    });
  }

  async preload() {
    return this.world.preload();
  }

  async start() {
    await this.world.start();
    const needsTutorial = store.state.tutorialCompleted === false;
    await this.world.setState(AppState.VOID, { needsTutorial });
    if (needsTutorial === false) {
      await this.world.setState(AppState.IDLE);
    }
    store.commit('setIsLoadingDone', true);
    audioManager.play();
  }

  async setCurrentWork(work) {
    return this.world.setCurrentWork(work);
  }

  async setState(nextState, opts) {
    return this.world.setState(nextState, opts);
  }

  async play() {
    await mediator.play();
  }

  async pause() {
    await mediator.pause();
  }

  async resize(width, height) {
    mediator.resize({ w: width, h: height });
  }
}

export const engineBridge = new EngineBridge();
