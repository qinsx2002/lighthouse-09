import { eventBus, Events } from '../config/events.js';
import { AppState, setAppState } from '../config/states.js';
import {
  IS_EDITOR_MODE,
  IS_GAMEBOY_MODE,
  IS_MOBILE,
  PIXEL_RATIO,
  canvas,
  queryParams,
  runtimeFlags,
  setEngineStat,
  setLowPowerMode,
  setRenderPaused,
  setUserActive,
  updateFpsStat,
  updateRenderMsStat,
} from '../config/env.js';
import { AdaptiveQualityController } from './AdaptiveQuality.js';
import { globals } from './Globals.js';
import { mainScene } from './MainScene.js';
import { renderer } from './Renderer.js';
import { cameraManager } from './CameraManager.js';
import { collisionManager } from './CollisionManager.js';
import { postProcessing } from './PostProcessing.js';
import { mediator } from './Mediator.js';
import { audioManager } from '../audio/AudioEngine.js';
import { multiplayer } from '../multiplayer/MultiplayerManager.js';
import { player } from '../player/Player.js';
import { interactionManager } from '../world/InteractionManager.js';
import { RootWorld } from '../world/RootWorld.js';
import { tutorialController } from '../world/TutorialController.js';
import { detectLowPowerMode, initKonamiCode } from '../extras/DeviceCapabilities.js';

const DRAG_CLASS = 'drag';

export class WorldApp {
  constructor() {
    this.perfFrame = 0;
    this.perf = 0;
    this.adaptiveQuality = new AdaptiveQualityController({
      enabled: queryParams.drs !== false,
      isMobile: IS_MOBILE,
      lowPowerMode: runtimeFlags.lowPowerMode,
      forcedQuality: typeof queryParams.quality === 'string' ? queryParams.quality : undefined,
    });
    this.adaptiveQuality.onChange((tier) => {
      this._applyQualityTier(tier);
    });
  }

  _applyQualityTier(tier) {
    if (renderer) {
      renderer.setPixelRatio(Math.max(0.5, PIXEL_RATIO * tier.dprScale));
    }
    postProcessing.setPixelRatioScale(tier.dprScale);
    this.root?.world?.reflector?.setResolutionScale?.(tier.reflectionScale);
  }

  async preload() {
    let progress = 0;
    const tasks = [];
    this.root = new RootWorld();

    if (IS_MOBILE === true) {
      const isLowPower = await detectLowPowerMode();
      setLowPowerMode(isLowPower);
      this.adaptiveQuality.setLowPowerMode(isLowPower);
    } else {
      initKonamiCode(() => {
        if (runtimeFlags.secretUnlocked !== true) {
          eventBus.emit(Events.KONAMI_CODE);
        }
      });
    }

    // 先并发完成全局贴图与渲染器后端初始化，彻底消除场景模块调用 renderer.initTexture() 的竞态
    await Promise.all([
      globals.preload().then(() => {
        progress += 10;
        eventBus.emit(Events.PRELOAD, progress);
      }),
      renderer.init().then(() => {
        setEngineStat(renderer?.backend?.isWebGPUBackend === true ? 'WebGPU' : 'WebGL');
        progress += 15;
        eventBus.emit(Events.PRELOAD, progress);
      }),
    ]);

    tasks.push(
      audioManager.preload().then(() => {
        progress += 20;
        eventBus.emit(Events.PRELOAD, progress);
      })
    );

    tasks.push(
      player.preload().then(() => {
        progress += 20;
        eventBus.emit(Events.PRELOAD, progress);
      })
    );

    tasks.push(
      interactionManager.preload().then(() => {
        progress += 20;
        eventBus.emit(Events.PRELOAD, progress);
      })
    );

    tasks.push(
      this.root.preload().then(() => {
        progress += 15;
        eventBus.emit(Events.PRELOAD, progress);
      })
    );

    tasks.push(collisionManager.preloadBaked());

    return Promise.all(tasks);
  }

