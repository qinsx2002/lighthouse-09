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

class HalfFloatAtlasTexture extends DataTexture {
  constructor(width, height) {
    super(new Uint16Array(width * height * 4), width, height);
    this.format = RGBAFormat;
    this.type = HalfFloatType;
    this.minFilter = NearestFilter;
    this.magFilter = NearestFilter;
    this.needsUpdate = true;
  }

  update(srcTex, offsetX, offsetY) {
    const srcW = srcTex.source.data.width;
    const srcH = srcTex.source.data.height;
    const dstW = this.source.data.width;
    const srcData = srcTex.source.data.data;
    const dstData = this.source.data.data;

    for (let y = 0; y < srcH; y++) {
      for (let x = 0; x < srcW; x++) {
        const sIdx = (y * srcW + x) * 4;
        const dIdx = ((offsetY + y) * dstW + (offsetX + x)) * 4;
        dstData[dIdx] = srcData[sIdx];
        dstData[dIdx + 1] = srcData[sIdx + 1];
        dstData[dIdx + 2] = srcData[sIdx + 2];
        dstData[dIdx + 3] = srcData[sIdx + 3];
      }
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
    this.FPS_BAKING = options.fps || 60;
    this.deltaFPS = 1 / this.FPS_BAKING;
  }

  bakeAll(vrm, clips, skeleton, boneMap) {
    const extras = {};
    this.boneCount = skeleton.bones.length;
    this.maxBoneElements = this.boneCount * 4 * 4;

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

    const clipCount = blocks.length;
    const metaDataArray = new Float32Array(clipCount * 4);
    const metadata = {
      w: clipCount,
      h: 1,
      url: 'metadata',
      image: new DataTexture(metaDataArray, clipCount, 1, RGBAFormat, HalfFloatType),
    };
    blocks.push(metadata);

    const additionalArray = new Float32Array(clipCount * 4);
    const additionalMeta = {
      w: clipCount,
      h: 1,
      url: 'metadataadditionals',
      image: new DataTexture(additionalArray, clipCount, 1, RGBAFormat, HalfFloatType),
    };
    blocks.push(additionalMeta);

    this.packer.reset();
    this.packer.fit(blocks);
    this.bakeTexture = new HalfFloatAtlasTexture(this.packer.maxSize.w, this.packer.maxSize.h);

    for (let i = 0; i < blocks.length; i++) {
      const blk = blocks[i];
      if (blk.url !== 'metadata' && blk.url !== 'metadataadditionals') {
        this.bakeTexture.update(blk.image, blk.fit.x, blk.fit.y);
        blk.uvScale = { x: blk.w / this.packer.maxSize.w, y: blk.h / this.packer.maxSize.h };
        blk.uvPos = { x: blk.fit.x / this.packer.maxSize.w, y: blk.fit.y / this.packer.maxSize.h };

        metaDataArray[i * 4] = blk.uvPos.x;
        metaDataArray[i * 4 + 1] = blk.uvPos.y;
        metaDataArray[i * 4 + 2] = blk.uvScale.x;
        metaDataArray[i * 4 + 3] = blk.uvScale.y;

        additionalArray[i * 4] = loopFlags[i];
        additionalArray[i * 4 + 1] = timeScales[i];
      }
    }

    this.bakeTexture.update(metadata.image, metadata.fit.x, metadata.fit.y);
    this.bakeTexture.needsUpdate = true;

    for (let i = 0; i < blocks.length; i++) {
      if (blocks[i].url !== 'metadata' && blocks[i].url !== 'metadataadditionals') {
        blocks[i].image.dispose();
        blocks[i].data = null;
      }
    }

    return {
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
    const frameCount = Math.floor(duration / this.deltaFPS);
    const action = mixer.clipAction(clip).play();
    const buffer = new Uint16Array(this.boneCount * 4 * 4 * frameCount);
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

      const frameOffset = this.maxBoneElements * frame;
      for (let m = 0; m < this.maxBoneElements; m++) {
        buffer[frameOffset + m] = floatToHalf(skeleton.boneMatrices[m]);
      }

      if (isSitting && frame === 0) {
        vrm.humanoid?.getNormalizedBoneNode('hips')?.getWorldPosition(hipsPos);
        vrm.humanoid?.getNormalizedBoneNode('spine')?.getWorldPosition(spinePos);
      }
    }

    action.stop();

    const width = this.boneCount * 4;
    const entry = {
      data: buffer,
      image: new DataTexture(buffer, width, frameCount, RGBAFormat, HalfFloatType),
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
