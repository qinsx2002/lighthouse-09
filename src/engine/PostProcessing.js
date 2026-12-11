import { Color, PostProcessing } from 'three/webgpu';
import {
  Fn,
  If,
  abs,
  dot,
  float,
  floor,
  fract,
  max,
  min,
  mix,
  mod,
  mrt,
  mul,
  oneMinus,
  output,
  emissive,
  overloadingFn,
  pass,
  property,
  select,
  sign,
  sin,
  smoothstep,
  sub,
  uniform,
  uniformTexture,
  uv,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import gsap from 'gsap';
import { PIXEL_RATIO, IS_MOBILE, IS_DEBUG, runtimeFlags, getDebugGui } from '../config/env.js';
import { AppState, appState } from '../config/states.js';
import { renderer } from './Renderer.js';
import { globals } from './Globals.js';

const mod289Vec3 = Fn(([x]) => x.sub(floor(x.mul(float(1).div(289))).mul(289)), {
  x: 'vec3',
  return: 'vec3',
});

const mod289Vec2 = Fn(([x]) => x.sub(floor(x.mul(float(1).div(289))).mul(289)), {
  x: 'vec2',
  return: 'vec2',
});

const mod289 = overloadingFn([mod289Vec3, mod289Vec2]);

const permute = Fn(([x]) => mod289(x.mul(34).add(1).mul(x)), {
  x: 'vec3',
  return: 'vec3',
});

const simplexNoise2D = Fn(
  ([v]) => {
    const C = vec4(
      0.211324865405187,
      0.366025403784439,
      float(-0.577350269189626),
      0.024390243902439
    );
    const i = floor(v.add(dot(v, C.yy))).toVar();
    const x0 = v.sub(i).add(dot(i, C.xx));
    const i1 = property('vec2');
    i1.assign(select(x0.x.greaterThan(x0.y), vec2(1, 0), vec2(0, 1)));
    const x12 = x0.xyxy.add(C.xxzz);
    x12.xy.subAssign(i1);
    i.assign(mod289(i));
    const p = permute(permute(i.y.add(vec3(0, i1.y, 1))).add(i.x).add(vec3(0, i1.x, 1)));
    const m = max(sub(0.5, vec3(dot(x0, x0), dot(x12.xy, x12.xy), dot(x12.zw, x12.zw))), 0).toVar();
    m.assign(m.mul(m));
    m.assign(m.mul(m));
    const x = mul(2, fract(p.mul(C.www))).sub(1);
    const h = abs(x).sub(0.5);
    const ox = floor(x.add(0.5));
    const a0 = x.sub(ox);
    m.mulAssign(sub(1.79284291400159, mul(0.85373472095314, a0.mul(a0).add(h.mul(h)))));
    const g = property('vec3');
    g.x.assign(a0.x.mul(x0.x).add(h.x.mul(x0.y)));
    g.yz.assign(a0.yz.mul(x12.xz).add(h.yz.mul(x12.yw)));
    return mul(130, dot(m, g));
  },
  { v: 'vec2', return: 'float' }
);

const LUMA_WEIGHTS = vec3(0.2125, 0.7154, 0.0721);
const SHADOW_LIFT = float(0.13);
const BLOOM_GAIN = float(0.65);
const SCANLINE_STRENGTH = float(0.005);
const SCANLINE_SPEED = float(2);
const SCANLINE_FREQ_BASE = float(3200 / PIXEL_RATIO);

const vignetteEnabled = uniform(1);
const vignetteWidth = uniform(0.33);
const glitchTime = uniform(0);

const hash21 = Fn(
  ([o]) => {
    const p = o.mul(256);
    const q = fract(vec3(p.xyx).mul(0.1031)).toVar();
    q.addAssign(dot(q, q.yzx.add(33.33)));
    return fract(q.x.add(q.y).mul(q.z));
  },
  { o: 'vec2', return: 'float' }
);

const whenEq = Fn(([x, y]) => sub(1, abs(sign(x.sub(y)))), {
  x: 'float',
  y: 'float',
  return: 'float',
});

const luma = Fn(([rgb]) => dot(vec3(rgb).toVar(), LUMA_WEIGHTS));

const vhsSample = Fn(([texNode, intensity, shiftedX]) => {
  const sampleCol = texNode.sample(vec2(shiftedX, uv().y));
  sampleCol.rgb.assign(
    mix(sampleCol.rgb, vec3(hash21(vec2(uv().y.mul(glitchTime)))), intensity.mul(0.3)).rgb
  );
  sampleCol.rgb.mulAssign(
    mix(sub(1, mul(0.15, intensity)), 1, whenEq(floor(mod(uv().y.mul(0.5), 1)), 0))
  );
  sampleCol.g.assign(
    mix(sampleCol.g, texNode.sample(vec2(shiftedX.add(intensity.mul(0.05)), uv().y)).g, 1)
  );
  sampleCol.b.assign(
    mix(sampleCol.b, texNode.sample(vec2(shiftedX.sub(intensity.mul(0.05)), uv().y)).b, 1)
  );
  return mix(sampleCol, texNode.sample(uv().add(vec2(intensity.negate().mul(0.1), 0))), 0.2);
});

const compositePostNode = Fn(([sceneTex, bloomTex, _noiseTex]) => {
  const glitchIntensity = float(0).toVar();

  If(glitchTime.lessThan(3), () => {
    glitchIntensity.assign(max(0, simplexNoise2D(vec2(glitchTime, uv().y.mul(0.3))).sub(0.3)).mul(1.42857));
    glitchIntensity.assign(
      glitchIntensity.add(simplexNoise2D(vec2(glitchTime.mul(10), uv().y.mul(2.4))).sub(0.5).mul(0.15))
    );
    glitchIntensity.mulAssign(max(oneMinus(glitchTime.mul(0.5)), 0));
  });

  const baseColor = vec4(1).toVar();
  If(glitchIntensity.equal(0), () => {
    baseColor.assign(sceneTex.sample(uv()));
  }).Else(() => {
    const shiftedX = uv().x.sub(glitchIntensity.mul(glitchIntensity).mul(0.25));
    baseColor.assign(vhsSample(sceneTex, glitchIntensity, shiftedX));
  });

  const bloomSample = bloomTex.sample(uv()).mul(BLOOM_GAIN).mul(5);
  const blended = oneMinus(oneMinus(min(vec3(1), baseColor)).mul(oneMinus(bloomSample)));

  const vignette = max(
    oneMinus(vignetteEnabled),
    smoothstep(0, vignetteWidth, uv().x).mul(smoothstep(0, vignetteWidth, oneMinus(uv().x)))
  );
  blended.rgb.mulAssign(vignette);

  const lum = luma(blended.rgb);
  blended.rgb.addAssign(oneMinus(lum).mul(0.08).mul(SHADOW_LIFT));

  const outColor = vec4(blended.rgb, 1);
  const scanFreq = SCANLINE_FREQ_BASE.mul(globals.resolution.y.div(1080));
  outColor.rgb.addAssign(sin(uv().y.mul(scanFreq).sub(glitchTime.mul(SCANLINE_SPEED).mul(6.28))).mul(SCANLINE_STRENGTH));

  return outColor;
});

class PostProcessingPipeline {
  constructor() {
    this.oldClearColor = new Color();
    this.postProcessing = null;
    this.bloomPass = null;
    this._initialized = false;
    this.built = false;
    this.tween = null;
  }

  init(scene, camera) {
    if (this._initialized) return;

    this.postProcessing = new PostProcessing(renderer);
    const scenePass = pass(scene, camera);
    scenePass.setMRT(
      mrt({
        output,
        emissive,
      })
    );

    const colorTex = scenePass.getTextureNode();
    const emissiveTex = scenePass.getTextureNode('emissive');
    const bloomPass = bloom(emissiveTex, 2.5, 0.5);
    bloomPass.strength.value = runtimeFlags.lowPowerMode ? 0.25 : 0.34;
    bloomPass.radius.value = 0.27 * PIXEL_RATIO * (IS_MOBILE ? 0.85 : 1);
    this.bloomPass = bloomPass;

    this.postProcessing.outputNode = compositePostNode(
      colorTex,
      bloomPass.getTextureNode(),
      uniformTexture(globals.noiseTex)
    );

    this.built = true;

    if (IS_DEBUG) {
      getDebugGui().then((gui) => {
        if (!gui) return;
        const bloomFolder = gui.addFolder('bloom');
        bloomFolder.add(bloomPass.strength, 'value', 0, 5).name('strength').step(0.01);
        bloomFolder.add(bloomPass.radius, 'value', 0, 1).name('radius').step(0.01);
        gui.addFolder('tone mapping').add(renderer, 'toneMappingExposure', 0.1, 2).name('exposure');
      });
    }

    this._initialized = true;
  }

  setPixelRatioScale(scale) {
    if (this.bloomPass) {
      this.bloomPass.radius.value = 0.27 * PIXEL_RATIO * Math.max(0.5, scale);
    }
  }

  setState(state) {
    if (this.tween) {
      this.tween.kill();
      this.tween = null;
    }
    glitchTime.value = 5;
    if (state === AppState.ABOUT) {
      this.datTimeTransition(2, 1, 0.5);
    }
  }

  transition() {}

  datTimeTransition(duration, delay = 0, target = 0) {
    if (this.tween) {
      this.tween.kill();
      this.tween = null;
    }
    this.tween = gsap.to(glitchTime, {
      delay,
      value: target,
      duration,
      ease: 'power4.inOut',
    });
  }

  render(scene, camera) {
    if (!this._initialized) {
      this.init(scene, camera);
    }

    if (appState.current === AppState.IDLE) {
      if (runtimeFlags.controlsLocked) {
        glitchTime.value = Math.random() > 0.95 ? Math.random() : 5;
      }
    } else if (appState.current !== AppState.ABOUT && !this.tween?.isActive()) {
      glitchTime.value = 5;
    }

    vignetteEnabled.value =
      (appState.current === AppState.WORKS || appState.current === AppState.INFO) && IS_MOBILE
        ? 0
        : 1;

    const prevAutoClear = renderer.autoClear;
    renderer.clear(true, true, true);
    renderer.autoClear = true;
    this.postProcessing.render();
    renderer.autoClear = prevAutoClear;
  }
}

export const postProcessing = new PostProcessingPipeline();
