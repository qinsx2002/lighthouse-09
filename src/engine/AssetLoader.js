import { TextureLoader } from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { VRMLoaderPlugin, VRMUtils } from '@pixiv/three-vrm';

const textureLoader = new TextureLoader();

class AssetLoader {
  constructor() {
    this.loader = new GLTFLoader();
    this.lockedURL = {};
    this.loaded = {};

    this.loader.register((parser) => {
      const plugin = new VRMLoaderPlugin(parser, {
        helperRoot: null,
        autoUpdateHumanBones: true,
      });
      plugin.metaPlugin.needThumbnailImage = false;
      plugin.mtoonMaterialPlugin.getMaterialType = () => null;
      return plugin;
    });

    const dracoLoader = new DRACOLoader();
    dracoLoader.setDecoderPath('/lib/');
    this.loader.setDRACOLoader(dracoLoader);
  }

  loadVRM(url) {
    if (this.isLocked(url)) {
      return this.lockedURL[url];
    }
    return (
      this.loaded[url] ??
      new Promise((resolve, reject) => {
        this.loader.load(
          url,
          (gltf) => {
            const vrm = gltf.userData.vrm;
            if (vrm) {
              delete vrm.springBoneManager;
              VRMUtils.removeUnnecessaryVertices(gltf.scene);
              VRMUtils.combineSkeletons(gltf.scene);
              VRMUtils.combineMorphs(vrm);
              VRMUtils.rotateVRM0(vrm);
            }
            this.loaded[url] = gltf;
            resolve(gltf);
          },
          undefined,
          (err) => reject(err)
        );
      })
    );
  }

  async loadVRMRaw(url) {
    if (this.loaded[url] != null) {
      return this.loaded[url];
    }
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`Failed to load gltf at ${url}`);
    }
    const rawBuffer = await response.arrayBuffer();
    const gltf = await this.loader.parseAsync(rawBuffer, '');
    gltf.rawBuffer = rawBuffer;
    this.loaded[url] = gltf;
    return gltf;
  }

  lock(url) {
    let resolveFn = null;
    const promise = new Promise((resolve) => {
      resolveFn = resolve;
    });
    promise.resolve = resolveFn;
    this.lockedURL[url] = promise;
  }

  unlock(url) {
    if (this.lockedURL[url] != null) {
      this.lockedURL[url].resolve(this.loaded[url]);
      delete this.lockedURL[url];
    }
  }

  isLocked(url) {
    return this.lockedURL[url] != null;
  }

  awaitForUnlock(url) {
    return this.lockedURL[url];
  }

  loadKit(url) {
    return new Promise((resolve, reject) => {
      this.loader.load(
        url,
        (gltf) => resolve(gltf.scene),
        undefined,
        (err) => reject(err)
      );
    });
  }

  loadTextureAsync(url) {
    return new Promise((resolve, reject) => {
      textureLoader.load(
        url,
        (tex) => resolve(tex),
        undefined,
        (err) => reject(err)
      );
    });
  }

  loadTexture(url) {
    return textureLoader.load(url);
  }

  async loadJson(url) {
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`Failed to load JSON at ${url}`);
    }
    return response.json();
  }
}

export const assetLoader = new AssetLoader();
