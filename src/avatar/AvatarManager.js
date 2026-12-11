import {
  AnimationMixer,
  BackSide,
  Box3,
  BoxGeometry,
  Euler,
  FrontSide,
  Group,
  LoopOnce,
  Matrix4,
  Mesh,
  Object3D,
  Quaternion,
  SkinnedMesh,
  Sphere,
  Vector3,
} from 'three/webgpu';
import gsap from 'gsap';
import { eventBus, Events } from '../config/events.js';
import { MOBILE_CAMERA_ZOOM_FACTOR, TARGET_FPS } from '../config/constants.js';
import { IS_EDITOR_MODE } from '../config/env.js';
import { assetLoader } from '../engine/AssetLoader.js';
import { collisionManager } from '../engine/CollisionManager.js';
import { globals } from '../engine/Globals.js';
import { CustomInstancedGeometry } from '../graphics/InstancedGeometry.js';
import { PluginBasicNodeMaterial } from '../graphics/NodeMaterialPlugins.js';
import { bakedAtlasLoader, normalizeBaseUrl } from './BakedAtlasLoader.js';
import { updateRootSkeleton } from './skeletonUtils.js';
import { AvatarSkinningMaterial } from './AvatarSkinningMaterial.js';

const tempSize = new Vector3();
const tempBox = new Box3();
const tempWorldPos = new Vector3();
const raycastBoxGeo = new BoxGeometry(1, 1, 1);
const dummyQuat = new Quaternion();

class VRMBuilder {
  constructor() {
    this._bakedMetaCache = new Map();
  }

  async resolveBakedAtlas(baseUrl, gltf) {
    if (this._bakedMetaCache.has(baseUrl)) {
      return this._bakedMetaCache.get(baseUrl);
    }

    const loadTask = (async () => {
      // 优先命中离线预烘焙的 3x4 Half-Float 图集，跳过主线程与 Worker CPU 烘焙
      const prebaked = await bakedAtlasLoader.tryLoad(baseUrl);
      if (prebaked) {
        return prebaked;
      }
      // 仅对外部未知自定义 VRM 按需动态加载 Worker 烘焙管线与 1.7MB 动画源数据
      const { webWorkerBaker } = await import('./WebWorkerBaker.js');
      return webWorkerBaker.prepare(baseUrl, gltf);
    })();

    this._bakedMetaCache.set(baseUrl, loadTask);
    try {
      return await loadTask;
    } catch (err) {
      this._bakedMetaCache.delete(baseUrl);
      throw err;
    }
  }

  async build(gltf, cacheKey, baseUrl) {
    this.setLocalScale(gltf);
    const baked = await this.resolveBakedAtlas(baseUrl, gltf);
    gltf.userData.vrm.globalMeta = baked;
    updateRootSkeleton(gltf.scene, baked.boneMap);
    gltf.userData.name = cacheKey;
    return gltf;
  }

  setLocalScale(gltf) {
    tempBox.makeEmpty();
    gltf.scene.traverse((obj) => {
      if (obj.geometry) {
        try {
          tempBox.expandByObject(obj);
        } catch (err) {
          console.warn('[VRMBuilder] Skipping invalid geometry bounding box:', obj.name, err);
        }
      }
    });
    tempBox.getSize(tempSize);
    const scaleRatio = MOBILE_CAMERA_ZOOM_FACTOR / (tempSize.y || 1);
    gltf.userData.vrm.baseScaleRatio = scaleRatio;
    gltf.userData.vrm.vbbox = tempBox.clone().applyMatrix4(new Matrix4().makeScale(scaleRatio, scaleRatio, scaleRatio));
  }
}

const vrmBuilder = new VRMBuilder();

