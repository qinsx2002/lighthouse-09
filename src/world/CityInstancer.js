import {
  BoxGeometry,
  BoxHelper,
  DoubleSide,
  FrontSide,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  Sphere,
  Vector3,
} from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { IS_EDITOR_MODE } from '../config/env.js';
import { mainScene } from '../engine/MainScene.js';
import { collisionManager } from '../engine/CollisionManager.js';
import { renderer } from '../engine/Renderer.js';
import { CustomInstancedGeometry } from '../graphics/InstancedGeometry.js';
import { InstancedMeshWrapper } from '../graphics/InstancedMeshWrapper.js';
import { InstancedNodeMaterial } from '../graphics/InstancedNodeMaterial.js';
import { hologramScreenPlugin } from '../graphics/shaders/avatarPlugins.js';

const tempSize = new Vector3();
const boxMaterial = new MeshBasicMaterial({ wireframe: false });
const occlusionBlackMaterial = new InstancedNodeMaterial({ color: 0x000000 });

class BoundingBoxHelperBuilder {
  getMesh(geometryOrMesh) {
    let target = geometryOrMesh;
    if (geometryOrMesh.attributes) {
      target = new Mesh(geometryOrMesh);
    }
    const helper = new BoxHelper(target);
    helper.geometry.computeBoundingBox();
    const bbox = helper.geometry.boundingBox;
    bbox.getSize(tempSize);
    const boxGeo = new BoxGeometry(tempSize.x, tempSize.y, tempSize.z);
    const offsetMat = new Matrix4().setPosition(
      tempSize.addVectors(bbox.min, bbox.max).multiplyScalar(0.5)
    );
    boxGeo.applyMatrix4(offsetMat);
    return new Mesh(boxGeo, boxMaterial);
  }
}

const bboxBuilder = new BoundingBoxHelperBuilder();

class KitInstance {
  constructor(kitItem, transform) {
    this.data = transform;
    this.localFirstInstance = null;
    this.item = kitItem;
    this.instances = [];

    const colGeo = kitItem.collision.geometry.clone();
    if (IS_EDITOR_MODE) {
      this.raycastMesh = collisionManager.addRaycastMesh(colGeo, transform, this);
      this.raycastMesh._scriptData = transform.scriptData;
      this.raycastMesh.wrapper = this;
      this.lastRaycastedMesh = this.raycastMesh;
    } else {
      collisionManager.add(colGeo, transform);
    }

    for (let i = 0; i < kitItem.meshes.length; i++) {
      const proxy = kitItem.meshes[i].add(transform);
      if (i === 0) this.localFirstInstance = proxy;
      this.instances.push(proxy);
    }
  }

  update() {
    if (!this.localFirstInstance) return;
    this.localFirstInstance.setPosition(this.data.position);
    this.localFirstInstance.setRotation(this.data.rotation);
    this.localFirstInstance.setScale(this.data.scale);
  }

  remove() {
    for (let i = 0; i < this.instances.length; i++) {
      this.instances[i].remove();
      if (IS_EDITOR_MODE && this.raycastMesh) {
        collisionManager.removeRaycastMesh(this.raycastMesh);
      }
    }
  }

  set position(pos) {
    this.data.position.x = pos.x;
    this.data.position.y = pos.y;
    this.data.position.z = pos.z;
    this.update();
  }

  get position() {
    return this.data.position;
  }

  set rotation(rot) {
    this.data.rotation.x = rot.x;
    this.data.rotation.y = rot.y;
    this.data.rotation.z = rot.z;
    this.update();
  }

  get rotation() {
    return this.data.rotation;
  }

  set scale(scl) {
    this.data.scale.x = scl.x;
    this.data.scale.y = scl.y;
    this.data.scale.z = scl.z;
    this.update();
  }

  get scale() {
    return this.data.scale;
  }

  getData() {
    const out = {
      position: this.data.position,
      rotation: this.data.rotation,
      scale: this.data.scale,
    };
    if (this.raycastMesh?._scriptData) {
      out.scriptData = this.raycastMesh._scriptData;
    }
    return out;
  }
}

export class CityInstancer {
  constructor(kitScene) {
    this.items = {};
    this.instances = {};
    this.kitify(kitScene);
  }

  export() {
    const out = {};
    for (const key of Object.keys(this.instances)) {
      out[key] = this.instances[key].map((inst) => inst.getData());
    }
    return out;
  }

