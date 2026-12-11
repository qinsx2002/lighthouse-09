import { BackSide, DoubleSide, Vector4 } from 'three/webgpu';
import {
  Fn,
  If,
  abs,
  attribute,
  cameraProjectionMatrix,
  cameraViewMatrix,
  clamp,
  cos,
  dot,
  float,
  floor,
  fract,
  int,
  mat3,
  max,
  min,
  mix,
  mod,
  modelNormalMatrix,
  modelViewMatrix,
  modelWorldMatrix,
  negate,
  normalLocal,
  normalize,
  positionWorld,
  property,
  reference,
  sin,
  smoothstep,
  step,
  texture,
  uniform,
  uniformArray,
  varying,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import { globals } from '../engine/Globals.js';
import { InstancedNodeMaterial } from '../graphics/InstancedNodeMaterial.js';

const DEFAULT_SKIN_BAKE_FPS = 30;
const WEIGHT_EPSILON = 0.001;

function unpackVec4Array(metaObj) {
  const data = metaObj.image.source.data.data;
  const out = [];
  for (let i = 0; i < data.length / 4; i++) {
    out.push(new Vector4(data[i * 4], data[i * 4 + 1], data[i * 4 + 2], data[i * 4 + 3]));
  }
  return out;
}

// 计算连续帧号：返回 vec3(f0, f1, frac) 支持 30fps 烘焙下的着色器帧间平滑插值
const computeAnimFramePair = (animTime, clipMeta, clipExtra, elapsed, texHeight, invFps) => {
  const frameCount = max(floor(clipMeta.a.mul(texHeight).add(0.5)), 1).toVar();
  const f0 = float(0).toVar();
  const f1 = float(0).toVar();
  const frac = float(0).toVar();

  If(clipExtra.x.greaterThan(0.5), () => {
    const continuous = mod(animTime.mul(clipExtra.y).div(invFps), frameCount).toVar();
    f0.assign(floor(continuous));
    f1.assign(mod(f0.add(1), frameCount));
    frac.assign(fract(continuous));
  }).Else(() => {
    const lastFrame = max(frameCount.sub(1), 0).toVar();
    const continuous = clamp(elapsed.mul(clipExtra.y).div(invFps), 0, lastFrame).toVar();
    f0.assign(floor(continuous));
    f1.assign(min(f0.add(1), lastFrame));
    frac.assign(fract(continuous));
  });

  return vec3(f0, f1, frac);
};

// 3x4 仿射矩阵骨骼采样（每根骨骼 3 texel）并执行帧间插值与权重累加
const accumulateBone3x4 = (
  boneIdx,
  weight,
  framePair,
  clipMeta,
  pxW,
  pxH,
  boneTex,
  accR0,
  accR1,
  accR2
) => {
  const baseCol = boneIdx.mul(3);
  const u0 = pxW.mul(baseCol.add(0.5)).add(clipMeta.x);
  const u1 = pxW.mul(baseCol.add(1.5)).add(clipMeta.x);
  const u2 = pxW.mul(baseCol.add(2.5)).add(clipMeta.x);

  const v0 = pxH.mul(framePair.x.add(0.5)).add(clipMeta.y);
  const v1 = pxH.mul(framePair.y.add(0.5)).add(clipMeta.y);
  const frac = framePair.z;

  const r0 = mix(boneTex.sample(vec2(u0, v0)), boneTex.sample(vec2(u0, v1)), frac);
  const r1 = mix(boneTex.sample(vec2(u1, v0)), boneTex.sample(vec2(u1, v1)), frac);
  const r2 = mix(boneTex.sample(vec2(u2, v0)), boneTex.sample(vec2(u2, v1)), frac);

  accR0.addAssign(r0.mul(weight));
  accR1.addAssign(r1.mul(weight));
  accR2.addAssign(r2.mul(weight));
};

// 零权重骨骼分支跳过：多数顶点仅受 1~2 根骨骼驱动，显著削减顶点纹理带宽
const computeSkinAffineRows = (framePair, clipMeta, skinIdx, skinW, pxW, pxH, boneTex) => {
  const accR0 = vec4(0).toVar();
  const accR1 = vec4(0).toVar();
  const accR2 = vec4(0).toVar();

  If(skinW.x.greaterThan(WEIGHT_EPSILON), () => {
    accumulateBone3x4(
      float(skinIdx.x),
      skinW.x,
      framePair,
      clipMeta,
      pxW,
      pxH,
      boneTex,
      accR0,
      accR1,
      accR2
    );
  });
  If(skinW.y.greaterThan(WEIGHT_EPSILON), () => {
    accumulateBone3x4(
      float(skinIdx.y),
      skinW.y,
      framePair,
      clipMeta,
      pxW,
      pxH,
      boneTex,
      accR0,
      accR1,
      accR2
    );
  });
  If(skinW.z.greaterThan(WEIGHT_EPSILON), () => {
    accumulateBone3x4(
      float(skinIdx.z),
      skinW.z,
      framePair,
      clipMeta,
      pxW,
      pxH,
      boneTex,
      accR0,
      accR1,
      accR2
    );
  });
  If(skinW.w.greaterThan(WEIGHT_EPSILON), () => {
    accumulateBone3x4(
      float(skinIdx.w),
      skinW.w,
      framePair,
      clipMeta,
      pxW,
      pxH,
      boneTex,
      accR0,
      accR1,
      accR2
    );
  });

  return { r0: accR0, r1: accR1, r2: accR2 };
};

const transformPoint3x4 = (rows, pos4) =>
  vec3(dot(rows.r0, pos4), dot(rows.r1, pos4), dot(rows.r2, pos4));

const transformNormal3x4 = (rows, norm3) =>
  vec3(dot(rows.r0.xyz, norm3), dot(rows.r1.xyz, norm3), dot(rows.r2.xyz, norm3));

const fadeGrid = Fn(([cellSize, pos, dist]) => {
  const d = float(dist).toVar();
  const p = vec3(pos).toVar();
  const lv = vec3(cellSize).toVar();
  const halfLv = vec3(lv.mul(0.5)).toVar();
  return step(d.mul(1.01), abs(mod(p, lv).sub(halfLv)).div(halfLv));
}).setLayout({
  name: 'fadeLevel',
  type: 'vec3',
  inputs: [
    { name: 'level', type: 'vec3' },
    { name: 'pos', type: 'vec3' },
    { name: 'dist', type: 'float' },
  ],
});

const DITHER_CELL = float(0.032);

export const cameraProximityFadePlugin = (alphaTestNode) => {
  const viewPos = cameraViewMatrix.mul(vec4(positionWorld, 1)).xyz.negate().toVar();
  const mask = vec3(
    vec3(1).sub(fadeGrid(vec3(DITHER_CELL), viewPos, smoothstep(1.5, 3.5, viewPos.z)))
  ).toVar();
  const prod = mask.x.mul(mask.y).mul(mask.z);
  return mix(alphaTestNode, 1.1, prod.lessThan(0.01));
};
cameraProximityFadePlugin.node = 'alphaTestNode';

function createOutlineProximityFadePlugin(wpVarying) {
  const plugin = (alphaTestNode) => {
    const viewPos = cameraViewMatrix.mul(vec4(wpVarying, 1)).xyz.negate().toVar();
    const mask = vec3(
      vec3(1).sub(fadeGrid(vec3(DITHER_CELL), viewPos, smoothstep(1.5, 3.5, viewPos.z)))
    ).toVar();
    const prod = mask.x.mul(mask.y).mul(mask.z);
    return mix(alphaTestNode, 1.1, prod.lessThan(0.01));
  };
  plugin.node = 'alphaTestNode';
  return plugin;
}

export const instanceRotationOpacityPlugin = (opacityNode) => {
  const rotOpacity = attribute('rotationY', 'vec2').toVar();
  return opacityNode.mul(rotOpacity.y);
};
instanceRotationOpacityPlugin.node = 'opacityNode';

const rotateY3 = Fn(([rad]) => {
  const a = float(rad).toVar();
  const c = float(cos(a)).toVar();
  const s = float(sin(a)).toVar();
  return mat3(c, 0, negate(s), 0, 1, 0, s, 0, c);
}).setLayout({
  name: 'rotateY',
  type: 'mat3',
  inputs: [{ name: 'rad', type: 'float' }],
});

const outlineThickness = uniform(0.002);
const extrudeOutlineClip = (clipPos, viewNormal, localPos) => {
  const pushed = localPos.xyz.add(viewNormal);
  const pushedClip = cameraProjectionMatrix.mul(modelViewMatrix).mul(vec4(pushed, 1));
  const dir = normalize(clipPos.sub(pushedClip));
  const out = clipPos.add(dir.mul(outlineThickness).mul(clipPos.w));
  out.z = out.z.add(0.0001);
  return out;
};

function buildOutlineVertexNode(config) {
  const { clipMetaArr, clipExtraArr, texW, texH, bakeFps, useOpacity, boneTexture, worldPosVarying } =
    config;

  return Fn(() => {
    const animTime = reference('value', 'float', globals.animationTimer);
    const invFps = property('float', 'FPS_BAKING').assign(float(1).div(bakeFps));
    const texHeight = property('float', 'TEXTURE_HEIGHT').assign(texH);
    const pxW = property('float', 'PX_WIDTH').assign(float(1).div(texW));
    const pxH = property('float', 'PX_HEIGHT').assign(float(1).div(texH));

    const pos = attribute('position', 'vec3').toVar();
    const origNormal = vec3(normalLocal).toVar();
    const offsetScale = attribute('offset', 'vec4').toVar();
    const rotMat = useOpacity
      ? rotateY3(attribute('rotationY', 'vec2').x)
      : rotateY3(attribute('rotationY', 'float'));
    const animAttr = attribute('animations', 'vec4');
    const skinIdx = attribute('skinIndex', 'uvec4').toVar();
    const skinW = attribute('skinWeight', 'vec4').toVar();

    const blend = smoothstep(0, animAttr.w, animTime.sub(animAttr.z)).toVar();
    const elapsed = animTime.sub(animAttr.z).toVar();
    const pos4 = vec4(pos, 1);

    const curMeta = clipMetaArr.element(int(animAttr.y));
    const curExtra = clipExtraArr.element(int(animAttr.y));
    const curFramePair = computeAnimFramePair(animTime, curMeta, curExtra, elapsed, texHeight, invFps);
    const curRows = computeSkinAffineRows(curFramePair, curMeta, skinIdx, skinW, pxW, pxH, boneTexture);

    const skinnedNormal = transformNormal3x4(curRows, origNormal).toVar();
    const skinnedPos = transformPoint3x4(curRows, pos4).toVar();

    If(blend.lessThan(1), () => {
      const prevMeta = clipMetaArr.element(int(animAttr.x));
      const prevExtra = clipExtraArr.element(int(animAttr.x));
      const prevFramePair = computeAnimFramePair(animTime, prevMeta, prevExtra, elapsed, texHeight, invFps);
      const prevRows = computeSkinAffineRows(prevFramePair, prevMeta, skinIdx, skinW, pxW, pxH, boneTexture);
      skinnedPos.assign(mix(transformPoint3x4(prevRows, pos4), skinnedPos, blend));
      skinnedNormal.assign(mix(transformNormal3x4(prevRows, origNormal), skinnedNormal, blend));
    });

    normalLocal.assign(rotMat.mul(skinnedNormal));
    const viewNorm = modelNormalMatrix.mul(vec4(normalLocal, 0)).xyz.negate();
    pos.assign(rotMat.mul(skinnedPos.mul(offsetScale.w)).add(offsetScale.xyz));
    const mvp = cameraProjectionMatrix.mul(modelViewMatrix).toVar('mvpMatrix');
    worldPosVarying.assign(modelWorldMatrix.mul(vec4(pos, 1)).xyz);
    return extrudeOutlineClip(mvp.mul(vec4(pos, 1)), viewNorm, vec4(pos, 1));
  })();
}

function buildBodyPositionNode(config) {
  const { clipMetaArr, clipExtraArr, texW, texH, bakeFps, useOpacity, boneTexture } = config;

  return Fn(() => {
    const animTime = reference('value', 'float', globals.animationTimer);
    const invFps = property('float', 'FPS_BAKING').assign(float(1).div(bakeFps));
    const texHeight = property('float', 'TEXTURE_HEIGHT').assign(texH);
    const pxW = property('float', 'PX_WIDTH').assign(float(1).div(texW));
    const pxH = property('float', 'PX_HEIGHT').assign(float(1).div(texH));

    const pos = attribute('position', 'vec3').toVar();
    const offsetScale = attribute('offset', 'vec4').toVar();
    const rotMat = useOpacity
      ? rotateY3(attribute('rotationY', 'vec2').x)
      : rotateY3(attribute('rotationY', 'float'));
    const animAttr = attribute('animations', 'vec4');
    const skinIdx = attribute('skinIndex', 'uvec4').toVar();
    const skinW = attribute('skinWeight', 'vec4').toVar();

    const blend = smoothstep(0, animAttr.w, animTime.sub(animAttr.z)).toVar();
    const elapsed = animTime.sub(animAttr.z).toVar();
    const pos4 = vec4(pos, 1);

    const curMeta = clipMetaArr.element(int(animAttr.y));
    const curExtra = clipExtraArr.element(int(animAttr.y));
    const curFramePair = computeAnimFramePair(animTime, curMeta, curExtra, elapsed, texHeight, invFps);
    const curRows = computeSkinAffineRows(curFramePair, curMeta, skinIdx, skinW, pxW, pxH, boneTexture);
    const skinnedPos = transformPoint3x4(curRows, pos4).toVar();

    If(blend.lessThan(1), () => {
      const prevMeta = clipMetaArr.element(int(animAttr.x));
      const prevExtra = clipExtraArr.element(int(animAttr.x));
      const prevFramePair = computeAnimFramePair(animTime, prevMeta, prevExtra, elapsed, texHeight, invFps);
      const prevRows = computeSkinAffineRows(prevFramePair, prevMeta, skinIdx, skinW, pxW, pxH, boneTexture);
      skinnedPos.assign(mix(transformPoint3x4(prevRows, pos4), skinnedPos, blend));
    });

    pos.assign(rotMat.mul(skinnedPos.mul(offsetScale.w)).add(offsetScale.xyz));
    return pos;
  })();
}

export class AvatarSkinningMaterial extends InstancedNodeMaterial {
  constructor(options) {
    const opts = { ...options };
    const clipMetaArr = uniformArray(unpackVec4Array(opts.metadata));
    const clipExtraArr = uniformArray(unpackVec4Array(opts.additionalMetas));
    const texW = opts.animationTexture.source
      ? opts.animationTexture.source.data.width
      : opts.animationTexture.width;
    const texH = opts.animationTexture.source
      ? opts.animationTexture.source.data.height
      : opts.animationTexture.height;
    const bakeFps = opts.bakeFps || DEFAULT_SKIN_BAKE_FPS;

    opts.base.updateWorldMatrix(true, true);
    opts.base.bind(opts.base.skeleton);

    const boneTexture = texture(opts.animationTexture);

    opts.transparent = true;
    opts.shadowSide = DoubleSide;
    opts.fog = true;

    let worldPosVarying = null;
    const nodeConfig = {
      clipMetaArr,
      clipExtraArr,
      texW,
      texH,
      bakeFps,
      useOpacity: Boolean(options.opacity),
      boneTexture,
      worldPosVarying: null,
    };

    if (options.needsOutline === true) {
      worldPosVarying = varying(vec3());
      nodeConfig.worldPosVarying = worldPosVarying;
      opts.side = BackSide;
      opts.vertexNode = buildOutlineVertexNode(nodeConfig);
    } else {
      opts.positionNode = buildBodyPositionNode(nodeConfig);
    }

    if (opts.plugins == null) opts.plugins = [];
    if (!options.needsOutline) {
      opts.plugins.push(cameraProximityFadePlugin);
    } else {
      opts.plugins.push(createOutlineProximityFadePlugin(worldPosVarying));
    }
    if (options.opacity) {
      opts.plugins.push(instanceRotationOpacityPlugin);
    }

    const materialArgs = { ...opts };
    delete materialArgs.base;
    delete materialArgs.animationTexture;
    delete materialArgs.metadata;
    delete materialArgs.additionalMetas;
    delete materialArgs.bakeFps;
    delete materialArgs.scale;
    delete materialArgs.boundingSphere;
    delete materialArgs.needsOutline;
    delete materialArgs.isVRM;
    delete materialArgs.renderMode;
    delete materialArgs.instance;
    delete materialArgs.color;
    delete materialArgs.opacity;
    delete materialArgs.wpVarying;

    super(materialArgs);
    this.opts = opts;
    this.roughness = 1;
    this.metalness = 0;
  }

  clone() {
    return new AvatarSkinningMaterial(this.opts);
  }
}
