import {
  AnimationMixer,
  DataTexture,
  HalfFloatType,
  NearestFilter,
  RGBAFormat,
  Vector3,
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { VRMLoaderPlugin } from '@pixiv/three-vrm';
import { VRMBakerBase } from './VRMBakerBase.js';

const DEFAULT_BAKE_FPS = 30;
const TEXELS_PER_BONE = 3;
const FLOATS_PER_BONE_3X4 = TEXELS_PER_BONE * 4;

class HalfFloatAtlasTexture extends DataTexture {
  constructor(width, height) {
    super(new Uint16Array(width * height * 4), width, height);
    this.format = RGBAFormat;
    this.type = HalfFloatType;
    this.minFilter = NearestFilter;
    this.magFilter = NearestFilter;
    this.generateMipmaps = false;
    this.needsUpdate = true;
  }

  blit(srcData, srcW, srcH, offsetX, offsetY) {
    const dstW = this.source.data.width;
    const dstData = this.source.data.data;
    for (let y = 0; y < srcH; y++) {
      const srcStart = y * srcW * 4;
      const dstStart = ((offsetY + y) * dstW + offsetX) * 4;
      dstData.set(srcData.subarray(srcStart, srcStart + srcW * 4), dstStart);
    }
    this.needsUpdate = true;
  }
}

const floatView = new Float32Array(1);
const int32View = new Int32Array(floatView.buffer);

function floatToHalf(val) {
  floatView[0] = val;
  const bits = int32View[0];
  let sign = (bits >> 16) & 0x8000;
  let mantissa = (bits >> 12) & 0x07ff;
  const exp = (bits >> 23) & 0xff;

  if (exp < 103) return sign;
  if (exp > 142) {
    sign |= 0x7c00;
    sign |= (exp === 255 ? 0 : 1) && bits & 0x007fffff;
    return sign;
  }
  if (exp < 113) {
    mantissa |= 0x0800;
    sign |= (mantissa >> (114 - exp)) + ((mantissa >> (113 - exp)) & 1);
    return sign;
  }
  sign |= ((exp - 112) << 10) | (mantissa >> 1);
  sign += mantissa & 1;
  return sign;
}

class WorkerVRMBaker extends VRMBakerBase {
  constructor(options = {}) {
    super();
    this.FPS_BAKING = options.fps || DEFAULT_BAKE_FPS;
    this.deltaFPS = 1 / this.FPS_BAKING;
  }

  bakeAll(vrm, clips, skeleton, boneMap) {
    const extras = {};
    this.boneCount = skeleton.bones.length;

    const mixer = new AnimationMixer(vrm.scene);
    const ids = [];
    const blocks = [];
    const loopFlags = [];
    const timeScales = [];

    for (let i = 0; i < clips.length; i++) {
      const baked = this.bakeClip(vrm, mixer, skeleton, clips[i], extras);
      blocks.push(baked);
      ids.push(clips[i].name);
      loopFlags.push(clips[i].emote.loop === true ? 1 : 0);
      timeScales.push(clips[i].emote.timeScale ?? 1);
    }

    this.packer.reset();
    this.packer.fit(blocks);

    const atlasW = this.packer.maxSize.w;
    const atlasH = this.packer.maxSize.h;
    this.bakeTexture = new HalfFloatAtlasTexture(atlasW, atlasH);

    const clipCount = blocks.length;
    const metaDataArray = new Float32Array(clipCount * 4);
    const additionalArray = new Float32Array(clipCount * 4);

    for (let i = 0; i < clipCount; i++) {
      const blk = blocks[i];
      this.bakeTexture.blit(blk.data, blk.w, blk.h, blk.fit.x, blk.fit.y);

      metaDataArray[i * 4] = blk.fit.x / atlasW;
      metaDataArray[i * 4 + 1] = blk.fit.y / atlasH;
      metaDataArray[i * 4 + 2] = blk.w / atlasW;
      metaDataArray[i * 4 + 3] = blk.h / atlasH;

      additionalArray[i * 4] = loopFlags[i];
      additionalArray[i * 4 + 1] = timeScales[i];
      additionalArray[i * 4 + 2] = blk.frames;
      additionalArray[i * 4 + 3] = blk.duration;

      blk.data = null;
    }

    const metadata = {
      w: clipCount,
      h: 1,
      image: { source: { data: { data: metaDataArray, width: clipCount, height: 1 } } },
    };
    const additionalMeta = {
      w: clipCount,
      h: 1,
      image: { source: { data: { data: additionalArray, width: clipCount, height: 1 } } },
    };

    return {
      format: 'affine3x4-f16',
      texelsPerBone: TEXELS_PER_BONE,
      fps: this.FPS_BAKING,
      boneMap,
      texture: this.bakeTexture,
      metadata,
      ids,
      metaDataArray,
      additionalMeta,
      extras,
    };
  }

  bakeClip(vrm, mixer, skeleton, clip, extras) {
    const duration = clip.duration;
    const frameCount = Math.max(1, Math.floor(duration / this.deltaFPS));
    const action = mixer.clipAction(clip).play();
    const rowElements = this.boneCount * FLOATS_PER_BONE_3X4;
    const buffer = new Uint16Array(rowElements * frameCount);
    const isSitting = clip.name === 'SITTING';
    const hipsPos = new Vector3();
    const spinePos = new Vector3();

    for (let frame = 0; frame < frameCount; frame++) {
      mixer.update(this.deltaFPS);
      vrm.update(this.deltaFPS);

      let foundBoneRoot = false;
      for (let c = 0; c < vrm.scene.children.length; c++) {
        if (vrm.scene.children[c].isBone) {
          foundBoneRoot = true;
          vrm.scene.children[c].updateWorldMatrix(false, true);
        }
      }
      if (!foundBoneRoot) {
        vrm.scene.updateWorldMatrix(false, true);
      }

      skeleton.update();

      const matrices = skeleton.boneMatrices;
      const frameOffset = rowElements * frame;
      for (let b = 0; b < this.boneCount; b++) {
        const src = b * 16;
        const dst = frameOffset + b * FLOATS_PER_BONE_3X4;
        buffer[dst] = floatToHalf(matrices[src]);
        buffer[dst + 1] = floatToHalf(matrices[src + 4]);
        buffer[dst + 2] = floatToHalf(matrices[src + 8]);
        buffer[dst + 3] = floatToHalf(matrices[src + 12]);

        buffer[dst + 4] = floatToHalf(matrices[src + 1]);
        buffer[dst + 5] = floatToHalf(matrices[src + 5]);
        buffer[dst + 6] = floatToHalf(matrices[src + 9]);
        buffer[dst + 7] = floatToHalf(matrices[src + 13]);

        buffer[dst + 8] = floatToHalf(matrices[src + 2]);
        buffer[dst + 9] = floatToHalf(matrices[src + 6]);
        buffer[dst + 10] = floatToHalf(matrices[src + 10]);
        buffer[dst + 11] = floatToHalf(matrices[src + 14]);
      }

      if (isSitting && frame === 0) {
        vrm.humanoid?.getNormalizedBoneNode('hips')?.getWorldPosition(hipsPos);
        vrm.humanoid?.getNormalizedBoneNode('spine')?.getWorldPosition(spinePos);
      }
    }

    action.stop();

    const width = this.boneCount * TEXELS_PER_BONE;
    const entry = {
      data: buffer,
      url: clip.name,
      w: width,
      h: frameCount,
      frames: frameCount,
      duration,
    };

    if (isSitting) {
      extras[clip.name] = {
        spinePosition: { x: spinePos.x, y: spinePos.y, z: spinePos.z },
        hipsPosition: { x: hipsPos.x, y: hipsPos.y, z: hipsPos.z },
      };
    }

    return entry;
  }
}

const loader = new GLTFLoader().setCrossOrigin('anonymous');
loader.register((parser) => {
  const plugin = new VRMLoaderPlugin(parser, {
    helperRoot: null,
    autoUpdateHumanBones: true,
  });
  plugin.metaPlugin.needThumbnailImage = false;
  plugin.mtoonMaterialPlugin.getMaterialType = () => null;
  return plugin;
});

let bakerInstance = null;

self.addEventListener(
  'message',
  async (event) => {
    const payload = event.data;
    if (payload.init === true) {
      bakerInstance = new WorkerVRMBaker(payload);
      bakerInstance.setAnimationJson(payload.animation);
      return;
    }

    if (payload.animation && bakerInstance) {
      bakerInstance.setAnimationJson(payload.animation);
    }

    try {
      const gltf = payload.rawBuffer
        ? await loader.parseAsync(payload.rawBuffer, '')
        : await loader.loadAsync(payload.url);
      const baked = bakerInstance.prepare(gltf.userData.vrm);
      const transferables = [baked.texture.source.data.data.buffer];
      if (payload.rawBuffer) transferables.push(payload.rawBuffer);

      self.postMessage(
        {
          done: true,
          data: baked,
          rawBuffer: payload.rawBuffer,
        },
        transferables
      );
    } catch (err) {
      self.postMessage({ error: true, message: err?.message });
    }
  },
  false
);
