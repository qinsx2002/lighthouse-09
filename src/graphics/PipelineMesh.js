import { Mesh, MeshBasicNodeMaterial } from 'three/webgpu';
import { eventBus, Events } from '../config/events.js';

const DEFAULT_PIPELINE_STATE = {
  occlusion: false,
  mirror: false,
  lighting: false,
};

const DEFAULT_PIPELINE_OPTIONS = {
  visibleOnDiffuse: true,
  visibleOnOcclusion: true,
  visibleOnMirror: true,
};

const fallbackOcclusionMat = new MeshBasicNodeMaterial({ color: 0xff0000 });
const fallbackMirrorMat = new MeshBasicNodeMaterial({ color: 0x00ff00 });

const pipelineState = { ...DEFAULT_PIPELINE_STATE };

export class PipelineMesh extends Mesh {
  constructor(geometry, material, options = {}) {
    const mergedOpts = { ...DEFAULT_PIPELINE_OPTIONS, ...options };
    super(geometry, material);

    this.isPipeLineMesh = true;
    this.useLighting = false;
    this._material = material;
    this.pipeLineSwitch = false;
    this.pipelineOptions = mergedOpts;
    this.gotMirror = false;

    this.updateMaterials(material);
    this._addEvents();

    this._mirrorPreviousVisibility = null;
    this._diffusePreviousVisibility = null;
    this._occlusionPreviousVisibility = null;
    this.currentMode = this.lightingMaterials;

    if (this.useLighting && pipelineState.lighting) {
      this._onLighting(pipelineState.lighting);
    }
  }

  updateMaterials(baseMat) {
    let occlusionMat = this.pipelineOptions.occlusionMaterial || baseMat.occlusionMaterial;
    if (occlusionMat) {
      if (occlusionMat !== baseMat) {
        occlusionMat.defines = { ...(occlusionMat.defines || {}), ...(baseMat.defines || {}), OCCLUSION: '' };
      }
    } else {
      occlusionMat = baseMat;
    }

    let mirrorMat = this.pipelineOptions.mirrorMaterial || baseMat.mirrorMaterial;
    if (mirrorMat) {
      this.gotMirror = true;
      if (mirrorMat !== baseMat) {
        mirrorMat.defines = { ...(baseMat.defines || {}), MIRROR: '' };
      }
    } else {
      mirrorMat = baseMat;
    }

    this.diffuseMaterials = {
      material: baseMat,
      occlusionMaterial: occlusionMat,
      mirrorMaterial: mirrorMat,
    };

    const lightMat = this.pipelineOptions.lightingMaterial || baseMat;
    if (lightMat !== baseMat) {
      this.useLighting = true;
    }

    let lightOcclusionMat =
      this.pipelineOptions.lightingOcclusionMaterial ||
      lightMat.occlusionMaterial ||
      this.pipelineOptions.occlusionMaterial;
    if (lightOcclusionMat) {
      if (lightOcclusionMat !== lightMat) {
        lightOcclusionMat.defines = {
          ...(lightOcclusionMat.defines || {}),
          ...(lightMat.defines || {}),
          OCCLUSION: '',
        };
      }
    } else {
      lightOcclusionMat = lightMat;
    }

    let lightMirrorMat = this.pipelineOptions.lightingMirrorMaterial || lightMat.mirrorMaterial;
    if (lightMirrorMat) {
      if (lightMirrorMat !== lightMat) {
        lightMirrorMat.defines = { ...(lightMat.defines || {}), MIRROR: '' };
      }
    } else {
      lightMirrorMat = lightMat;
    }

    this.lightingMaterials = {
      material: lightMat,
      occlusionMaterial: lightOcclusionMat,
      mirrorMaterial: lightMirrorMat,
    };

    this.material = baseMat;
  }

  overrideOcclusionMaterial(mat) {
    this.diffuseMaterials.occlusionMaterial = mat;
    if (this.lightingMaterials) {
      this.lightingMaterials.occlusionMaterial = mat;
    }
  }

  set material(mat) {
    this._material = mat;
    if (!this.pipeLineSwitch && this.currentMode) {
      this.currentMode.material = mat;
    }
  }

  get material() {
    return this._material;
  }

  set diffuseMaterial(mat) {
    this.diffuseMaterials.material = mat;
    this.material = mat;
  }

  get diffuseMaterial() {
    return this.diffuseMaterials.material;
  }

  set mirrorMaterial(mat) {
    this.diffuseMaterials.mirrorMaterial = mat;
  }

