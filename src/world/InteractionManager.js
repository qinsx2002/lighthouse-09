import {
  BoxGeometry,
  DoubleSide,
  Mesh,
  MeshBasicNodeMaterial,
  Object3D,
  PlaneGeometry,
  Raycaster,
  SRGBColorSpace,
  Vector2,
  Vector3,
} from 'three/webgpu';
import { attribute, cameraViewMatrix, vec3 } from 'three/tsl';
import { eventBus, Events } from '../config/events.js';
import { canvas, IS_MOBILE } from '../config/env.js';
import { assetLoader } from '../engine/AssetLoader.js';
import { mainScene } from '../engine/MainScene.js';
import { cameraManager } from '../engine/CameraManager.js';
import { CustomInstancedGeometry } from '../graphics/InstancedGeometry.js';
import { InstancedMeshWrapper } from '../graphics/InstancedMeshWrapper.js';
import { InstancedNodeMaterial } from '../graphics/InstancedNodeMaterial.js';
import { applyQuat, billboardTransform } from '../text/MSDFMaterial.js';
import { uiAtlasColorPlugin } from './ParticleSystem.js';

const interactionPositionPlugin = (_posNode, _mat, ctx = {}) => {
  const scale = attribute('scale', 'vec3');
  const pos = attribute('position', 'vec3').mul(vec3(scale.y, 1, 1)).toVar('aPos');
  const offset = attribute('offset', 'vec3');
  if (ctx.billboard === true) {
    return billboardTransform(vec3(pos.xy, 0), cameraViewMatrix, offset, scale.x, offset);
  }
  const rot = attribute('rotation', 'vec4');
  return applyQuat(rot, pos.mul(scale.xxx)).add(offset);
};
interactionPositionPlugin.node = 'positionNode';

const DEFAULT_KEY_SPRITE = 'keyboard_j_outline';

class InteractionSprite {
  constructor(instancedMesh, options, atlasJson) {
    this.tempVec3 = new Vector3();
    this.tempVec2 = new Vector2();
    this.tempVec2Bis = new Vector2();

    this.source = options.source;
    this.distanceMode = options.distanceMode ?? 'XYZ';
    this.interactionDistance = options.distance ?? 15;
    this.distanceTarget = options.distanceTarget;
    this._currentAtlas = DEFAULT_KEY_SPRITE;
    this._mouse = new Vector2();
    this._raycaster = new Raycaster();

    this.mesh = instancedMesh;
    this.instance = instancedMesh.add(options);
    this.visible = true;
    this.json = atlasJson;
    this.key = options.key;
    this.callback = options.callback;

    this.frames = this.processFrames(this.json.frames);
    this.maxW = this.json.meta.size.w;
    this.maxH = this.json.meta.size.h;
    this.atlas = options.atlas || DEFAULT_KEY_SPRITE;
    this.instance.opacity = options.opacity ?? 1;

    if (IS_MOBILE) {
      this._mobileRaycastMesh = new Mesh(
        new BoxGeometry(10, 10, 10),
        new MeshBasicNodeMaterial({
          color: 0xff0000,
          transparent: true,
          side: DoubleSide,
        })
      );
      this._mobileRaycastMesh.visible = false;
      this._mobileRaycastMesh.position.copy(options.position);
      mainScene.add(this._mobileRaycastMesh);
    }

    this.active = true;
  }

  set distanceTarget(target) {
    this._distanceTarget = target == null ? this.source.position : target;
  }

  get distanceTarget() {
    return this._distanceTarget;
  }

  set atlas(frameKey) {
    let key = frameKey;
    if (this.frames[key] == null && IS_MOBILE) {
      key = 'generic_button_finger';
    }
    if (!this.frames[key]) return;
    this._currentAtlas = key;
    const frame = this.frames[key].frame;
    const aspect = this.frames[key].spriteSourceSize.w / this.frames[key].spriteSourceSize.h;
    this.aspectRatioDisplay = aspect;
    this.uvsOffset = { x: frame.x / this.maxW, y: frame.y / this.maxH };
    this.uvMultiply = { x: frame.w / this.maxW, y: frame.h / this.maxH };
    this.instance.atlas = {
      x: this.uvsOffset.x,
      y: this.uvsOffset.y,
      z: this.uvMultiply.x,
      w: this.uvMultiply.y,
    };
  }

  get atlas() {
    return this._currentAtlas;
  }

  set aspectRatioDisplay(ratio) {
    this.instance.scale.y = ratio;
  }

  get aspectRatioDisplay() {
    return this.instance.scale.y;
  }

  processFrames(framesList) {
    const map = {};
    for (let i = 0; i < framesList.length; i++) {
      const entry = framesList[i];
      const name = entry.filename.replace('.png', '');
      map[name] = entry;
    }
    return map;
  }

  update() {
    this.tempVec3.copy(this.source.positionWorld ?? this.source.position);
    let dist;
    if (this.distanceMode === 'XZ') {
      this.tempVec2.set(this.tempVec3.x, this.tempVec3.z);
      this.tempVec2Bis.set(this.distanceTarget.x, this.distanceTarget.z);
      dist = this.tempVec2.distanceTo(this.tempVec2Bis);
    } else {
      dist = this.tempVec3.distanceTo(this.distanceTarget);
    }

    this.visible = dist < this.interactionDistance && this.active === true;

    if (this.active === false) {
      this.removeKeyEvents();
      return;
    }

    if (dist < this.interactionDistance && this.callback != null) {
      this.addKeyEvents();
    } else {
      this.removeKeyEvents();
    }
  }