class GPUAvatarBuilder {
  async get(gltf, cacheKey, baseUrl, options = {}) {
    const built = await vrmBuilder.build(gltf, cacheKey, baseUrl);
    const vrmName = built.userData.name;
    const vrm = built.userData.vrm;
    const plugins = options?.plugins ?? [];
    const renderMode = options?.renderMode ?? 'default';

    const container = new Object3D();
    container.name = vrmName + (options.pluginString || '');

    let childIdx = 0;
    const globalMeta = vrm.globalMeta;
    const boundingSphere = this.computeBoundingSphere(vrm.scene);

    // Clone hoodie mesh for inverted-hull toon outline
    let hoodieMesh = null;
    vrm.scene.traverse((obj) => {
      if (obj.isMesh && obj.name === 'cozyblanket_pull') {
        hoodieMesh = obj;
      }
    });
    if (hoodieMesh != null) {
      const outlineClone = hoodieMesh.clone();
      hoodieMesh.parent.add(outlineClone);
      outlineClone.needOutline = true;
      outlineClone.material = hoodieMesh.material.clone();
      outlineClone.material.side = BackSide;
      outlineClone.material.name = 'outline';
    }

    vrm.scene.traverse((obj) => {
      if (obj.type !== 'SkinnedMesh') return;
      const worldScale = obj.scale.clone();
      obj.getWorldScale(worldScale);
      obj.getWorldPosition(tempWorldPos);

      const matPlugins = [...plugins];
      const matOpts = {
        boundingSphere,
        base: obj,
        animationTexture: globalMeta.texture,
        metadata: globalMeta.metadata,
        scale: worldScale,
        additionalMetas: globalMeta.additionalMeta,
        bakeFps: globalMeta.fps,
        plugins: matPlugins,
        color: options.color ?? false,
        needsOutline: obj.needOutline,
        opacity: true,
        instance: true,
        isVRM: true,
        renderMode,
        name: obj.material.name ?? 'noname',
      };

      const skinMat = new AvatarSkinningMaterial(matOpts);
      skinMat.name = obj.material.name;

      const instGeo = new CustomInstancedGeometry(obj.geometry, {
        plugins: matPlugins,
        transparencySorting: true,
        boundingSphere,
        vrmName,
        color: options.color ?? false,
        vrmScale: true,
        rotationY: true,
        useSkin: true,
        animations: true,
        max: 1,
        sorting: false,
        useNormal: obj.needOutline === true,
        opacity: true,
        copyBuffer: childIdx > 0 ? container.children[0].geometry : null,
        scale: true,
      });

      const mesh = new Mesh(instGeo, skinMat);
      mesh.material.side = FrontSide;
      if (obj.needOutline === true) {
        mesh.geometry.deleteAttribute('uv');
        mesh.material.side = BackSide;
        mesh.frustumCulled = false;
      }

      this.copyMaterialProps(mesh.material, obj.material);
      if (matOpts.opacity) {
        mesh.material.transparent = true;
      }

      mesh.frustumCulled = false;
      mesh.matrixWorld.copy(obj.matrixWorld);
      mesh.matrixWorldAutoUpdate = false;
      mesh.matrixAutoUpdate = false;
      mesh.name = obj.name;
      mesh.gltf = built;
      mesh.bakeMeta = globalMeta;

      container.add(mesh);
      childIdx++;
    });

    container.metaIds = container.children.map((ch) => ch.bakeMeta.ids);
    return container;
  }

  copyMaterialProps(dst, src) {
    if (!src) return;
    if (src.color && dst.color) dst.color.copy(src.color);
    if (src.map) dst.map = src.map;
    if (src.alphaMap) dst.alphaMap = src.alphaMap;
    if (src.aoMap) dst.aoMap = src.aoMap;
    if (src.opacity !== undefined) dst.opacity = src.opacity;
    if (src.alphaTest !== undefined) dst.alphaTest = src.alphaTest;
    if (src.vertexColors !== undefined) dst.vertexColors = src.vertexColors;
    if (src.fog !== undefined) dst.fog = src.fog;
    if (src.toneMapped !== undefined) dst.toneMapped = src.toneMapped;
  }

