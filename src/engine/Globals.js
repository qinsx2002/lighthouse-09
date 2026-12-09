import { Vector2 } from 'three/webgpu';
import { uniform, vec2 } from 'three/tsl';
import { eventBus, Events } from '../config/events.js';
import { PIXEL_RATIO } from '../config/env.js';
import { assetLoader } from './AssetLoader.js';

export const ANIMATION_TIME_OFFSET = 200;

class EngineGlobals {
  constructor() {
    this.mouse = { value: new Vector2(0, 0) };
    this.timer = { value: 0 };
    this.animationTimer = { value: ANIMATION_TIME_OFFSET };
    this.DPI = { value: PIXEL_RATIO };
    this.resY = { value: 0 };
    this.aspect = uniform(1);
    this.resolution = uniform(vec2(0, 0));
    this.noiseTex = null;
    this.faceTexture = null;

    eventBus.on(Events.RESIZE, (width, height) => {
      this.aspect.value = width / height;
      this.DPI.value = PIXEL_RATIO;
      this.resolution.value.x = width * PIXEL_RATIO;
      this.resolution.value.y = height * PIXEL_RATIO;
    });

    eventBus.on(Events.PRE_UPDATE, (dt) => {
      this.animationTimer.value += dt;
      this.timer.value += dt;
    });
  }

  async preload() {
    this.noiseTex = await assetLoader.loadTextureAsync('/textures/noisebake.png');
    this.noiseTex.generateMipmaps = false;
    this.faceTexture = await assetLoader.loadTextureAsync('/textures/faces8.png');
    this.faceTexture.flipY = false;
  }
}

export const globals = new EngineGlobals();
