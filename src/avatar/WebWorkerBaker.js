import { DataTexture, HalfFloatType, RGBAFormat } from 'three/webgpu';
import { IS_MOBILE } from '../config/env.js';
import { TARGET_FPS } from '../config/constants.js';
import { vrmAnimationStore } from './VRMAnimationStore.js';
import { WorkerPool } from './WorkerPool.js';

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
    if (this.wPool == null) {
      this.wPool = new WorkerPool(createBakerWorker, IS_MOBILE ? 4 : 8, false, {
        animation: vrmAnimationStore.animations,
        fps: TARGET_FPS,
      });
    }

    return new Promise((resolve, reject) => {
      const msg = {
        url,
        rawBuffer: gltf.rawBuffer,
        animation: vrmAnimationStore.animations,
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
