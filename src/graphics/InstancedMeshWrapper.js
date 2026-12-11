import { eventBus, Events } from '../config/events.js';
import { cameraManager } from '../engine/CameraManager.js';
import { PipelineMesh } from './PipelineMesh.js';
import { InstanceProxy } from './InstanceProxy.js';

export class InstancedMeshWrapper extends PipelineMesh {
  constructor(geometry, material, options = {}) {
    super(geometry, material, options);

    if (options.plugins != null) {
      this.plugins = options.plugins;
    }
    this.baseGeometry = geometry;
    if (options.type != null) {
      this.instanceType = options.type;
    }

    this.matrixAutoUpdate = false;
    this.matrixWorldAutoUpdate = false;
    this.frustumCulled = false;

    this.count = -1;
    this.instances = [];
    this.instancesCount = 0;
    this.usedIndexes = [];
    this.nonUsedIndexes = [];
    this.wrapperFlagUpdates = [];
    this.updateEvent = null;

    this.addEvents();
  }

  sort(camera) {
    if (this.instances.length === 0) {
      this.geometry.instanceCount = 0;
      this.visible = false;
      return;
    }

    if (this.geometry.useUniqueFrustumTestFunction != null) {
      const frustum = camera?.frustum ? camera.frustum : cameraManager.frustum;
      if (!this.geometry.useUniqueFrustumTestFunction(frustum)) {
        this.geometry.instanceCount = 0;
        this.visible = false;
        return;
      }
    }

    if (this.geometry.copyBuffer) {
      if (this.geometry.bufferVersion !== this.geometry.copyBuffer.bufferVersion) {
        this.geometry.updateCopyBuffers(this.geometry.copyBuffer);
      }
      this.geometry.instanceCount = this.geometry.copyBuffer.instanceCount;
      this.geometry.projMatrix = this.geometry.copyBuffer.projMatrix;
      this.geometry._wMatrix = this.geometry.copyBuffer._wMatrix;
      this.geometry.computeClosestDistance(camera);

      if (this.geometry._lods) {
        for (let i = 1; i < this.geometry._lods.length; i++) {
          this.geometry._lods[i].instanceCount = this.geometry.copyBuffer._lods[i].instanceCount;
          this.geometry._lods[i]._closestDistance = this.geometry.copyBuffer._lods[i]._closestDistance;
        }
      }
    } else if (this.geometry.useSorting) {
      this.geometry.sort(this.instances, camera);
      this.geometry.computeClosestDistance(camera);
    } else if (this.instancesCount !== this.instances.length) {
      this.geometry.assemble(this.instances);
      this.instancesCount = this.instances.length;
    }

    if (!this.geometry.useSorting) {
      for (let i = 0; i < this.wrapperFlagUpdates.length; i++) {
        this.geometry.updateNonSorted(this.wrapperFlagUpdates[i]);
      }
      this.wrapperFlagUpdates.length = 0;
      this.geometry.rangeNonSorted(this.instances);
    }

    if (this.geometry.instanceCount === 0) {
      this.visible = false;
      if (this.geometry._lods) {
        for (let i = 0; i < this.geometry._lods.length; i++) {
          this.visible = this.visible || this.geometry._lods[i].instanceCount > 0;
        }
      }
    } else {
      this.visible = true;
      this._closestDistance = this.geometry._closestDistance;
    }
  }

  add(opts) {
    if (this.geometry == null) return null;
    this.count++;
    let id = this.count;
    if (!this.geometry.useSorting) {
      if (this.nonUsedIndexes.length > 0) {
        id = this.nonUsedIndexes.shift();
      }
      this.usedIndexes.push(id);
    }

    const config = opts || {};
    if (this.plugins != null) {
      config.plugins = this.plugins;
    }

    const proxy = new InstanceProxy(this, this.geometry, id, config);
    this.instances.push(proxy);
    this.geometry.markStaticDirty?.();
    if (!this.geometry.useSorting) {
      this.wrapperFlagUpdates.push(proxy);
    }
    return proxy;
  }

  wrapperUpdate(proxy) {
    this.geometry?.markStaticDirty?.();
    this.wrapperFlagUpdates.push(proxy);
  }

  remove(proxy) {
    if (this.geometry == null) return;
    this.geometry.markStaticDirty?.();
    if (!this.geometry.useSorting) {
      const usedIdx = this.usedIndexes.indexOf(proxy.id);
      if (usedIdx !== -1) this.usedIndexes.splice(usedIdx, 1);
      this.nonUsedIndexes.push(proxy.id);
    }
    const idx = this.instances.indexOf(proxy);
    if (idx !== -1) {
      this.instances.splice(idx, 1);
    }
  }

  _update(scene, camera, force = false) {
    let root = this;
    while (root.parent !== null) {
      root = root.parent;
    }
    if (root === scene) {
      this.sort(camera, force);
    }
  }

  addEvents() {
    if (this.updateEvent == null) {
      this.updateEvent = this._update.bind(this);
      eventBus.on(Events.PRE_RENDER, this.updateEvent);
    }
  }

  removeEvents() {
    if (this.updateEvent != null) {
      eventBus.off(Events.PRE_RENDER, this.updateEvent);
      this.updateEvent = null;
    }
  }

  dispose() {
    this.removeEvents();
    super.dispose();
  }

  reset() {
    const copy = this.instances.slice();
    for (let i = 0; i < copy.length; i++) {
      this.remove(copy[i]);
    }
    this.count = -1;
    this.instancesCount = 0;
    this.usedIndexes.length = 0;
    this.nonUsedIndexes.length = 0;
    this.wrapperFlagUpdates.length = 0;
    this.geometry?.markStaticDirty?.();
  }
}
