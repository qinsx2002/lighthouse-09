import {
  BoxGeometry,
  BufferGeometry,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  Object3D,
} from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { MeshBVH, MeshBVHHelper, acceleratedRaycast, computeBoundsTree, disposeBoundsTree } from 'three-mesh-bvh';
import { IS_DEBUG_COLLISION } from '../config/env.js';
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

class CollisionManager {
  constructor() {
    this.raycastScene = new Group();
    this.map = {};
    this.currentGeometry = new BufferGeometry();
    this.geometry = null;
    this.collider = null;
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
