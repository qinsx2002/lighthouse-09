import {
  BufferAttribute,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Matrix4,
  Quaternion,
  Sphere,
  Vector3,
} from 'three/webgpu';
import { cameraManager } from '../engine/CameraManager.js';
import { renderer } from '../engine/Renderer.js';
import { radixSort } from './radixSort.js';

const FAR_DISTANCE = 1000000;
const GROW_STEP = 20;
const LOD_THRESHOLDS = [0, 150, 250];
const PROJ_EPSILON = 1e-6;

const tempPos = new Vector3();
const tempQuat = new Quaternion();
const tempScreenPos = new Vector3();
const unitScale = new Vector3(1, 1, 1);
const closestPos = new Vector3();
const tempCameraProj = new Matrix4();

function initReusableUpdateRange(attr) {
  attr._rangeObj = { start: 0, count: 0 };
  attr._rangeArr = [attr._rangeObj];
  attr.updateRanges = attr._rangeArr;
}

function setReusableUpdateCount(attr, count) {
  if (!attr._rangeObj) {
    initReusableUpdateRange(attr);
  }
  attr._rangeObj.count = count;
  attr.updateRanges = attr._rangeArr;
  attr.needsUpdate = true;
}

function compilePluginAttributes(plugins) {
  const compiled = [];
  if (!plugins || plugins.length === 0) return compiled;
  for (let p = 0; p < plugins.length; p++) {
    const plugin = plugins[p];
    if (!plugin?.attributes) continue;
    const keys = Object.keys(plugin.attributes);
    for (let k = 0; k < keys.length; k++) {
      const attrName = keys[k];
      compiled.push({
        attrName,
        length: plugin.attributes[attrName].length,
      });
    }
  }
  return compiled;
}

function matricesEqual(a, b) {
  for (let i = 0; i < 16; i++) {
    if (Math.abs(a[i] - b[i]) > PROJ_EPSILON) return false;
  }
  return true;
}

export class CustomInstancedGeometry extends InstancedBufferGeometry {
  constructor(baseGeometry, opts = {}) {
    super();

    this.oldLength = 0;
    this.radixmaxZ = -Infinity;
    this.radixminZ = Infinity;
    this.opts = opts;
    this.projMatrix = new Matrix4();
    this.isLOD = baseGeometry.lod != null;
    this.instanceCount = 0;
    if (this.isLOD) {
      this._lods = [];
    }

    this.isStatic = opts.isStatic ?? false;
    this._staticDirty = true;
    this._cachedInstancesLen = -1;
    this._cachedProjElements = new Float32Array(16);

    if (opts.boundingSphere == null) {
      baseGeometry.computeBoundingSphere();
    }
    if (opts.name) this.name = opts.name;
    if (opts.vrmName) this.vrmName = opts.vrmName;

    this.sphere = opts.boundingSphere ? opts.boundingSphere : baseGeometry.boundingSphere;
    this.transparencySorting = opts.transparencySorting === true;
    this.useUniqueFrustumTestFunction = null;
    this.tempCenter = this.sphere.center;
    this.tempRadius = this.sphere.radius;
    this.useNormal = Boolean(opts.useNormal);
    this.useGeometryColor = Boolean(opts.useGeometryColor);
    this.useInstancedColor = opts.color ?? false;
    this.useFrustumCulling = opts.useFrustumCulling ?? true;
    this.useSorting = opts.useSorting ?? true;
    this.useSkin = Boolean(opts.useSkin);
    this.vrmScale = Boolean(opts.vrmScale);
    this.sorter = opts.sorter ?? null;
    this.max = opts.max ?? 1;
    this.previousMax = this.max;
    this.tempSphere = new Sphere();
    this.INSTANCED = true;
    this.copyBuffer = opts.copyBuffer ?? null;
    this.scaleRatio = opts.scaleRatio ?? 1;

    this.visibleWrappers = [];
    this._compiledPlugins = compilePluginAttributes(opts.plugins);
    this._itemKeys = [];

    this.initializeBaseGeometry(baseGeometry);
    this._closestDistance = FAR_DISTANCE;
    this._closestPosition = new Vector3();
    this.baseGeometry = baseGeometry;
    this.computeBoundingSphere();
    this.originalSphere = new Sphere().copy(this.boundingSphere);
    this._wMatrix = new Matrix4();
    this._radixOptions = null;
    this.bufferVersion = 0;
  }