  async getHigh(gltf, options = {}) {
    const vrm = gltf.userData.vrm;
    this.replaceMeshes(vrm.scene, options);
    vrm.scene.isHighQuality = true;
    vrm.scene.name = gltf.userData.VRM;
    vrm.scene.vrm = vrm;
    vrm.scene.boundingSphere = this.computeBoundingSphere(vrm.scene);
    const mixer = new AnimationMixer(vrm.scene);
    vrm.scene.mixer = mixer;
    await this.setupPossibleActions(vrm, mixer);
    return gltf;
  }

  async setupPossibleActions(vrm, mixer) {
    if (vrm.scene.possibleClips != null) {
      mixer.stopAllAction();
      for (const clip of vrm.scene.possibleClips) mixer.uncacheClip(clip);
      for (const key in vrm.scene.possibleActions) {
        const act = vrm.scene.possibleActions[key];
        act.stop();
        act.reset();
        mixer.uncacheAction(act);
      }
      vrm.update(0);
    }

    const [{ VRMBakerBase }, { vrmAnimationStore }] = await Promise.all([
      import('./VRMBakerBase.js'),
      import('./VRMAnimationStore.js'),
    ]);
    await vrmAnimationStore.ensureLoaded();
    const baker = new VRMBakerBase();
    baker.setAnimationJson(vrmAnimationStore.animations);
    const clips = baker.prepareAnimations(vrm);
    vrm.scene.possibleClips = clips;

    const actions = {};
    for (const clip of clips) {
      const act = mixer.clipAction(clip);
      if (clip.loop === false) {
        act.setLoop(LoopOnce);
        act.clampWhenFinished = true;
      }
      act.config = clip;
      actions[clip.name] = act;
    }
    vrm.scene.possibleActions = actions;
  }

  replaceMeshes(root) {
    const skeletonCache = {};
    const meshes = [];
    root.traverse((obj) => {
      if (obj.isMesh) meshes.push(obj);
    });

    for (const oldMesh of meshes) {
      const mat = new PluginBasicNodeMaterial({
        plugins: oldMesh.material.plugins,
        name: oldMesh.material.name,
      });
      this.copyMaterialProps(mat, oldMesh.material);

      let nextMesh;
      if (oldMesh.skeleton != null) {
        nextMesh = new SkinnedMesh(oldMesh.geometry.clone(), mat);
        if (!skeletonCache[oldMesh.skeleton.uuid]) {
          skeletonCache[oldMesh.skeleton.uuid] = oldMesh.skeleton.clone();
        }
        nextMesh.skeleton = skeletonCache[oldMesh.skeleton.uuid];
        nextMesh.bindMatrix.copy(oldMesh.bindMatrix);
        nextMesh.bindMatrixInverse.copy(oldMesh.bindMatrixInverse);
      } else {
        nextMesh = new Mesh(oldMesh.geometry.clone(), mat);
      }
      nextMesh.name = oldMesh.name;
      oldMesh.parent.add(nextMesh);
      oldMesh.parent.remove(oldMesh);
    }
  }

  computeBoundingSphere(root) {
    const sphere = new Sphere();
    root.traverse((obj) => {
      if (obj.geometry) {
        obj.geometry.computeBoundingSphere();
        sphere.union(obj.geometry.boundingSphere);
      }
    });
    return sphere;
  }
}

const gpuAvatarBuilder = new GPUAvatarBuilder();

