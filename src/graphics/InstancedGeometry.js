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
import { runtimeFlags } from '../config/env.js';
import { cameraManager } from '../engine/CameraManager.js';
import { renderer } from '../engine/Renderer.js';

const POWER = 3;
const BIT_MAX = 32;
const BIN_BITS = 1 << POWER;
const BIN_SIZE = 1 << BIN_BITS;
const BIN_MASK = BIN_SIZE - 1;
const PASSES = BIT_MAX / BIN_BITS;
const bins = new Array(PASSES);
const binBuffer = new ArrayBuffer((PASSES + 1) * BIN_SIZE * 4);
{
  let offset = 0;
  for (let i = 0; i < PASSES + 1; i++) {
    bins[i] = new Uint32Array(binBuffer, offset, BIN_SIZE);
    offset += BIN_SIZE * 4;
  }
}

const identityGet = (v) => v;

function radixSort(arr, options = {}) {
  const len = arr.length;
  const aux = options.aux || new arr.constructor(len);
  const get = options.get || identityGet;
  const buffers = [arr, aux];

  let compare;
  let accumulate;
  let recurse;

  if (options.reversed) {
    compare = (a, b) => a < b;
    accumulate = (bin) => {
      for (let i = BIN_SIZE - 2; i >= 0; i--) bin[i] += bin[i + 1];
    };
    recurse = (bin, depth, start) => {
      let prev = 0;
      for (let i = BIN_MASK; i >= 0; i--) {
        const cur = bin[i];
        const count = cur - prev;
        if (count !== 0) {
          if (count > 32) sortPass(depth + 1, start + prev, count);
          else insertionSort(depth + 1, start + prev, count);
          prev = cur;
        }
      }
    };
  } else {
    compare = (a, b) => a > b;
    accumulate = (bin) => {
      for (let i = 1; i < BIN_SIZE; i++) bin[i] += bin[i - 1];
    };
    recurse = (bin, depth, start) => {
      let prev = 0;
      for (let i = 0; i < BIN_SIZE; i++) {
        const cur = bin[i];
        const count = cur - prev;
        if (count !== 0) {
          if (count > 32) sortPass(depth + 1, start + prev, count);
          else insertionSort(depth + 1, start + prev, count);
          prev = cur;
        }
      }
    };
  }

  function insertionSort(depth, start, count) {
    const src = buffers[depth & 1];
    const dst = buffers[(depth + 1) & 1];
    for (let i = start + 1; i < start + count; i++) {
      const item = src[i];
      const key = get(item) >>> 0;
      let j = i;
      while (j > start && compare(get(src[j - 1]) >>> 0, key)) {
        src[j] = src[--j];
      }
      src[j] = item;
    }
    if ((depth & 1) === 1) {
      for (let i = start; i < start + count; i++) dst[i] = src[i];
    }
  }

  function sortPass(depth, start, count) {
    const src = buffers[depth & 1];
    const dst = buffers[(depth + 1) & 1];
    const shift = (3 - depth) << POWER;
    const end = start + count;
    const curBin = bins[depth];
    const nextBin = bins[depth + 1];

    nextBin.fill(0);
    for (let i = start; i < end; i++) {
      nextBin[(get(src[i]) >>> shift) & BIN_MASK]++;
    }
    accumulate(nextBin);
    curBin.set(nextBin);

    for (let i = end - 1; i >= start; i--) {
      dst[start + --nextBin[(get(src[i]) >>> shift) & BIN_MASK]] = src[i];
    }

    if (depth !== PASSES - 1) {
      recurse(curBin, depth, start);
    }
  }

  sortPass(0, 0, len);
}

