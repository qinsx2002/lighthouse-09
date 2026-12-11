import { DataTexture, HalfFloatType, NearestFilter, RGBAFormat } from 'three/webgpu';
import { IS_MOBILE } from '../config/env.js';
import { vrmAnimationStore } from './VRMAnimationStore.js';
import { WorkerPool } from './WorkerPool.js';

const RUNTIME_BAKE_FPS = 30;
const WORKER_IDLE_TERMINATE_MS = 3000;

function createBakerWorker() {
  return new Worker(new URL('./baker.worker.js', import.meta.url), {
    type: 'module',
  });
}

class WebWorkerBaker {
  constructor() {
    this.wPool = null;
  }

  async prepare(url, gltf) {
    await vrmAnimationStore.ensureLoaded();

    if (this.wPool == null) {
      this.wPool = new WorkerPool(createBakerWorker, IS_MOBILE ? 2 : 4, false, {
        animation: vrmAnimationStore.animations,
        fps: RUNTIME_BAKE_FPS,
        idleTerminateMs: WORKER_IDLE_TERMINATE_MS,
      });
    }

    return new Promise((resolve, reject) => {
      // 仅在 init 阶段向 Worker 发送全量动画，避免每次任务重复结构化克隆 1.7MB JSON
      const msg = {
        url,
        rawBuffer: gltf.rawBuffer,
      };
      const transferables = gltf.rawBuffer ? [gltf.rawBuffer] : [];

      this.wPool.queueJob(
        './baker.worker.js',
        msg,
        (event) => {
          if (event.data?.error === true) {
            reject(new Error(`Failed to bake VRM ${url}: ${event.data.message || 'unknown'}`));
            return;
          }
          const data = event.data.data;
          gltf.rawBuffer = event.data.rawBuffer;
          const texData = data.texture.source.data;
          data.texture = new DataTexture(
            texData.data,
            texData.width,
            texData.height,
            RGBAFormat,
            HalfFloatType
          );
          data.texture.minFilter = NearestFilter;
          data.texture.magFilter = NearestFilter;
          data.texture.generateMipmaps = false;
          data.texture.needsUpdate = true;
          resolve(data);
        },
        this,
        null,
        transferables
      );
    });
  }
}

export const webWorkerBaker = new WebWorkerBaker();