  async start() {
    mainScene.add(this.root);
    this.addEvents();

    if (IS_EDITOR_MODE) {
      const { default: SceneEditor } = await import('../extras/SceneEditor.js');
      this.editor = new SceneEditor();
    }

    if (IS_GAMEBOY_MODE) {
      this.lastPressEv = {};
      this.lastReleaseEv = {};
      const { default: GameBoyController } = await import('../extras/GameBoyController.js');
      this.gbReader = new GameBoyController({ port: 9999 });

      eventBus.on(Events.PRE_UPDATE, (dt) => {
        const step = 2 * dt;
        const p = this.lastPressEv;
        if (p.GB_B && (p.GB_LEFT || p.GB_RIGHT || p.GB_UP || p.GB_DOWN)) {
          setUserActive(true);
          if (p.GB_LEFT) cameraManager.current.rotateLeft(-step);
          else if (p.GB_RIGHT) cameraManager.current.rotateLeft(step);
          else if (p.GB_UP) cameraManager.current.rotateUp(step);
          else if (p.GB_DOWN) cameraManager.current.rotateUp(-step);
        }
      });

      this.gbReader.setOnButtonPress((state) => {
        this.lastPressEv = state;
        if (state.GB_B && (state.GB_LEFT || state.GB_RIGHT || state.GB_UP || state.GB_DOWN)) {
          return;
        }
        if (state.GB_LEFT) mediator.keydown({ code: 'ArrowLeft', target: canvas });
        if (state.GB_RIGHT) mediator.keydown({ code: 'ArrowRight', target: canvas });
        if (state.GB_UP) mediator.keydown({ code: 'ArrowUp', target: canvas });
        if (state.GB_DOWN) mediator.keydown({ code: 'ArrowDown', target: canvas });
        if (state.GB_A) mediator.keydown({ code: 'Space', target: canvas });
        if (state.GB_B) mediator.keydown({ code: 'KeyF', target: canvas });
      });

      this.gbReader.setOnButtonRelease((state) => {
        const map = [
          ['GB_LEFT', 'ArrowLeft'],
          ['GB_RIGHT', 'ArrowRight'],
          ['GB_UP', 'ArrowUp'],
          ['GB_DOWN', 'ArrowDown'],
          ['GB_A', 'Space'],
          ['GB_B', 'KeyF'],
        ];
        for (const [btn, code] of map) {
          if (state[btn] === false) {
            this.lastPressEv[btn] = false;
            mediator.keyup({ code, target: canvas });
          }
        }
        if (state.GB_START === false) this.lastPressEv.GB_START = false;
      });

      this.gbReader.connect();
    }
  }

  async setState(nextState, opts = {}) {
    const tasks = [];
    postProcessing.setState(nextState, opts);
    if (canvas) canvas.classList.remove(DRAG_CLASS);

    switch (nextState) {
      case AppState.VOID:
        if (canvas) canvas.classList.add(DRAG_CLASS);
        tasks.push(this.root.setState(nextState, opts));
        tasks.push(cameraManager.setState(nextState, opts));
        tasks.push(mainScene.setState(nextState, opts));
        if (opts.needsTutorial === true) {
          tutorialController.activate();
        }
        break;
      case AppState.IDLE:
        if (canvas) canvas.classList.add(DRAG_CLASS);
        if (tutorialController.enabled === true) {
          tutorialController.hide();
        }
        tasks.push(cameraManager.setState(nextState, opts));
        tasks.push(this.root.setState(nextState, opts));
        tasks.push(mainScene.setState(nextState, opts));
        if (IS_EDITOR_MODE !== true) {
          multiplayer.init();
        }
        break;
      case AppState.WORKS:
        tasks.push(this.root.setState(nextState, opts));
        tasks.push(cameraManager.setState(nextState, opts));
        tasks.push(mainScene.setState(nextState, opts));
        break;
      case AppState.INFO:
        tasks.push(this.root.setState(nextState, opts));
        break;
      case AppState.ABOUT:
        tasks.push(cameraManager.setState(nextState, opts));
        tasks.push(this.root.setState(nextState, opts));
        tasks.push(mainScene.setState(nextState, opts));
        break;
    }

    const results = await Promise.all(tasks);
    if (IS_EDITOR_MODE !== true) {
      await player.setState(nextState, opts);
    }
    await this.stateDone(nextState, opts);
    return results.flat();
  }

  async stateDone(nextState, opts) {
    if (nextState === AppState.VOID) {
      setRenderPaused(false);
      if (IS_EDITOR_MODE !== true) {
        collisionManager.compile();
      } else {
        mainScene.add(collisionManager.raycastScene);
      }
    }
    mainScene.stateDone(nextState, opts);
    await player.stateDone(nextState, opts);
    setAppState(nextState);
    return [];
  }

  setCurrentWork(work) {
    return this.root.setCurrentWork(work);
  }

  update(dt) {
    const now = performance.now();
    const fps = 1000 / Math.max(1, now - this.perf);
    updateFpsStat(fps);
    this.perf = now;

    if (runtimeFlags.renderPaused === false) {
      this.adaptiveQuality.update(dt, fps);
      eventBus.emit(Events.PRE_RENDER, mainScene, cameraManager.current);
      postProcessing.render(mainScene, cameraManager.current, dt);
      renderer.info.render.manualFrame = (renderer.info.render.manualFrame || 0) + 1;
    }
  }

  postupdate() {
    updateRenderMsStat(performance.now() - this.perf);
  }

  addEvents() {
    this.postUpdateEvent = this.postupdate.bind(this);
    eventBus.on(Events.POST_UPDATE, this.postUpdateEvent);

    this.updateEvent = this.update.bind(this);
    eventBus.on(Events.UPDATE, this.updateEvent);

    this.resizeEvent = this.resize.bind(this);
    eventBus.on(Events.RESIZE, this.resizeEvent);
  }

  resize(width, height) {
    renderer.setSize(width, height);
  }
}