const FAR_DISTANCE = 1000000;
const GROW_STEP = 20;
const LOD_THRESHOLDS = [0, 150, 250];
const tempPos = new Vector3();
const tempQuat = new Quaternion();
const tempScreenPos = new Vector3();
const unitScale = new Vector3(1, 1, 1);
const closestPos = new Vector3();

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

  setUniqueFrustumTest(fn) {
    if (fn != null) this.useFrustumCulling = true;
    this.useUniqueFrustumTestFunction = fn;
  }

  sort(instances, camera = null, forceAll = false) {
    this.grow(instances.length);
    this.oldLength = instances.length;

    let minDist = FAR_DISTANCE;
    this.visibleWrappers = [];
    const frustum = camera?.frustum ? camera.frustum : cameraManager.frustum;
    const camPos = camera ? camera.position : cameraManager.current.position;

    if (this.sorter != null) {
      this.sorter.sort(this, instances, frustum, camPos);
      return;
    }

    this.instanceCount = 0;
    if (this.isLOD) {
      this._lods.forEach((lod) => (lod.instanceCount = 0));
    }
    if (this.vrmScale) {
      tempQuat.identity();
    }

    let uniquePassed = false;
    if (this.useUniqueFrustumTestFunction != null) {
      uniquePassed = this.useUniqueFrustumTestFunction(frustum);
    }

    this.radixminZ = Infinity;
    this.radixmaxZ = -Infinity;

    for (let i = 0; i < instances.length; i++) {
      let visible = runtimeFlags.isFocused;
      const item = instances[i];

      if (item.updateFromSource != null) {
        item.updateFromSource();
      }

      if (!this.useFrustumCulling || uniquePassed) {
        visible = true;
      } else if (item.visible === false || item.opacity === 0) {
        continue;
      }

      if (renderer?.shadowMap.autoUpdate || forceAll || !this.useFrustumCulling) {
        if (item.dynamicShadow) continue;
        visible = true;
      } else {
        tempPos.copy(item.position);
        let maxScale = this.vrmScale
          ? Math.max(item._scale.x, item._scale.y, item._scale.z)
          : Math.max(item.scale.x * this.scaleRatio, item.scale.y, item.scale.z);
        if (item.dynamicShadow) maxScale *= 2;

        if (item.customFrustumTest != null) {
          visible = item.customFrustumTest(frustum);
        } else {
          this.sphere.radius = this.tempRadius * maxScale;
          this.tempSphere.copy(this.sphere);
          this.tempSphere.center.add(tempPos);
          visible = frustum.intersectsSphere(this.tempSphere);
        }
      }

      if (visible) {
        item._distance = tempPos.distanceTo(camPos);
        if (item._distance < minDist) {
          this.boundingSphere.center.copy(this.originalSphere.center).add(item.position);
          closestPos.copy(item.position);
          if (!this.vrmScale) {
            tempQuat.set(item.rotation[0], item.rotation[1], item.rotation[2], item.rotation[3]);
          }
        }
        minDist = Math.min(minDist, item._distance);
        this.visibleWrappers.push(item);

        if (this.transparencySorting) {
          this.prepareForRadixSorting(item);
        } else {
          let targetGeo = this;
          if (this.isLOD && !renderer?.shadowMap.autoUpdate) {
            targetGeo =
              this._lods[Math.min(this._lods.length - 1, this.findInterval(item._distance, LOD_THRESHOLDS))];
          }
          this.updateAttribute(targetGeo, item, targetGeo.instanceCount);
          targetGeo.instanceCount++;
        }
      }
    }

    if (this.transparencySorting && this.visibleWrappers.length > 0) {
      if (this.visibleWrappers.length > 1) {
        if (this._radixOptions == null || this.previousMax !== this.max) {
          this._radixOptions = {
            get: (item) => item.z,
            aux: new Array(this.max),
            reversed: true,
          };
        }
        this.previousMax = this.max;
        this.computeRadix(this.visibleWrappers);
        radixSort(this.visibleWrappers, this._radixOptions);
      }

      for (let i = 0; i < this.visibleWrappers.length; i++) {
        const item = this.visibleWrappers[i];
        let targetGeo = this;
        if (this.isLOD && !renderer?.shadowMap.autoUpdate) {
          targetGeo =
            this._lods[Math.min(this._lods.length - 1, this.findInterval(item._distance, LOD_THRESHOLDS))];
        }
        this.updateAttribute(targetGeo, item, targetGeo.instanceCount);
        targetGeo.instanceCount++;
      }
    }

    const lodCount = this.isLOD ? this._lods.length : 1;
    for (let i = 0; i < lodCount; i++) {
      const geo = this.isLOD ? this._lods[i] : this;
      if (geo.instanceCount > 0) {
        geo.attributes.offset.updateRanges = [
          { start: 0, count: geo.instanceCount * geo.attributes.offset.itemSize },
        ];
        geo.attributes.offset.needsUpdate = true;
        for (const key in this.items) {
          geo.attributes[key].updateRanges = [
            { start: 0, count: geo.instanceCount * geo.attributes[key].itemSize },
          ];
          geo.attributes[key].needsUpdate = true;
        }
      }
    }

    if (this.copyBuffer == null && camera) {
      if (camera.projScreenMatrix != null) {
        this.projMatrix.copy(camera.projScreenMatrix);
      } else {
        this.projMatrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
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
    if (this.instanceCount > 0) {
      this.attributes.offset.updateRanges = [
        { start: 0, count: this.instanceCount * this.attributes.offset.itemSize },
      ];
      this.attributes.offset.needsUpdate = true;
      for (const key in this.items) {
        this.attributes[key].updateRanges = [
          { start: 0, count: this.instanceCount * this.attributes[key].itemSize },
        ];
        this.attributes[key].needsUpdate = true;
      }
    }
  }

  updateAttribute(geo, instance, idx) {
    const i2 = idx * 2;
    const i3 = idx * 3;
    const i4 = idx * 4;

    if (this.vrmScale) {
      geo.attributes.offset.array[i4] = instance.position.x;
      geo.attributes.offset.array[i4 + 1] = instance.position.y;
      geo.attributes.offset.array[i4 + 2] = instance.position.z;
      geo.attributes.offset.array[i4 + 3] = instance._scale.x;
    } else {
      geo.attributes.offset.array[i3] = instance.position.x;
      geo.attributes.offset.array[i3 + 1] = instance.position.y;
      geo.attributes.offset.array[i3 + 2] = instance.position.z;
      geo.attributes.scale.array[i3] = instance.scale.x * this.scaleRatio;
      geo.attributes.scale.array[i3 + 1] = instance.scale.y;
      geo.attributes.scale.array[i3 + 2] = instance.scale.z;
    }

    if (this.opts.rotationY === true) {
      if (this.vrmScale && this.opts.opacity) {
        geo.attributes.rotationY.array[i2] = instance.rotationY;
        geo.attributes.rotationY.array[i2 + 1] = instance.opacity;
      } else {
        geo.attributes.rotationY.array[idx] = instance.rotationY;
      }
    }

    if (this.opts.rotation === true) {
      geo.attributes.rotation.array[i4] = instance.rotation[0];
      geo.attributes.rotation.array[i4 + 1] = instance.rotation[1];
      geo.attributes.rotation.array[i4 + 2] = instance.rotation[2];
      geo.attributes.rotation.array[i4 + 3] = instance.rotation[3];
    }

    if (this.useInstancedColor) {
      geo.attributes.icolor.array[i3] = instance.color[0];
      geo.attributes.icolor.array[i3 + 1] = instance.color[1];
      geo.attributes.icolor.array[i3 + 2] = instance.color[2];
    }

    if (this.opts.atlas) {
      geo.attributes.atlas.array[i4] = instance.atlas.x;
      geo.attributes.atlas.array[i4 + 1] = instance.atlas.y;
      geo.attributes.atlas.array[i4 + 2] = instance.atlas.z;
      geo.attributes.atlas.array[i4 + 3] = instance.atlas.w;
    }

    if (this.opts.animations) {
      geo.attributes.animations.array[i4] = instance.animations[0];
      geo.attributes.animations.array[i4 + 1] = instance.animations[1];
      geo.attributes.animations.array[i4 + 2] = instance.animations[2];
      geo.attributes.animations.array[i4 + 3] = instance.animations[3];
    }

    if (this.opts.randomID) {
      geo.attributes.randomID.array[idx] = instance.randomID;
    }

    if (this.opts.opacity && !this.vrmScale) {
      geo.attributes.aOpacity.array[idx] = instance.opacity;
    }

    if (this.opts.plugins && this.opts.plugins.length > 0) {
      for (let p = 0; p < this.opts.plugins.length; p++) {
        const plugin = this.opts.plugins[p];
        if (!plugin.attributes) continue;
        for (const attrName of Object.keys(plugin.attributes)) {
          const def = plugin.attributes[attrName];
          if (def.length === 1) {
            geo.attributes[attrName].array[idx] = instance[attrName];
          } else {
            for (let c = 0; c < def.length; c++) {
              geo.attributes[attrName].array[idx * def.length + c] = instance[attrName][c];
            }
          }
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
      for (const key in this.items) {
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
        target.setAttribute(
          'offset',
          new InstancedBufferAttribute(new Float32Array(offsetSize * this.max), offsetSize, false, 1)
        );
        target.attributes.offset.setUsage(DynamicDrawUsage);
        for (const key in target.items) {
          const TypedArr = target.items[key].type || Float32Array;
          target.setAttribute(
            key,
            new InstancedBufferAttribute(
              new TypedArr(target.items[key].length * this.max),
              target.items[key].length,
              false,
              1
            )
          );
          target.attributes[key].setUsage(DynamicDrawUsage);
        }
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