  markStaticDirty() {
    this._staticDirty = true;
  }

  setUniqueFrustumTest(fn) {
    if (fn != null) this.useFrustumCulling = true;
    this.useUniqueFrustumTestFunction = fn;
  }

  _resolveCameraProj(camera) {
    if (!camera) return null;
    if (camera.projScreenMatrix != null) {
      return camera.projScreenMatrix.elements;
    }
    tempCameraProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    return tempCameraProj.elements;
  }

  _canSkipStaticSort(instances, camera, forceAll) {
    if (!this.isStatic || forceAll || this._staticDirty || !camera) {
      return false;
    }
    if (instances.length !== this._cachedInstancesLen || renderer?.shadowMap.autoUpdate) {
      return false;
    }
    const camProj = this._resolveCameraProj(camera);
    if (!camProj) return false;
    return matricesEqual(camProj, this._cachedProjElements);
  }

  _isInstanceVisible(item, frustum, skipFrustum, uniquePassed) {
    if (skipFrustum) {
      return !item.dynamicShadow;
    }
    if (uniquePassed) {
      return true;
    }
    if (item.customFrustumTest != null) {
      return item.customFrustumTest(frustum);
    }
    let maxScale = this.vrmScale
      ? Math.max(item._scale.x, item._scale.y, item._scale.z)
      : Math.max(item.scale.x * this.scaleRatio, item.scale.y, item.scale.z);
    if (item.dynamicShadow) maxScale *= 2;
    this.sphere.radius = this.tempRadius * maxScale;
    this.tempSphere.copy(this.sphere);
    this.tempSphere.center.add(tempPos);
    return frustum.intersectsSphere(this.tempSphere);
  }

  _selectTargetGeo(distance) {
    if (this.isLOD && !renderer?.shadowMap.autoUpdate) {
      return this._lods[
        Math.min(this._lods.length - 1, this.findInterval(distance, LOD_THRESHOLDS))
      ];
    }
    return this;
  }

  _collectVisibleInstances(instances, frustum, camPos, forceAll) {
    let minDist = FAR_DISTANCE;
    const skipFrustum = Boolean(
      renderer?.shadowMap.autoUpdate || forceAll || !this.useFrustumCulling
    );
    const uniquePassed =
      this.useUniqueFrustumTestFunction != null
        ? this.useUniqueFrustumTestFunction(frustum)
        : false;

    this.radixminZ = Infinity;
    this.radixmaxZ = -Infinity;

    for (let i = 0; i < instances.length; i++) {
      const item = instances[i];
      if (item.updateFromSource != null) {
        item.updateFromSource();
      }
      if (item.visible === false || item.opacity === 0) {
        continue;
      }

      tempPos.copy(item.position);
      if (!this._isInstanceVisible(item, frustum, skipFrustum, uniquePassed)) {
        continue;
      }

      item._distance = tempPos.distanceTo(camPos);
      if (item._distance < minDist) {
        this.boundingSphere.center.copy(this.originalSphere.center).add(item.position);
        closestPos.copy(item.position);
        if (!this.vrmScale) {
          tempQuat.set(item.rotation[0], item.rotation[1], item.rotation[2], item.rotation[3]);
        }
        minDist = item._distance;
      }

      this.visibleWrappers.push(item);

      if (this.transparencySorting) {
        this.prepareForRadixSorting(item);
      } else {
        const targetGeo = this._selectTargetGeo(item._distance);
        this.updateAttribute(targetGeo, item, targetGeo.instanceCount);
        targetGeo.instanceCount++;
      }
    }
  }

  _sortAndPackTransparent() {
    const visible = this.visibleWrappers;
    if (visible.length === 0) return;

    if (visible.length > 1) {
      if (this._radixOptions == null || this.previousMax !== this.max) {
        this._radixOptions = {
          get: (item) => item.z,
          aux: new Array(this.max),
          reversed: true,
        };
      }
      this.previousMax = this.max;
      this.computeRadix(visible);
      radixSort(visible, this._radixOptions);
    }

    for (let i = 0; i < visible.length; i++) {
      const item = visible[i];
      const targetGeo = this._selectTargetGeo(item._distance);
      this.updateAttribute(targetGeo, item, targetGeo.instanceCount);
      targetGeo.instanceCount++;
    }
  }