  get mirrorMaterial() {
    return this.diffuseMaterials.mirrorMaterial;
  }

  set occlusionMaterial(mat) {
    this.diffuseMaterials.occlusionMaterial = mat;
  }

  get occlusionMaterial() {
    return this.diffuseMaterials.occlusionMaterial;
  }

  clone() {
    return this;
  }

  _onOcclusion(enabled) {
    this.pipeLineSwitch = enabled;
    if (this.geometry?.isInstancedBufferGeometry && this.geometry.instanceCount === 0) return;

    if (this.pipelineOptions.visibleOnOcclusion === false) {
      if (enabled) {
        this._occlusionPreviousVisibility = this.visible;
        this.visible = false;
      } else {
        this.visible = this._occlusionPreviousVisibility || this.visible;
      }
    }
    if (this.pipelineOptions.visibleOnDiffuse === false) {
      if (enabled) {
        this._diffusePreviousVisibility = this.visible;
        this.visible = this._diffusePreviousVisibility === true ? true : this.visible;
      } else {
        this._diffusePreviousVisibility = this.visible;
        this.visible = false;
      }
    }

    this.material = enabled
      ? this.currentMode.occlusionMaterial || fallbackOcclusionMat
      : this.currentMode.material;

    if (enabled && this.pipelineOptions.overrideOcclusionMaterial != null) {
      this.material = this.pipelineOptions.overrideOcclusionMaterial;
    }
    pipelineState.occlusion = enabled;
  }

  _onMirror(enabled) {
    this.pipeLineSwitch = enabled;
    if (this.geometry?.isInstancedBufferGeometry && this.geometry.instanceCount === 0) return;

    if (this.pipelineOptions.visibleOnMirror === false) {
      if (enabled) {
        this._mirrorPreviousVisibility = this.visible;
        this.visible = false;
      } else {
        this.visible = this._mirrorPreviousVisibility;
      }
    } else if (this.pipelineOptions.visibleOnMirror === true) {
      if (enabled) {
        this._mirrorPreviousVisibility = this.visible;
        this.visible = true;
      } else {
        this.visible = this._mirrorPreviousVisibility ?? this.visible;
        this._mirrorPreviousVisibility = null;
      }
    }

    this.material = enabled
      ? this.currentMode.mirrorMaterial || fallbackMirrorMat
      : this.currentMode.material;
    pipelineState.mirror = enabled;
  }

  _onLighting(enabled) {
    this.currentMode = enabled ? this.lightingMaterials : this.diffuseMaterials;
    this.material = this.currentMode.material;
    pipelineState.lighting = enabled;
    this._onMirror(pipelineState.mirror);
    this._onOcclusion(pipelineState.occlusion);
  }

  _addEvents() {
    if (this.occlusionEvent == null) {
      this.occlusionEvent = this._onOcclusion.bind(this);
      eventBus.on(Events.OCCLUSION, this.occlusionEvent);
    }
    if (this.mirrorEvent == null) {
      this.mirrorEvent = this._onMirror.bind(this);
      eventBus.on(Events.MIRROR, this.mirrorEvent);
    }
    if (this.useLighting && this.lightingEvent == null) {
      this.lightingEvent = this._onLighting.bind(this);
      eventBus.on(Events.LIGHTING, this.lightingEvent);
    }
  }

  _removeEvents() {
    if (this.occlusionEvent) {
      eventBus.off(Events.OCCLUSION, this.occlusionEvent);
      eventBus.off(Events.MIRROR, this.mirrorEvent);
    }
    if (this.lightingEvent) {
      eventBus.off(Events.LIGHTING, this.lightingEvent);
    }
  }

  destroy() {
    this._removeEvents();
  }

  dispose() {
    this.destroy();
  }
}

// 安全移除并释放管线网格或其普通网格的几何体与材质资源
export function disposePipelineMesh(mesh) {
  if (!mesh) return;
  if (mesh.parent) {
    mesh.parent.remove(mesh);
  }
  if (typeof mesh.destroy === 'function') {
    mesh.destroy();
  }
  if (mesh.geometry && typeof mesh.geometry.dispose === 'function') {
    mesh.geometry.dispose();
  }
  if (Array.isArray(mesh.material)) {
    mesh.material.forEach((mat) => mat?.dispose?.());
  } else if (mesh.material && typeof mesh.material.dispose === 'function') {
    mesh.material.dispose();
  }
}