export class AvatarWrapper {
  constructor(mesh, opts = {}) {
    this._rotation = new Euler();
    this._rotationY = 0;
    this._faceIndex = 0;
    this.opts = opts;
    this.isGPU = opts.gpu || false;
    this.mesh = mesh;
    this.vrmScale = 1;
    this.currentActionName = null;

    if (!this.isGPU) {
      this.isVersion0 = mesh.userData.vrmMeta?.metaVersion === '0';
    }

    this._position = new Vector3();
    this._scale = new Vector3(1, 1, 1);
    this._opacity = 1;
    if (opts.color != null) {
      this._color = [1, 1, 1];
    }

    this.vrmName = mesh.name;
    this.currentAnimationIndex = -1;
    this.currentAction = null;
    this.lastAction = null;
    this._animations = [0, 0, 0, 0];
    this._gpuEventTween = null;
    this.visible = true;

    if (!this.isGPU) {
      this.mixer = mesh.scene.mixer;
      this.actions = mesh.scene.possibleActions;
    }

    if (IS_EDITOR_MODE) {
      this.raycastMesh = collisionManager.addRaycastMesh(raycastBoxGeo, {}, this);
      this.raycastMesh._scriptData = { rotationSnap: 0 };
      this.raycastMesh.wrapper = this;
    }

    if (this.opts.plugins && this.opts.plugins.length > 0) {
      for (const plugin of this.opts.plugins) {
        if (!plugin.attributes) continue;
        for (const attrName in plugin.attributes) {
          if (this[attrName] == null) {
            this[`_${attrName}`] = plugin.attributes[attrName].defaultValue;
            Object.defineProperty(this, attrName, {
              get() {
                return this[`_${attrName}`];
              },
              set(v) {
                this[`_${attrName}`] = v;
              },
            });
            this[attrName] =
              this.opts[attrName] != null
                ? this.opts[attrName]
                : plugin.attributes[attrName].defaultValue;
          }
        }
      }
    }
  }

  async animate(actionName, onEvent = null, instant = false) {
    if (!this.isGPU) {
      const nextAct = this.actions?.[actionName];
      if (!nextAct) return;
      if (this.currentAction === nextAct) {
        if (!nextAct.isRunning()) nextAct.play();
        return;
      }
      nextAct.enabled = true;
      nextAct.reset();
      nextAct.setEffectiveTimeScale(1.25);
      nextAct.setEffectiveWeight(1);

      if (actionName === 'TALKING') {
        nextAct.setEffectiveTimeScale(1.014);
        nextAct.time = globals.animationTimer.value;
        this.currentAction?.stop();
        nextAct.play();
      } else if (this.currentAction) {
        this.currentAction.fadeOut(0.15);
        nextAct.play().fadeIn(0.15);
      } else {
        nextAct.play();
      }

      if (onEvent != null) {
        if (nextAct.__funcListener != null) {
          nextAct._mixer.removeEventListener('loop', nextAct.__funcListener);
          nextAct._mixer.removeEventListener('finished', nextAct.__funcListener);
        }
        nextAct.__funcListener = (ev) => {
          if (ev.action === nextAct) {
            if (ev.type === 'finished') {
              nextAct._mixer.removeEventListener('loop', nextAct.__funcListener);
              nextAct._mixer.removeEventListener('finished', nextAct.__funcListener);
              nextAct.__funcListener = null;
            }
            onEvent(ev);
          }
        };
        nextAct._mixer.addEventListener('loop', nextAct.__funcListener);
        nextAct._mixer.addEventListener('finished', nextAct.__funcListener);
      }

      this.currentAction = nextAct;
      this.currentActionName = actionName;
    } else {
      let animIdx = this.mesh.metaIds[0].indexOf(actionName);
      if (animIdx === -1) animIdx = 0;

      if (animIdx !== this.currentAnimationIndex) {
        if (this._gpuEventTween) {
          this._gpuEventTween.kill();
          this._gpuEventTween = null;
        }
        this.currentActionName = actionName;
        let fadeDur = 0.15;
        if (this.currentAction?.fadeRatio != null) {
          fadeDur *= this.currentAction.fadeRatio;
        }
        const fromIdx = instant || this.currentAnimationIndex < 0 ? animIdx : this.currentAnimationIndex;
        this._animations[0] = fromIdx;
        this._animations[1] = animIdx;
        this._animations[2] = globals.animationTimer.value;
        this._animations[3] = fadeDur;
        this.currentAnimationIndex = animIdx;
        this.lastAction = this.currentAction;

        if (typeof onEvent === 'function') {
          const bakeMeta = this.mesh.children?.[0]?.bakeMeta;
          const texH = bakeMeta?.texture?.source?.data?.height || bakeMeta?.texture?.height || 0;
          const metaArr = bakeMeta?.metaDataArray || bakeMeta?.metadata?.image?.source?.data?.data;
          const addArr = bakeMeta?.additionalMeta?.image?.source?.data?.data;
          const bakeFps = bakeMeta?.fps || TARGET_FPS;
          let clipDurationSec = 0.5;
          if (metaArr && texH > 0) {
            const frames = Math.max(1, Math.round((metaArr[animIdx * 4 + 3] || 0) * texH));
            const timeScale = addArr ? addArr[animIdx * 4 + 1] || 1 : 1;
            clipDurationSec = Math.max(0.05, frames / (bakeFps * timeScale));
          }
          this._gpuEventTween = gsap.delayedCall(clipDurationSec, () => {
            this._gpuEventTween = null;
            if (this.currentAnimationIndex === animIdx) {
              onEvent({ type: 'finished', actionName });
            }
          });
        }
      }
    }
  }