  _markAttributesForUpload() {
    const lodCount = this.isLOD ? this._lods.length : 1;
    const itemKeys = this._itemKeys;

    for (let i = 0; i < lodCount; i++) {
      const geo = this.isLOD ? this._lods[i] : this;
      if (geo.instanceCount <= 0) continue;

      const offsetAttr = geo.attributes.offset;
      setReusableUpdateCount(offsetAttr, geo.instanceCount * offsetAttr.itemSize);

      for (let k = 0; k < itemKeys.length; k++) {
        const attr = geo.attributes[itemKeys[k]];
        setReusableUpdateCount(attr, geo.instanceCount * attr.itemSize);
      }
    }
  }

  sort(instances, camera = null, forceAll = false) {
    if (this._canSkipStaticSort(instances, camera, forceAll)) {
      return;
    }

    this.grow(instances.length);
    this.oldLength = instances.length;
    this.visibleWrappers.length = 0;

    const frustum = camera?.frustum ? camera.frustum : cameraManager.frustum;
    const camPos = camera ? camera.position : cameraManager.current.position;

    if (this.sorter != null) {
      this.sorter.sort(this, instances, frustum, camPos);
      return;
    }

    this.instanceCount = 0;
    if (this.isLOD) {
      for (let i = 0; i < this._lods.length; i++) {
        this._lods[i].instanceCount = 0;
      }
    }
    if (this.vrmScale) {
      tempQuat.identity();
    }

    this._collectVisibleInstances(instances, frustum, camPos, forceAll);
    if (this.transparencySorting) {
      this._sortAndPackTransparent();
    }
    this._markAttributesForUpload();

    if (this.copyBuffer == null && camera) {
      const camProj = this._resolveCameraProj(camera);
      if (camProj) {
        this.projMatrix.fromArray(camProj);
        if (this.isStatic) {
          this._cachedProjElements.set(camProj);
          this._cachedInstancesLen = instances.length;
          this._staticDirty = false;
        }
      }
      this._wMatrix.compose(closestPos, tempQuat, unitScale);
      this.computeClosestDistance(camera);
    }
  }

  updateNonSorted(instance) {
    this.updateAttribute(this, instance, instance.id);
  }

  rangeNonSorted(instances) {
    this.instanceCount = instances.length;
    if (this.instanceCount <= 0) return;

    const offsetAttr = this.attributes.offset;
    setReusableUpdateCount(offsetAttr, this.instanceCount * offsetAttr.itemSize);
    const itemKeys = this._itemKeys;
    for (let k = 0; k < itemKeys.length; k++) {
      const attr = this.attributes[itemKeys[k]];
      setReusableUpdateCount(attr, this.instanceCount * attr.itemSize);
    }
  }

  updateAttribute(geo, instance, idx) {
    const i2 = idx * 2;
    const i3 = idx * 3;
    const i4 = idx * 4;
    const attrs = geo.attributes;

    if (this.vrmScale) {
      const arr = attrs.offset.array;
      arr[i4] = instance.position.x;
      arr[i4 + 1] = instance.position.y;
      arr[i4 + 2] = instance.position.z;
      arr[i4 + 3] = instance._scale.x;
    } else {
      const offArr = attrs.offset.array;
      offArr[i3] = instance.position.x;
      offArr[i3 + 1] = instance.position.y;
      offArr[i3 + 2] = instance.position.z;
      const sclArr = attrs.scale.array;
      sclArr[i3] = instance.scale.x * this.scaleRatio;
      sclArr[i3 + 1] = instance.scale.y;
      sclArr[i3 + 2] = instance.scale.z;
    }

    if (this.opts.rotationY === true) {
      const rotArr = attrs.rotationY.array;
      if (this.vrmScale && this.opts.opacity) {
        rotArr[i2] = instance.rotationY;
        rotArr[i2 + 1] = instance.opacity;
      } else {
        rotArr[idx] = instance.rotationY;
      }
    }

    if (this.opts.rotation === true) {
      const rotArr = attrs.rotation.array;
      rotArr[i4] = instance.rotation[0];
      rotArr[i4 + 1] = instance.rotation[1];
      rotArr[i4 + 2] = instance.rotation[2];
      rotArr[i4 + 3] = instance.rotation[3];
    }

    if (this.useInstancedColor) {
      const colArr = attrs.icolor.array;
      colArr[i3] = instance.color[0];
      colArr[i3 + 1] = instance.color[1];
      colArr[i3 + 2] = instance.color[2];
    }

    if (this.opts.atlas) {
      const atlasArr = attrs.atlas.array;
      atlasArr[i4] = instance.atlas.x;
      atlasArr[i4 + 1] = instance.atlas.y;
      atlasArr[i4 + 2] = instance.atlas.z;
      atlasArr[i4 + 3] = instance.atlas.w;
    }

    if (this.opts.animations) {
      const animArr = attrs.animations.array;
      animArr[i4] = instance.animations[0];
      animArr[i4 + 1] = instance.animations[1];
      animArr[i4 + 2] = instance.animations[2];
      animArr[i4 + 3] = instance.animations[3];
    }

    if (this.opts.randomID) {
      attrs.randomID.array[idx] = instance.randomID;
    }

    if (this.opts.opacity && !this.vrmScale) {
      attrs.aOpacity.array[idx] = instance.opacity;
    }

    const compiled = this._compiledPlugins;
    for (let p = 0; p < compiled.length; p++) {
      const { attrName, length } = compiled[p];
      const targetArr = attrs[attrName].array;
      if (length === 1) {
        targetArr[idx] = instance[attrName];
      } else {
        const val = instance[attrName];
        const base = idx * length;
        for (let c = 0; c < length; c++) {
          targetArr[base + c] = val[c];
        }
      }
    }
  }

