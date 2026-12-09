import { Scene } from 'three/webgpu';
import { uniform, rangeFogFactor, color, fog, Fn, vec4 } from 'three/tsl';
import gsap from 'gsap';
import { IS_DEBUG, IS_EDITOR_MODE, IS_MOBILE, getDebugGui } from '../config/env.js';
import { AppState } from '../config/states.js';

class MainScene extends Scene {
  constructor() {
    super();
    this.matrixAutoUpdate = false;
    this.matrixWorldAutoUpdate = true;

    this.near = uniform(0);
    this.far = uniform(180);
    this.rangeFactor = rangeFogFactor(this.near, this.far);
    this.fogColor = color(0x000000);

    if (!IS_EDITOR_MODE) {
      this.fogNode = fog(this.fogColor, this.rangeFactor);
    }

    this.materialFogNode = Fn(([inputColor]) => {
      if (!IS_EDITOR_MODE) {
        return vec4(this.rangeFactor.mix(inputColor.rgb, this.fogColor), inputColor.a);
      }
      return inputColor;
    });

    if (IS_DEBUG) {
      getDebugGui().then((gui) => {
        if (!gui) return;
        const folder = gui.addFolder('Scene');
        folder.add(this.near, 'value', 0, 1000).name('Near');
        folder.add(this.far, 'value', 0, 1000).name('Far');
      });
    }
  }

  setState(_state) {}

  stateDone(state) {
    switch (state) {
      case AppState.VOID:
        break;
      case AppState.IDLE: {
        const nearTarget = 700;
        this.tween0 = gsap.to(this.near, { value: nearTarget, duration: 1 });
        this.tween1 = gsap.to(this.far, { value: nearTarget + 100, duration: 1 });
        break;
      }
      case AppState.WORKS: {
        const nearTarget = 150;
        gsap.to(this.near, { value: nearTarget, duration: 1 });
        gsap.to(this.far, { value: IS_MOBILE ? 210 : 170, duration: 1 });
        break;
      }
      case AppState.ABOUT:
        break;
    }
  }
}

export const mainScene = new MainScene();