  set position(p) {
    if (!this.isGPU) this.mesh.scene.position.copy(p);
    this._position.copy(p);
    if (this.raycastMesh) this.raycastMesh.position.copy(this._position);
  }
  get position() {
    return this.isGPU ? this._position : this.mesh.scene.position;
  }

  set scale(s) {
    if (!this.isGPU) this.mesh.scene.scale.copy(s);
    this._scale.copy(s);
    if (IS_EDITOR_MODE && this.raycastMesh) this.raycastMesh.scale.copy(s);
  }
  get scale() {
    return this.isGPU ? this._scale : this.mesh.scene.scale;
  }

  set rotation(r) {
    this._rotation.copy(r);
    if (!this.isGPU && !this.isVersion0) r.y += Math.PI;
    if (!this.isGPU) this.mesh.scene.rotation.copy(r);
    if (IS_EDITOR_MODE && this.raycastMesh) this.raycastMesh.rotation.copy(r);
  }
  get rotation() {
    return this._rotation;
  }

  set quaternion(q) {
    this.rotationY = Math.atan2(2 * (q.w * q.y + q.x * q.z), 1 - 2 * (q.y * q.y + q.z * q.z));
  }
  get quaternion() {
    return dummyQuat;
  }

  set animations(a) {
    this._animations = a;
  }
  get animations() {
    return this._animations;
  }

  set opacity(val) {
    this._opacity = val;
  }
  get opacity() {
    return this._opacity;
  }

  get rotationY() {
    return this._rotationY;
  }
  set rotationY(val) {
    this._rotationY = val;
  }

  set color(val) {
    if (!this.isGPU) {
      this.mesh.scene.traverse((obj) => {
        if (obj.isMesh) {
          if (Array.isArray(obj.material)) {
            obj.material.forEach((m) => m.color?.set(val));
          } else {
            obj.material.color?.set(val);
          }
        }
      });
    } else {
      this._color = val;
    }
  }
  get color() {
    return this.isGPU ? this._color : this.mesh.scene.children[0].material.color;
  }

  get faceIndex() {
    return this._faceIndex;
  }
  set faceIndex(val) {
    this._faceIndex = val;
  }
}

class AvatarManager extends Group {
  constructor() {
    super();
    this.currentAction = null;
    this.highq = new Group();
    this.gpuq = new Group();
    this.add(this.highq);
    this.add(this.gpuq);

    this.gpuqMeshes = {};
    this.gpuqMeshList = [];
    this.sortingBuckets = new Map();
    this.wrappers = [];

    this.preRenderEvent = this.preRender.bind(this);
    eventBus.on(Events.PRE_RENDER, this.preRenderEvent);
  }

