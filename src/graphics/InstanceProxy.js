import {
  BufferGeometry,
  Color,
  DoubleSide,
  Matrix4,
  Mesh,
  MeshBasicNodeMaterial,
  Quaternion,
  Vector3,
} from 'three/webgpu';

const tempQuat = new Quaternion();
const tempEulerHolder = new Mesh();

export class InstanceProxy {
  constructor(mesh, geometry, id, opts = {}) {
    this._color = new Color();
    this.mesh = mesh;
    this.id = id;
    this.geometry = geometry;
    this.opts = opts;
    this.randomID = Math.random();
    this._dynamicShadow = opts?.enableRealTimeShadow === true;

    this.scale = new Vector3(1, 1, 1);
    if (opts.customFrustumTest) {
      this.customFrustumTest = opts.customFrustumTest;
    }
    if (opts.scale != null) {
      this.setScale(opts.scale);
    }
    if (opts.boundingBox != null) {
      this.boundingBox = opts.boundingBox;
    }

    this.color = [1, 1, 1];
    if (opts.color != null) {
      this.setColor(opts.color);
    }

    this.position = new Vector3();
    if (opts.position != null) {
      if (opts.position[0] != null) {
        this.setPosition({ x: opts.position[0], y: opts.position[1], z: opts.position[2] });
      } else {
        this.setPosition({ x: opts.position.x, y: opts.position.y, z: opts.position.z });
      }
    } else {
      this.setPosition({ x: 0, y: 0, z: 0 });
    }

    this.rotation = [0, 0, 0, 1];
    this.eulerRotation = { x: 0, y: 0, z: 0 };
    if (opts.rotation != null) {
      this.setRotation(opts.rotation);
    }

    this.rotationY = 0;
    if (opts.rotationY != null) {
      this.setRotationY(opts.rotationY);
    }
    if (opts.border != null) {
      this.setBorder(opts.border);
    }

    this._atlas = opts.atlas
      ? { x: opts.atlas.x, y: opts.atlas.y, z: opts.atlas.z, w: opts.atlas.w }
      : { x: 1, y: 1, z: 0, w: 0 };

    this._opacity = opts.opacity != null ? opts.opacity : 1;

    if (opts.plugins && opts.plugins.length > 0) {
      for (let i = 0; i < opts.plugins.length; i++) {
        const plugin = opts.plugins[i];
        if (!plugin.attributes) continue;
        for (const attrName in plugin.attributes) {
          if (this[attrName] == null) {
            this[`_${attrName}`] = plugin.attributes[attrName].defaultValue;
            Object.defineProperty(this, attrName, {
              get() {
                return this[`_${attrName}`];
              },
              set(val) {
                this[`_${attrName}`] = val;
              },
            });
            this[attrName] =
              opts[attrName] != null ? opts[attrName] : plugin.attributes[attrName].defaultValue;
          }
        }
      }
    }

    if (opts.debug === true) {
      this.debug = true;
    }

    this._visible = true;
    this.__objectSource = null;
  }

  set atlas(val) {
    this._atlas = val;
  }
  get atlas() {
    return this._atlas;
  }

  set opacity(val) {
    this._opacity = val;
  }
  get opacity() {
    return this._opacity;
  }

  setBorder(val) {
    this.border = val;
  }

  setPosition(pos) {
    this.position = pos;
  }

  setRotationY(angle) {
    this.rotationY = angle;
  }

  setRotation(euler) {
    this.eulerRotation = euler;
    tempEulerHolder.rotation.set(euler.x, euler.y, euler.z);
    tempQuat.setFromEuler(tempEulerHolder.rotation);
    this.rotation = [tempQuat.x, tempQuat.y, tempQuat.z, tempQuat.w];
  }

  setQuaternion(q) {
    this.rotation = [q.x, q.y, q.z, q.w];
  }

  setColor(c) {
    if (typeof c[0] === 'number') {
      this._color.setRGB(c[0], c[1], c[2]);
    } else {
      this._color.set(c);
    }
    this.color = [this._color.r, this._color.g, this._color.b];
  }

  setScale(s) {
    this.scale.copy(s);
  }

  set visible(v) {
    this._visible = v;
  }
  get visible() {
    return this._visible;
  }

  set dynamicShadow(mode) {
    this._dynamicShadow = mode === 'dynamic';
  }
  get dynamicShadow() {
    return this._dynamicShadow;
  }

  getBBox() {
    if (this.mesh.geometry.boundingBox == null) {
      this.mesh.geometry.computeBoundingBox();
    }
    const box = this.mesh.geometry.boundingBox.clone();
    const q = new Quaternion();
    if (this.rotation) {
      q.set(this.rotation[0], this.rotation[1], this.rotation[2], this.rotation[3]);
    } else if (this.rotationY != null) {
      q.setFromAxisAngle(new Vector3(0, 1, 0), this.rotationY);
    }
    const mat = new Matrix4().compose(this.position, q, this.scale);
    box.applyMatrix4(mat);
    return box;
  }

  _getBBoxImp(targetBox) {
    if (this.mesh.geometry.boundingBox == null) {
      this.mesh.geometry.computeBoundingBox();
    }
    targetBox.copy(this.mesh.geometry.boundingBox);
    const q = new Quaternion();
    if (this.rotation) {
      q.set(this.rotation[0], this.rotation[1], this.rotation[2], this.rotation[3]);
    } else if (this.rotationY != null) {
      q.setFromAxisAngle(new Vector3(0, 1, 0), this.rotationY);
    }
    const mat = new Matrix4().compose(this.position, q, this.scale);
    targetBox.applyMatrix4(mat);
    return targetBox;
  }

  set sorter(s) {
    this.geometry.sorter = s;
  }
  get sorter() {
    return this.geometry.sorter;
  }

  buildCollisionMesh() {
    const geo = new BufferGeometry();
    geo.setAttribute('position', this.geometry.getAttribute('position'));
    geo.setAttribute('uv', this.geometry.getAttribute('uv'));
    geo.setIndex(this.geometry.getIndex());
    const mat = new MeshBasicNodeMaterial({
      color: 0xffffff,
      wireframe: true,
      side: DoubleSide,
    });
    const mesh = new Mesh(geo, mat);
    mesh.scale.x = this.geometry.scaleRatio || 1;
    mesh.visible = false;
    return mesh;
  }

  remove() {
    this.mesh?.remove(this);
  }
}