  kitify(kitScene, options = {}) {
    const extraPlugins = options.plugins ?? {};
    this.items = {};

    for (let i = 0; i < kitScene.children.length; i++) {
      const group = kitScene.children[i];
      const name = group.name;
      const boundingSphere = this.computeBoundingSphere(group);
      const children = group.children.length > 0 ? group.children : [group];
      let copyBuffer = null;

      this.items[name] = { meshes: [] };

      let collisionChild = null;
      for (let j = 0; j < children.length; j++) {
        if (children[j].name.includes('collision')) {
          collisionChild = children[j];
        }
      }

      let collisionMesh;
      if (collisionChild && IS_EDITOR_MODE === false) {
        collisionMesh = new Mesh(collisionChild.geometry.clone());
      } else {
        const geos = [];
        group.traverse((child) => {
          if (child.geometry) {
            geos.push(child.geometry.clone());
          }
        });
        const merged = geos.length > 0 ? mergeGeometries(geos, false) : new BoxGeometry(1, 1, 1);
        collisionMesh = new Mesh(merged);
      }

      if (IS_EDITOR_MODE) {
        collisionMesh = bboxBuilder.getMesh(collisionMesh.geometry);
      }
      collisionMesh.name = `${name}_collision`;

      children.forEach((child) => {
        if (child.name.includes('collision') || !child.geometry) return;
        const built = this.constructItem(child, {
          boundingSphere,
          copyBuffer,
          transparencySorting:
            (child.material?.transparent && child.material.opacity < 1) ||
            child.name.includes('screen'),
          plugins: extraPlugins,
          data: options,
        });
        this.items[name].meshes.push(built.mesh);
        if (copyBuffer == null) {
          copyBuffer = built.mesh.geometry;
        }
      });

      if (children.length > 0) {
        this.items[name].collision = collisionMesh;
        this.items[name].spawn = (transform) => {
          if (this.instances[name] == null) this.instances[name] = [];
          const inst = new KitInstance(this.items[name], transform);
          this.instances[name].push(inst);
          return inst;
        };
        this.items[name].duplicate = this.items[name].spawn;
        this.items[name].remove = (inst) => {
          if (this.instances[name] == null) return;
          const idx = this.instances[name].indexOf(inst);
          if (idx !== -1) {
            inst.remove();
            this.instances[name].splice(idx, 1);
          }
        };
      }
    }
  }

  constructItem(meshChild, options = {}) {
    this.deinterleave(meshChild.geometry);
    if (options.containsCollision) {
      this.deinterleave(options.containsCollision.geometry);
    }

    const plugins = [hologramScreenPlugin];
    if (meshChild.material?.map) {
      renderer.initTexture(meshChild.material.map);
    }

    const isScreenMesh = meshChild.name.includes('screen');
    // 仅对屏幕平面或源 GLB 显式声明双面的网格启用 DoubleSide，闭合建筑恢复硬件背面剔除
    const resolvedSide =
      isScreenMesh || meshChild.material?.side === DoubleSide ? DoubleSide : FrontSide;

    const lightingMaterial = new InstancedNodeMaterial({
      plugins,
      map: meshChild.material?.map || null,
      name: meshChild.name,
      rotate: meshChild.name.includes('rotate'),
    });
    lightingMaterial.side = resolvedSide;
    lightingMaterial.transparent = Boolean(options.transparencySorting);

    let occlusionMaterial;
    if (isScreenMesh) {
      occlusionMaterial = new InstancedNodeMaterial({
        plugins,
        map: meshChild.material?.map || null,
        name: `${meshChild.name}_occlusion`,
        rotate: meshChild.name.includes('rotate'),
      });
      occlusionMaterial.side = DoubleSide;
      occlusionMaterial.transparent = Boolean(options.transparencySorting);
    } else {
      occlusionMaterial = occlusionBlackMaterial;
    }

    const geometry = new CustomInstancedGeometry(meshChild.geometry, {
      plugins: options.plugins,
      max: IS_EDITOR_MODE ? 300 : options.count,
      rotation: true,
      scale: true,
      isStatic: !IS_EDITOR_MODE,
      copyBuffer: options.copyBuffer,
      boundingSphere: options.boundingSphere,
      transparencySorting: options.transparencySorting,
      useNormal: true,
      name: `${meshChild.name}_geometry`,
    });

    const wrapper = new InstancedMeshWrapper(geometry, lightingMaterial, {
      lightingMaterial,
      occlusionMaterial,
      type: meshChild.name,
    });

    mainScene.add(wrapper);
    wrapper.matrixAutoUpdate = false;
    wrapper.matrixWorldAutoUpdate = false;

    return {
      name: meshChild.name,
      plugins: options.plugins,
      mesh: wrapper,
    };
  }

  deinterleave(geometry) {
    if (geometry.attributes.color) {
      geometry.deleteAttribute('color');
    }
    if (geometry.attributes.position?.isInterleavedBufferAttribute) {
      geometry.attributes.position = geometry.attributes.position.clone();
    }
    if (geometry.attributes.uv?.isInterleavedBufferAttribute) {
      geometry.attributes.uv = geometry.attributes.uv.clone();
    }
    if (geometry.attributes.normal?.isInterleavedBufferAttribute) {
      geometry.attributes.normal = geometry.attributes.normal.clone();
    }
  }

  computeBoundingSphere(group) {
    const sphere = new Sphere();
    group.traverse((child) => {
      if (child.geometry) {
        child.geometry.computeBoundingSphere();
        if (child.geometry.boundingSphere) {
          sphere.union(child.geometry.boundingSphere);
        }
      }
    });
    return sphere;
  }

  clear() {
    for (const key of Object.keys(this.instances)) {
      const list = this.instances[key];
      for (let i = 0; i < list.length; i++) {
        list[i].remove();
      }
    }
    this.instances = {};
  }
}