  async init(url, opts = { gpu: false }) {
    let targetMesh;
    const baseUrl = normalizeBaseUrl(url);
    let cacheKey = url;

    if (opts.gpu === false) {
      const gltf = await assetLoader.loadVRM(baseUrl);
      if (opts.loadingCallback) opts.loadingCallback(gltf);
      const group = new Group();
      targetMesh = await gpuAvatarBuilder.getHigh(gltf, opts);
      group.add(targetMesh.scene);
      this.highq.add(group);
    } else {
      cacheKey = `${baseUrl}?gpu=true`;
      if (opts.plugins && opts.plugins.length > 0) {
        const pluginStr = this.getPluginString(opts.plugins);
        opts.pluginString = pluginStr;
        cacheKey += pluginStr;
      }

      if (assetLoader.isLocked(cacheKey)) {
        await assetLoader.awaitForUnlock(cacheKey);
      }

      if (this.gpuqMeshes[cacheKey] == null) {
        assetLoader.lock(cacheKey);
        try {
          const gltf = await assetLoader.loadVRMRaw(baseUrl, cacheKey);
          if (opts.loadingCallback) opts.loadingCallback(gltf);
          targetMesh = await gpuAvatarBuilder.get(gltf, cacheKey, baseUrl, opts);
          this.gpuq.add(targetMesh);
          this.gpuqMeshes[cacheKey] = targetMesh;
          this.gpuqMeshList.push(targetMesh);
          if (!this.sortingBuckets.has(cacheKey)) {
            this.sortingBuckets.set(cacheKey, []);
          }
        } finally {
          assetLoader.unlock(cacheKey);
        }
      } else {
        targetMesh = this.gpuqMeshes[cacheKey];
      }
    }

    targetMesh.name = cacheKey;
    return this.createWrapper(targetMesh, opts);
  }

  createWrapper(targetMesh, opts = {}) {
    const wrapper = new AvatarWrapper(targetMesh, opts);
    wrapper.animate('IDLE');
    if (opts.gpu === true) {
      this.wrappers.push(wrapper);
    }
    return wrapper;
  }

  remove(wrapper) {
    if (!wrapper) return;
    if (wrapper.parent) wrapper.parent.remove(wrapper);
    const idx = this.wrappers.indexOf(wrapper);
    if (idx !== -1) this.wrappers.splice(idx, 1);
  }

  preRender(_scene, camera) {
    for (const bucket of this.sortingBuckets.values()) {
      bucket.length = 0;
    }
    for (let i = 0; i < this.wrappers.length; i++) {
      const w = this.wrappers[i];
      if (!w.visible || !w.isGPU) continue;
      let bucket = this.sortingBuckets.get(w.vrmName);
      if (!bucket) {
        bucket = [];
        this.sortingBuckets.set(w.vrmName, bucket);
      }
      bucket.push(w);
    }

    for (let m = 0; m < this.gpuqMeshList.length; m++) {
      const meshGroup = this.gpuqMeshList[m];
      const bucket = this.sortingBuckets.get(meshGroup.name);
      if (bucket && bucket.length > 0) {
        meshGroup.instanceCount = bucket.length;
        meshGroup.visible = true;
        for (let i = 0; i < meshGroup.children.length; i++) {
          const child = meshGroup.children[i];
          const geo = child.geometry;
          if (geo.copyBuffer) {
            if (geo.bufferVersion !== geo.copyBuffer.bufferVersion) {
              geo.updateCopyBuffers(geo.copyBuffer);
            }
            geo.instanceCount = geo.copyBuffer.instanceCount;
            geo._closestInstance = geo.copyBuffer._closestInstance;
            child._closestDistance = geo.copyBuffer._closestDistance;
          } else {
            geo.sort(bucket, camera);
            geo.computeClosestDistance(camera);
            child._closestDistance = geo._closestDistance;
          }
        }
      } else {
        meshGroup.visible = false;
      }
    }
  }

  getPluginString(plugins) {
    if (!plugins || plugins.length === 0) return '';
    let str = '&';
    for (let i = 0; i < plugins.length; i++) {
      if (plugins[i] != null) str += `${plugins[i].name} `;
    }
    return str.trim();
  }
}

export const avatarManager = new AvatarManager();