  onClick(ev) {
    if (!this._mobileRaycastMesh) return;
    this._mouse.x = (ev.rawEvent.clientX / canvas.clientWidth) * 2 - 1;
    this._mouse.y = -(ev.rawEvent.clientY / canvas.clientHeight) * 2 + 1;
    this._raycaster.setFromCamera(this._mouse, cameraManager.current);
    if (this._raycaster.intersectObject(this._mobileRaycastMesh, true).length > 0 && this.callback) {
      this.callback();
    }
  }

  onKey(ev) {
    if (Array.isArray(this.key)) {
      if (this.key.indexOf(ev.code) !== -1 && this.callback) {
        this.callback();
      }
      return;
    }
    if (ev.code === this.key && this.callback) {
      this.callback();
    }
  }

  dispose() {
    this.removeEvents();
    this.removeKeyEvents();
    this.mesh.remove(this.instance);
    if (this._mobileRaycastMesh) {
      if (this._mobileRaycastMesh.parent) {
        this._mobileRaycastMesh.parent.remove(this._mobileRaycastMesh);
      }
      this._mobileRaycastMesh.geometry.dispose();
      this._mobileRaycastMesh.material.dispose();
      this._mobileRaycastMesh = null;
    }
    this._mouse = null;
    this._raycaster = null;
  }

  addEvents() {
    if (this.updateEvent == null) {
      this.updateEvent = this.update.bind(this);
      eventBus.on(Events.PRE_UPDATE, this.updateEvent);
    }
  }

  removeEvents() {
    if (this.updateEvent) {
      eventBus.off(Events.PRE_UPDATE, this.updateEvent);
      this.updateEvent = null;
    }
  }

  addKeyEvents() {
    if (this.keyEvent == null) {
      if (IS_MOBILE) {
        this.keyEvent = this.onClick.bind(this);
        eventBus.on(Events.CLICK, this.keyEvent);
      } else {
        this.keyEvent = this.onKey.bind(this);
        eventBus.on(Events.KEY_DOWN, this.keyEvent);
      }
    }
  }

  removeKeyEvents() {
    if (this.keyEvent != null) {
      eventBus.off(Events.KEY_DOWN, this.keyEvent);
      eventBus.off(Events.CLICK, this.keyEvent);
      this.keyEvent = null;
    }
  }

  set active(value) {
    this._active = value;
    if (this._active === false) {
      this.visible = false;
      this.removeEvents();
      this.removeKeyEvents();
    } else {
      this.addEvents();
    }
  }

  get active() {
    return this._active;
  }

  set opacity(value) {
    this.instance.opacity = value;
  }

  get opacity() {
    return this.instance.opacity;
  }

  set visible(value) {
    this.instance.visible = value;
  }

  get visible() {
    return this.instance.visible;
  }

  get color() {
    return this.instance.color;
  }

  set color(value) {
    this.instance.color = value;
  }

  get position() {
    return this.instance.position;
  }

  set position(pos) {
    if (pos.x != null) this.instance.position.x = pos.x;
    if (pos.y != null) this.instance.position.y = pos.y;
    if (pos.z != null) this.instance.position.z = pos.z;
    if (IS_MOBILE && this._mobileRaycastMesh) {
      this._mobileRaycastMesh.position.copy(this.instance.position);
    }
  }
}

const spriteQuadGeometry = new PlaneGeometry(2, 2);
spriteQuadGeometry.deleteAttribute('normal');
spriteQuadGeometry.computeBoundingSphere();

const UI_ATLAS_PATHS = {
  desktop: {
    ui: '/interaction/ui2.png',
    json: '/interaction/ui2.json',
  },
  mobile: {
    ui: '/interaction/mobileui.png',
    json: '/interaction/mobileui.json',
  },
};

class InteractionManager extends Object3D {
  constructor() {
    super();
    mainScene.add(this);
    this.meshes = {};
  }

  async preload() {
    if (this._preloadPromise) return this._preloadPromise;
    const asset = IS_MOBILE ? UI_ATLAS_PATHS.mobile : UI_ATLAS_PATHS.desktop;
    this._preloadPromise = Promise.all([
      assetLoader.loadTextureAsync(asset.ui),
      assetLoader.loadJson(asset.json),
    ]).then(([tex, json]) => {
      tex.colorSpace = SRGBColorSpace;
      tex.generateMipmaps = false;
      tex.flipY = false;
      this.uiTexture = tex;
      this.uiJson = json;
    });
    return this._preloadPromise;
  }

  get(options = {}) {
    const cfg = { ...options };
    if (cfg.billboard == null) cfg.billboard = false;
    const key = `billboard${cfg.billboard}`;

    if (this.meshes[key] == null) {
      const plugins = [interactionPositionPlugin, uiAtlasColorPlugin];
      const material = new InstancedNodeMaterial({
        name: 'interaction',
        alphaTest: 0.01,
        billboard: cfg.billboard,
        transparent: true,
        plugins,
        map: this.uiTexture,
        side: DoubleSide,
      });

      const geometry = new CustomInstancedGeometry(spriteQuadGeometry, {
        scale: true,
        opacity: true,
        rotation: !cfg.billboard,
        color: true,
        atlas: true,
        boundingSphere: spriteQuadGeometry.boundingSphere,
        transparencySorting: true,
        plugins: [interactionPositionPlugin],
        name: 'interaction_geometry',
      });

      const wrapper = new InstancedMeshWrapper(geometry, material, { type: 'interaction' });
      wrapper.renderOrder = 9999;
      wrapper.plugins = plugins;
      this.add(wrapper);
      this.meshes[key] = wrapper;
    }

    cfg.plugins = this.meshes[key].plugins;
    return new InteractionSprite(this.meshes[key], cfg, this.uiJson);
  }

  remove(sprite) {
    if (sprite != null && sprite.mesh != null) {
      sprite.dispose();
    }
  }
}

export const interactionManager = new InteractionManager();
