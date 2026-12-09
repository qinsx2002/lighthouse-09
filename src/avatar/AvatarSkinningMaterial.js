import { BackSide, DoubleSide, Vector4 } from 'three/webgpu';
import {
  Fn,
  If,
  abs,
  attribute,
  cameraProjectionMatrix,
  cameraViewMatrix,
  cos,
  float,
  floor,
  int,
  mat3,
  mat4,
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
import { TARGET_FPS } from '../config/constants.js';
import { globals } from '../engine/Globals.js';
import { InstancedNodeMaterial } from '../graphics/InstancedNodeMaterial.js';

function unpackVec4Array(metaObj) {
  const data = metaObj.image.source.data.data;
  const out = [];
  for (let i = 0; i < data.length / 4; i++) {
    out.push(new Vector4(data[i * 4], data[i * 4 + 1], data[i * 4 + 2], data[i * 4 + 3]));
  }
  return out;
}

const sampleBoneMatrix = (boneIdx, frame, clipMeta, pxW, pxH, boneTex) => {
  const baseCol = boneIdx.mul(4);
  const v = pxH.mul(frame.add(0.5)).add(clipMeta.y);
  const c0 = boneTex.sample(vec2(pxW.mul(baseCol.add(0.5)).add(clipMeta.x), v));
  const c1 = boneTex.sample(vec2(pxW.mul(baseCol.add(1.5)).add(clipMeta.x), v));
  const c2 = boneTex.sample(vec2(pxW.mul(baseCol.add(2.5)).add(clipMeta.x), v));
  const c3 = boneTex.sample(vec2(pxW.mul(baseCol.add(3.5)).add(clipMeta.x), v));
  return mat4(c0, c1, c2, c3);
};

const computeSkinMatrix = (frame, clipMeta, skinIdx, skinW, pxW, pxH, boneTex) => {
  const m0 = sampleBoneMatrix(float(skinIdx.x), frame, clipMeta, pxW, pxH, boneTex);
  const m1 = sampleBoneMatrix(float(skinIdx.y), frame, clipMeta, pxW, pxH, boneTex);
  const m2 = sampleBoneMatrix(float(skinIdx.z), frame, clipMeta, pxW, pxH, boneTex);
  const m3 = sampleBoneMatrix(float(skinIdx.w), frame, clipMeta, pxW, pxH, boneTex);

  const acc = mat4(0).toVar();
  acc.addAssign(skinW.x.mul(m0));
  acc.addAssign(skinW.y.mul(m1));
  acc.addAssign(skinW.z.mul(m2));
  acc.addAssign(skinW.w.mul(m3));
  return acc;
};

const computeAnimFrame = (animTime, clipMeta, clipExtra, elapsed, texHeight, invFps) => {
  const frameCount = clipMeta.a.mul(texHeight).toVar();
  const frame = float(0).toVar();
  If(clipExtra.x.greaterThan(0.5), () => {
    frame.assign(mod(floor(animTime.mul(clipExtra.y).div(invFps)), max(frameCount.sub(1), 1)));
  }).Else(() => {
    frame.assign(min(floor(elapsed.mul(clipExtra.y).div(invFps)), max(frameCount.sub(1), 1)));
  });
  return frame;
};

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
  const mask = vec3(vec3(1).sub(fadeGrid(vec3(DITHER_CELL), viewPos, smoothstep(1.5, 3.5, viewPos.z)))).toVar();
  const prod = mask.x.mul(mask.y).mul(mask.z);
  return mix(alphaTestNode, 1.1, prod.lessThan(0.01));
};
cameraProximityFadePlugin.node = 'alphaTestNode';

