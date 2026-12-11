import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  Object3D,
} from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  MeshBVH,
  MeshBVHHelper,
  acceleratedRaycast,
  computeBoundsTree,
  disposeBoundsTree,
} from 'three-mesh-bvh';
import { IS_DEBUG_COLLISION, IS_EDITOR_MODE } from '../config/env.js';
import { mainScene } from './MainScene.js';

Mesh.prototype.raycast = acceleratedRaycast;
BufferGeometry.prototype.computeBoundsTree = computeBoundsTree;
BufferGeometry.prototype.disposeBoundsTree = disposeBoundsTree;

const tempTransform = new Object3D();
const raycastBoxMaterial = new MeshBasicMaterial({
  color: 0xff0000,
  wireframe: true,
});

const BVH_DEBUG_OPTIONS = {
  visualizeDepth: 10,
};

const BAKED_BVH_MAGIC = 0x31485642; // 'BVH1'
const BAKED_BVH_BIN_URL = '/baked/world-collision.bvh.bin';

export function unpackCollisionBinary(arrayBuffer) {
  const view = new DataView(arrayBuffer);
  const magic = view.getUint32(0, true);
  if (magic !== BAKED_BVH_MAGIC) {
    throw new Error(`[CollisionManager] Invalid baked BVH magic: 0x${magic.toString(16)}`);
  }

  const bvhVersion = view.getUint32(4, true);
  const posCount = view.getUint32(8, true);
  const idxCount = view.getUint32(12, true);
  const rootCount = view.getUint32(16, true);

  const rootByteLengths = new Array(rootCount);
  let headerOffset = 20;
  for (let i = 0; i < rootCount; i++) {
    rootByteLengths[i] = view.getUint32(headerOffset, true);
    headerOffset += 4;
  }

  let cursor = headerOffset;
  const posBytes = posCount * 4;
  const positionArray = new Float32Array(arrayBuffer.slice(cursor, cursor + posBytes));
  cursor += posBytes;

  const idxBytes = idxCount * 4;
  const indexArray = new Uint32Array(arrayBuffer.slice(cursor, cursor + idxBytes));
  cursor += idxBytes;

  const roots = new Array(rootCount);
  for (let i = 0; i < rootCount; i++) {
    const len = rootByteLengths[i];
    roots[i] = arrayBuffer.slice(cursor, cursor + len);
    cursor += len;
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positionArray, 3));
  geometry.setIndex(new BufferAttribute(indexArray, 1));
  geometry.boundsTree = MeshBVH.deserialize(
    { version: bvhVersion, roots, index: indexArray },
    geometry,
    { setIndex: true }
  );

  return geometry;
}

class CollisionManager {
  constructor() {
    this.raycastScene = new Group();
    this.map = {};
    this.currentGeometry = new BufferGeometry();
    this.geometry = null;
    this.collider = null;
    this._bakedBuffer = null;
    this._bakedPromise = null;
  }

  async preloadBaked() {
    if (IS_EDITOR_MODE) return null;
    if (this._bakedPromise == null) {
      this._bakedPromise = fetch(BAKED_BVH_BIN_URL)
        .then((res) => {
          if (!res.ok) {
            throw new Error(`HTTP ${res.status} fetching ${BAKED_BVH_BIN_URL}`);
          }
          return res.arrayBuffer();
        })
        .then((buf) => {
          this._bakedBuffer = buf;
          return buf;
        })
        .catch((err) => {
          console.warn('[CollisionManager] Prebaked BVH unavailable, will build at runtime:', err);
          return null;
        });
    }
    return this._bakedPromise;
  }

  add(geometry, transform = {}) {
    const pos = transform.position || { x: 0, y: 0, z: 0 };
    const rot = transform.rotation || { x: 0, y: 0, z: 0 };
    const scl = transform.scale || { x: 1, y: 1, z: 1 };

    tempTransform.position.set(pos.x, pos.y, pos.z);
    tempTransform.rotation.set(rot.x, rot.y, rot.z);
    tempTransform.scale.set(scl.x, scl.y, scl.z);
    tempTransform.updateMatrixWorld();
    tempTransform.updateMatrix();

    geometry.applyMatrix4(tempTransform.matrixWorld);
    this.map[geometry.uuid] = geometry;
  }

  remove(geometry) {
    delete this.map[geometry.uuid];
  }

  addRaycastMesh(geometry, transform = {}, owner) {
    if (transform.position === undefined) transform.position = { x: 0, y: 0, z: 0 };
    if (transform.rotation === undefined) transform.rotation = { x: 0, y: 0, z: 0 };
    if (transform.scale === undefined) transform.scale = { x: 1, y: 1, z: 1 };

    const mesh = new Mesh(geometry, raycastBoxMaterial.clone());
    mesh.position.set(transform.position.x, transform.position.y, transform.position.z);
    mesh.rotation.set(transform.rotation.x, transform.rotation.y, transform.rotation.z);
    mesh.scale.set(transform.scale.x, transform.scale.y, transform.scale.z);
    mesh.renderOrder = Infinity;
    mesh.rotation.order = 'YXZ';
    mesh.visible = false;
    mesh.object = owner;

    this.raycastScene.add(mesh);
    return mesh;
  }

  removeRaycastMesh(mesh) {
    this.raycastScene.remove(mesh);
  }

  compile() {
    if (!IS_EDITOR_MODE && this._bakedBuffer != null) {
      try {
        this.geometry = unpackCollisionBinary(this._bakedBuffer);
        this._bakedBuffer = null;
        // 离线 BVH 已包含完整碰撞数据，立即释放临时几何体集合节省内存
        for (const key in this.map) {
          this.map[key]?.dispose?.();
        }
        this.map = {};
        this._finalizeCollider();
        return;
      } catch (err) {
        console.warn('[CollisionManager] Failed to deserialize baked BVH, falling back to runtime build:', err);
      }
    }

    const values = Object.values(this.map);
    const geometries = [];
    for (let i = 0; i < values.length; i++) {
      const geo = values[i];
      if (geo.isBufferGeometry) {
        geometries.push(geo);
      }
    }
    if (geometries.length === 0) {
      geometries.push(new BoxGeometry());
    }

    this.geometry = mergeGeometries(geometries, false);
    this.geometry.boundsTree = new MeshBVH(this.geometry);
    this._finalizeCollider();
  }

  _finalizeCollider() {
    this.collider = new Mesh(this.geometry);
    this.collider.material.wireframe = true;
    this.collider.material.opacity = 0.5;
    this.collider.material.transparent = true;

    if (IS_DEBUG_COLLISION) {
      const debugMesh = new Mesh(
        this.geometry,
        new MeshBasicMaterial({
          color: 0xffffff,
          wireframe: false,
          opacity: 0.05,
          transparent: true,
          side: DoubleSide,
        })
      );
      mainScene.add(debugMesh);
      const bvhHelper = new MeshBVHHelper(this.collider, BVH_DEBUG_OPTIONS.visualizeDepth);
      mainScene.add(bvhHelper);
    }
  }
}

export const collisionManager = new CollisionManager();