  computeClosestDistance() {
    tempScreenPos.copy(this.originalSphere.center);
    tempScreenPos.applyMatrix4(this._wMatrix);
    tempScreenPos.applyMatrix4(this.projMatrix);
    this._closestDistance = tempScreenPos.z;
  }

  closestMultiple(count) {
    return count + (GROW_STEP - (count % GROW_STEP));
  }

  updateCopyBuffers() {
    if (this.copyBuffer != null && this.bufferVersion !== this.copyBuffer.bufferVersion) {
      this.attributes.offset = this.copyBuffer.attributes.offset;
      for (let k = 0; k < this._itemKeys.length; k++) {
        const key = this._itemKeys[k];
        this.attributes[key] = this.copyBuffer.attributes[key];
      }
      this.bufferVersion = this.copyBuffer.bufferVersion;
    }
  }

  grow(targetLength) {
    if (this.copyBuffer != null || targetLength <= this.max) return;

    this.max = this.closestMultiple(targetLength);
    const lodCount = this.isLOD ? this._lods.length : 1;
    for (let i = 0; i < lodCount; i++) {
      const geo = this.isLOD ? this._lods[i] : this;
      for (const attrName in geo.attributes) {
        const oldAttr = geo.attributes[attrName];
        if (oldAttr instanceof InstancedBufferAttribute) {
          const nextArr = new oldAttr.array.constructor(this.max * oldAttr.itemSize);
          nextArr.set(oldAttr.array);
          const nextAttr = new InstancedBufferAttribute(nextArr, oldAttr.itemSize, oldAttr.normalized);
          nextAttr.setUsage(DynamicDrawUsage);
          initReusableUpdateRange(nextAttr);
          geo.attributes[attrName] = nextAttr;
          geo.attributes[attrName].needsUpdate = true;
        }
      }
    }
    this.bufferVersion = (this.bufferVersion ?? 0) + 1;
  }

  assemble(instances) {
    if (instances.length > this.max) {
      this.grow(instances.length);
      for (let i = 0; i < instances.length; i++) {
        this.updateAttribute(this, instances[i], instances[i].id);
      }
    }
  }

