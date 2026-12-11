import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AnimationMixer, DataTexture, HalfFloatType, RGBAFormat, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { VRMLoaderPlugin } from '@pixiv/three-vrm';
import { VRMBakerBase } from '../src/avatar/VRMBakerBase.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const OUTPUT_DIR = path.join(PUBLIC_DIR, 'baked');
const ANIM_JSON_PATH = path.join(ROOT_DIR, 'src/data/vrmAnimations.json');

// 30fps 采样 + 着色器帧间线性插值 + 3x4 仿射矩阵（每根骨骼 3 texel）
const BAKE_FPS = 30;
const TEXELS_PER_BONE = 3;
const FLOATS_PER_BONE_3X4 = TEXELS_PER_BONE * 4;
const VRM_TARGETS = [
  { id: 'owo3', url: '/vrm/owo3.vrm', file: path.join(PUBLIC_DIR, 'vrm/owo3.vrm') },
  { id: 'owo7', url: '/vrm/owo7.vrm', file: path.join(PUBLIC_DIR, 'vrm/owo7.vrm') },
];

const floatView = new Float32Array(1);
const int32View = new Int32Array(floatView.buffer);

export function floatToHalf(val) {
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

function buildPackedAnimations(animData) {
  const clips = animData.clips;
  const emotes = animData.emotes;
  const result = [];
  for (const key of Object.keys(clips)) {
    if (emotes[key]) {
      const clip = structuredClone(clips[key]);
      const emote = emotes[key];
      const upper = emote.name.toUpperCase();
      clip.name = emote.name;
      result.push({
        name: upper,
        clip,
        emote: {
          name: upper,
          loop: emote.loop,
          sync: emote.sync,
          timeScale: emote.timeScale,
        },
      });
    } else if (clips[key].clip && clips[key].emote) {
      result.push(clips[key]);
    }
  }
  return result;
}

class HalfFloatAtlasBuffer {
  constructor(width, height) {
    this.width = width;
    this.height = height;
    this.data = new Uint16Array(width * height * 4);
  }

  blit(srcData, srcW, srcH, offsetX, offsetY) {
    const dstW = this.width;
    const dstData = this.data;
    for (let y = 0; y < srcH; y++) {
      const srcRowStart = y * srcW * 4;
      const dstRowStart = ((offsetY + y) * dstW + offsetX) * 4;
      dstData.set(srcData.subarray(srcRowStart, srcRowStart + srcW * 4), dstRowStart);
    }
  }
}

class OfflineVRMBaker extends VRMBakerBase {
  constructor(fps = BAKE_FPS) {
    super();
    this.FPS_BAKING = fps;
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
    const atlas = new HalfFloatAtlasBuffer(atlasW, atlasH);
    const clipCount = blocks.length;
    const metaDataArray = new Float32Array(clipCount * 4);
    const additionalArray = new Float32Array(clipCount * 4);

    for (let i = 0; i < clipCount; i++) {
      const blk = blocks[i];
      atlas.blit(blk.data, blk.w, blk.h, blk.fit.x, blk.fit.y);
      metaDataArray[i * 4] = blk.fit.x / atlasW;
      metaDataArray[i * 4 + 1] = blk.fit.y / atlasH;
      metaDataArray[i * 4 + 2] = blk.w / atlasW;
      metaDataArray[i * 4 + 3] = blk.h / atlasH;

      additionalArray[i * 4] = loopFlags[i];
      additionalArray[i * 4 + 1] = timeScales[i];
      additionalArray[i * 4 + 2] = blk.frames;
      additionalArray[i * 4 + 3] = blk.duration;
    }

    const boneNames = new Array(boneMap.size);
    for (const [boneName, idx] of boneMap.entries()) {
      boneNames[idx] = boneName;
    }

    return {
      format: 'affine3x4-f16',
      texelsPerBone: TEXELS_PER_BONE,
      fps: this.FPS_BAKING,
      width: atlasW,
      height: atlasH,
      boneCount: this.boneCount,
      boneNames,
      ids,
      metaDataArray: Array.from(metaDataArray),
      additionalArray: Array.from(additionalArray),
      extras,
      atlasUint16: atlas.data,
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
        // 断言第 4 行为标准仿射行 (0, 0, 0, 1)，确保 3x4 打包无损
        if (
          Math.abs(matrices[src + 3]) > 1e-3 ||
          Math.abs(matrices[src + 7]) > 1e-3 ||
          Math.abs(matrices[src + 11]) > 1e-3 ||
          Math.abs(matrices[src + 15] - 1) > 1e-3
        ) {
          throw new Error(
            `Non-affine bone matrix detected in clip ${clip.name} bone ${b}: [${matrices[src + 3]}, ${matrices[src + 7]}, ${matrices[src + 11]}, ${matrices[src + 15]}]`
          );
        }
        // 转置写入前 3 行（每个 RGBA texel 对应仿射矩阵的一行：mRow0, mRow1, mRow2, tRow）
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

function createNodeGLTFLoader() {
  if (typeof globalThis.self === 'undefined') {
    globalThis.self = globalThis;
  }
  const loader = new GLTFLoader();
  // 跳过节点环境下无用的纹理图片解码，仅保留骨架、蒙皮与 VRM 人形结构
  loader.register(() => ({
    name: 'NodeSkipTexturePlugin',
    loadTexture: () =>
      Promise.resolve(new DataTexture(new Uint8Array(4), 1, 1, RGBAFormat, HalfFloatType)),
  }));
  loader.register((parser) => {
    const plugin = new VRMLoaderPlugin(parser, {
      helperRoot: null,
      autoUpdateHumanBones: true,
    });
    plugin.metaPlugin.needThumbnailImage = false;
    plugin.mtoonMaterialPlugin.getMaterialType = () => null;
    return plugin;
  });
  return loader;
}

async function main() {
  const animRaw = JSON.parse(await fs.readFile(ANIM_JSON_PATH, 'utf8'));
  const packedAnimations = buildPackedAnimations(animRaw);
  const loader = createNodeGLTFLoader();

  await fs.mkdir(OUTPUT_DIR, { recursive: true });
  const manifest = {
    version: 1,
    format: 'affine3x4-f16',
    fps: BAKE_FPS,
    texelsPerBone: TEXELS_PER_BONE,
    entries: {},
  };

  for (const target of VRM_TARGETS) {
    const startedAt = performance.now();
    const fileBuf = await fs.readFile(target.file);
    const arrayBuffer = fileBuf.buffer.slice(fileBuf.byteOffset, fileBuf.byteOffset + fileBuf.byteLength);
    const gltf = await loader.parseAsync(arrayBuffer, '');
    const vrm = gltf.userData.vrm;
    if (!vrm) {
      throw new Error(`VRM metadata missing in ${target.file}`);
    }

    const baker = new OfflineVRMBaker(BAKE_FPS);
    baker.setAnimationJson(packedAnimations);
    const result = baker.prepare(vrm);

    const binName = `${target.id}.atlas.f16.bin`;
    const metaName = `${target.id}.atlas.meta.json`;
    const binPath = path.join(OUTPUT_DIR, binName);
    const metaPath = path.join(OUTPUT_DIR, metaName);

    const rawBytes = Buffer.from(
      result.atlasUint16.buffer,
      result.atlasUint16.byteOffset,
      result.atlasUint16.byteLength
    );
    await fs.writeFile(binPath, rawBytes);

    const metaPayload = {
      id: target.id,
      sourceUrl: target.url,
      binUrl: `/baked/${binName}`,
      format: result.format,
      texelsPerBone: result.texelsPerBone,
      fps: result.fps,
      width: result.width,
      height: result.height,
      boneCount: result.boneCount,
      boneNames: result.boneNames,
      ids: result.ids,
      metaDataArray: result.metaDataArray,
      additionalArray: result.additionalArray,
      extras: result.extras,
    };
    await fs.writeFile(metaPath, JSON.stringify(metaPayload));

    manifest.entries[target.url] = {
      metaUrl: `/baked/${metaName}`,
      binUrl: `/baked/${binName}`,
      width: result.width,
      height: result.height,
      bytes: rawBytes.byteLength,
      clips: result.ids.length,
    };

    const elapsedMs = (performance.now() - startedAt).toFixed(1);
    console.log(
      `[bake:vrm] ${target.id}: ${result.width}x${result.height} (${result.boneCount} bones, ${result.ids.length} clips, ${(rawBytes.byteLength / 1024).toFixed(1)} KB raw) in ${elapsedMs}ms`
    );
  }

  await fs.writeFile(path.join(OUTPUT_DIR, 'vrm-manifest.json'), JSON.stringify(manifest, null, 2));
  console.log(`[bake:vrm] Done -> ${path.relative(ROOT_DIR, OUTPUT_DIR)}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error('[bake:vrm] Failed:', err);
    process.exit(1);
  });
}