const outlineProximityFadePlugin = (alphaTestNode, _mat, opts) => {
  const viewPos = cameraViewMatrix.mul(vec4(opts.wpVarying, 1)).xyz.negate().toVar();
  const mask = vec3(vec3(1).sub(fadeGrid(vec3(DITHER_CELL), viewPos, smoothstep(1.5, 3.5, viewPos.z)))).toVar();
  const prod = mask.x.mul(mask.y).mul(mask.z);
  return mix(alphaTestNode, 1.1, prod.lessThan(0.01));
};
outlineProximityFadePlugin.node = 'alphaTestNode';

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

    opts.base.updateWorldMatrix(true, true);
    opts.base.bind(opts.base.skeleton);

    const skinUniforms = {
      baseScale: uniform(opts.scale),
      bindMatrix: uniform(opts.base.bindMatrix),
      bindMatrixInverse: uniform(opts.base.bindMatrixInverse),
      boneTexture: texture(opts.animationTexture),
    };

    opts.transparent = true;
    opts.shadowSide = DoubleSide;
    opts.fog = true;

    let worldPosVarying = null;

    if (options.needsOutline === true) {
      worldPosVarying = varying(vec3());
      opts.side = BackSide;
      opts.vertexNode = Fn(() => {
        const animTime = reference('value', 'float', globals.animationTimer);
        const invFps = property('float', 'FPS_BAKING').assign(float(1).div(TARGET_FPS));
        const texHeight = property('float', 'TEXTURE_HEIGHT').assign(texH);
        const pxW = property('float', 'PX_WIDTH').assign(float(1).div(texW));
        const pxH = property('float', 'PX_HEIGHT').assign(float(1).div(texH));

        const pos = attribute('position', 'vec3').toVar();
        const offsetScale = attribute('offset', 'vec4').toVar();
        const rotMat = options.opacity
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
        const curFrame = computeAnimFrame(animTime, curMeta, curExtra, elapsed, texHeight, invFps);
        const curMat = computeSkinMatrix(curFrame, curMeta, skinIdx, skinW, pxW, pxH, skinUniforms.boneTexture);

        normalLocal.assign(vec4(curMat.mul(vec4(normalLocal, 0))).xyz);
        const skinnedPos = curMat.mul(pos4).xyz.toVar();

        If(blend.lessThan(1), () => {
          const prevMeta = clipMetaArr.element(int(animAttr.x));
          const prevExtra = clipExtraArr.element(int(animAttr.x));
          const prevFrame = computeAnimFrame(animTime, prevMeta, prevExtra, elapsed, texHeight, invFps);
          const prevMat = computeSkinMatrix(prevFrame, prevMeta, skinIdx, skinW, pxW, pxH, skinUniforms.boneTexture);
          skinnedPos.assign(mix(prevMat.mul(pos4).xyz, skinnedPos, blend));
          normalLocal.assign(mix(vec4(prevMat.mul(vec4(normalLocal, 0))).xyz, normalLocal, blend));
        });

        normalLocal.assign(rotMat.mul(normalLocal));
        const viewNorm = modelNormalMatrix.mul(vec4(normalLocal, 0)).xyz.negate();
        pos.assign(rotMat.mul(skinnedPos.mul(offsetScale.w)).add(offsetScale.xyz));
        const mvp = cameraProjectionMatrix.mul(modelViewMatrix).toVar('mvpMatrix');
        worldPosVarying.assign(modelWorldMatrix.mul(vec4(pos, 1)).xyz);
        return extrudeOutlineClip(mvp.mul(vec4(pos, 1)), viewNorm, vec4(pos, 1));
      })();
    } else {
      opts.positionNode = Fn(() => {
        const animTime = reference('value', 'float', globals.animationTimer);
        const invFps = property('float', 'FPS_BAKING').assign(float(1).div(TARGET_FPS));
        const texHeight = property('float', 'TEXTURE_HEIGHT').assign(texH);
        const pxW = property('float', 'PX_WIDTH').assign(float(1).div(texW));
        const pxH = property('float', 'PX_HEIGHT').assign(float(1).div(texH));

        const pos = attribute('position', 'vec3').toVar();
        const offsetScale = attribute('offset', 'vec4').toVar();
        const rotMat = options.opacity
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
        const curFrame = computeAnimFrame(animTime, curMeta, curExtra, elapsed, texHeight, invFps);
        const skinnedPos = computeSkinMatrix(
          curFrame,
          curMeta,
          skinIdx,
          skinW,
          pxW,
          pxH,
          skinUniforms.boneTexture
        )
          .mul(pos4)
          .xyz.toVar();

        If(blend.lessThan(1), () => {
          const prevMeta = clipMetaArr.element(int(animAttr.x));
          const prevExtra = clipExtraArr.element(int(animAttr.x));
          const prevFrame = computeAnimFrame(animTime, prevMeta, prevExtra, elapsed, texHeight, invFps);
          const prevMat = computeSkinMatrix(
            prevFrame,
            prevMeta,
            skinIdx,
            skinW,
            pxW,
            pxH,
            skinUniforms.boneTexture
          );
          skinnedPos.assign(mix(prevMat.mul(pos4).xyz, skinnedPos, blend));
        });

        pos.assign(rotMat.mul(skinnedPos.mul(offsetScale.w)).add(offsetScale.xyz));
        return pos;
      })();
    }

    if (opts.plugins == null) opts.plugins = [];
    if (!options.needsOutline) {
      opts.plugins.push(cameraProximityFadePlugin);
    } else {
      opts.plugins.push(outlineProximityFadePlugin);
      opts.wpVarying = worldPosVarying;
    }
    if (options.opacity) {
      opts.plugins.push(instanceRotationOpacityPlugin);
    }

    const materialArgs = { ...opts };
    delete materialArgs.base;
    delete materialArgs.animationTexture;
    delete materialArgs.metadata;
    delete materialArgs.additionalMetas;
    delete materialArgs.scale;
    delete materialArgs.boundingSphere;
    delete materialArgs.needsOutline;
    delete materialArgs.isVRM;
    delete materialArgs.renderMode;
    delete materialArgs.instance;
    delete materialArgs.color;
    delete materialArgs.opacity;

    super(materialArgs);
    this.opts = opts;
    this.roughness = 1;
    this.metalness = 0;
  }

  clone() {
    return new AvatarSkinningMaterial(this.opts);
  }
}