  initializeBaseGeometry(baseGeo) {
    if (this.opts.boundingSphere == null) {
      baseGeo.computeBoundingSphere();
    }
    this.sphere = this.opts.boundingSphere ? this.opts.boundingSphere : baseGeo.boundingSphere;
    this.tempRadius = this.sphere.radius;

    const lodCount = this.isLOD ? baseGeo.lod.length + 1 : 1;
    for (let i = 0; i < lodCount; i++) {
      const target = this.isLOD ? (i === 0 ? this : new InstancedBufferGeometry()) : this;
      const src = this.isLOD ? (i === 0 ? baseGeo : baseGeo.lod[i - 1]) : baseGeo;

      if (src.index) target.setIndex(new BufferAttribute(src.index.array, 1));
      if (src.attributes.position) target.setAttribute('position', new BufferAttribute(src.attributes.position.array, 3));
      if (baseGeo.attributes.color && this.useGeometryColor) {
        target.setAttribute('color', new BufferAttribute(baseGeo.attributes.color.array, 3));
      }
      if (src.attributes.normal && this.useNormal) {
        target.setAttribute('normal', new BufferAttribute(src.attributes.normal.array, 3));
      }
      if (src.attributes.uv) target.setAttribute('uv', new BufferAttribute(src.attributes.uv.array, 2));
      if (src.attributes.uv1) target.setAttribute('uv1', new BufferAttribute(src.attributes.uv1.array, 2));

      if (src.customAttributes && src.customAttributes.length > 0) {
        src.customAttributes.forEach((attr) => {
          target.setAttribute(attr.name, new BufferAttribute(attr.content.array, attr.content.itemSize));
        });
      }
      if (src.attributes.skinWeight && this.useSkin) target.attributes.skinWeight = src.attributes.skinWeight;
      if (src.attributes.skinIndex && this.useSkin) target.attributes.skinIndex = src.attributes.skinIndex;

      target.items = {};
      if (this.useInstancedColor) {
        target.items.icolor = { name: 'icolor', array: [], length: 3 };
      }
      if (this.opts.plugins && this.opts.plugins.length > 0) {
        for (const plugin of this.opts.plugins) {
          if (!plugin.attributes) continue;
          for (const attrName in plugin.attributes) {
            target.items[attrName] = { ...plugin.attributes[attrName], array: [] };
          }
        }
      }
      if (!this.vrmScale && this.opts.scale) {
        target.items.scale = { name: 'scale', array: [], length: 3 };
      }
      if (this.opts.rotation === true) {
        target.items.rotation = { name: 'rotation', array: [], length: 4 };
      }
      if (this.opts.rotationY === true) {
        target.items.rotationY = {
          name: 'rotationY',
          array: [],
          length: this.vrmScale && this.opts.opacity ? 2 : 1,
        };
      }
      if (this.opts.atlas) {
        target.items.atlas = { name: 'atlas', length: 4 };
        target.textureID = this.opts.textureID;
      }
      if (this.opts.opacity === true && !this.vrmScale) {
        target.items.aOpacity = { name: 'aOpacity', length: 1 };
      }
      if (this.opts.animations) {
        target.items.animations = { name: 'animations', length: 4 };
      }
      if (this.opts.randomID) {
        target.items.randomID = { name: 'randomID', length: 1 };
      }

      const offsetSize = this.vrmScale ? 4 : 3;
      if (target.copyBuffer != null) {
        target.attributes.offset = target.copyBuffer.attributes.offset;
        for (const key in target.items) {
          target.attributes[key] = target.copyBuffer.attributes[key];
        }
      } else {
        const offsetAttr = new InstancedBufferAttribute(
          new Float32Array(offsetSize * this.max),
          offsetSize,
          false,
          1
        );
        offsetAttr.setUsage(DynamicDrawUsage);
        initReusableUpdateRange(offsetAttr);
        target.setAttribute('offset', offsetAttr);

        for (const key in target.items) {
          const TypedArr = target.items[key].type || Float32Array;
          const attr = new InstancedBufferAttribute(
            new TypedArr(target.items[key].length * this.max),
            target.items[key].length,
            false,
            1
          );
          attr.setUsage(DynamicDrawUsage);
          initReusableUpdateRange(attr);
          target.setAttribute(key, attr);
        }
      }

      if (i === 0) {
        this._itemKeys = Object.keys(target.items);
      }
      if (this.isLOD) {
        this._lods.push(target);
      }
    }
  }

  prepareForRadixSorting({ _distance }) {
    if (_distance > this.radixmaxZ) this.radixmaxZ = _distance;
    if (_distance < this.radixminZ) this.radixminZ = _distance;
  }

  computeRadix(list) {
    const span = this.radixmaxZ - this.radixminZ || 1;
    const scale = (2 ** 32 - 1) / span;
    for (let i = 0; i < list.length; i++) {
      const item = list[i];
      item.z = (item._distance - this.radixminZ) * scale;
    }
  }

  findInterval(value, thresholds) {
    for (let i = 1; i < thresholds.length; i++) {
      if (value < thresholds[i]) return i - 1;
    }
    return thresholds.length - 1;
  }
}
