import { MeshBasicNodeMaterial } from 'three/webgpu';
import { attribute, cos, float, hash, mat3, negate, normalLocal, sin, time, Fn } from 'three/tsl';
import { applyQuat } from '../text/MSDFMaterial.js';
import { applyNodePlugins } from './NodeMaterialPlugins.js';

export const rotateYMat3 = Fn(([rad]) => {
  const r = float(rad).toVar();
  const c = float(cos(r)).toVar();
  const s = float(sin(r)).toVar();
  return mat3(c, 0, negate(s), 0, 1, 0, s, 0, c);
}).setLayout({
  name: 'rotateY',
  type: 'mat3',
  inputs: [{ name: 'rad', type: 'float' }],
});

const instancedPositionNode = Fn(() => {
  const offset = attribute('offset', 'vec3');
  const scale = attribute('scale', 'vec3');
  const rot = attribute('rotation', 'vec4');
  const pos = attribute('position', 'vec3');
  normalLocal.assign(applyQuat(rot, normalLocal));
  return applyQuat(rot, pos.mul(scale)).add(offset);
});

const instancedSpinningPositionNode = Fn(() => {
  const offset = attribute('offset', 'vec3');
  const scale = attribute('scale', 'vec3');
  const rot = attribute('rotation', 'vec4');
  const pos = attribute('position', 'vec3');
  const spin = rotateYMat3(time.add(hash(offset.x.add(offset.y.add(offset.z)))));
  normalLocal.assign(applyQuat(rot, normalLocal));
  return applyQuat(rot, spin.mul(pos.mul(scale))).add(offset);
});

const DIRECT_COPY_PROPS = [
  'name',
  'blending',
  'side',
  'vertexColors',
  'opacity',
  'transparent',
  'blendSrc',
  'blendDst',
  'blendEquation',
  'blendSrcAlpha',
  'blendDstAlpha',
  'blendEquationAlpha',
  'blendAlpha',
  'depthFunc',
  'depthTest',
  'depthWrite',
  'stencilWriteMask',
  'stencilFunc',
  'stencilRef',
  'stencilFuncMask',
  'stencilFail',
  'stencilZFail',
  'stencilZPass',
  'stencilWrite',
  'clipIntersection',
  'clipShadows',
  'shadowSide',
  'colorWrite',
  'precision',
  'polygonOffset',
  'polygonOffsetFactor',
  'polygonOffsetUnits',
  'dithering',
  'alphaTest',
  'alphaHash',
  'alphaToCoverage',
  'premultipliedAlpha',
  'forceSinglePass',
  'visible',
  'toneMapped',
  'map',
  'lightMap',
  'lightMapIntensity',
  'aoMap',
  'aoMapIntensity',
  'wireframe',
  'wireframeLinewidth',
  'wireframeLinecap',
  'wireframeLinejoin',
  'flatShading',
  'fog',
];

const OPTIONAL_TARGET_PROPS = [
  'emissiveMap',
  'emissiveIntensity',
  'bumpMap',
  'bumpScale',
  'normalMap',
  'normalMapType',
  'displacementMap',
  'displacementScale',
  'displacementBias',
  'specularMap',
  'alphaMap',
  'envMap',
  'combine',
  'reflectivity',
  'refractionRatio',
];

export class InstancedNodeMaterial extends MeshBasicNodeMaterial {
  constructor(params = {}) {
    const pluginContext = { ...params };
    const opts = { ...params };
    if (params.overridePlugins !== true) {
      if (opts.positionNode == null) {
        opts.positionNode = params.rotate
          ? instancedSpinningPositionNode()
          : instancedPositionNode();
      }
      if (opts.vertexNode != null) {
        opts.positionNode = null;
      }
    }
    const plugins = opts.plugins ?? null;
    delete opts.rotate;
    delete opts.plugins;
    delete opts.overridePlugins;
    delete opts.billboard;
    delete opts.noise;
    delete opts.lines;
    super(opts);
    if (plugins) {
      applyNodePlugins(this, plugins, pluginContext);
    }
  }

  // 仅拷贝基础渲染与贴图属性，保留已注入的 TSL 节点插件不被基类 NodeMaterial.copy 覆盖
  copy(source) {
    for (const key of DIRECT_COPY_PROPS) {
      if (source[key] !== undefined) {
        this[key] = source[key];
      }
    }
    for (const key of OPTIONAL_TARGET_PROPS) {
      if (source[key] !== undefined && this[key] != null) {
        this[key] = source[key];
      }
    }
    if (source.blendColor !== undefined && this.blendColor) {
      this.blendColor.copy(source.blendColor);
    }
    if (source.color !== undefined && this.color) {
      this.color.copy(source.color);
    }
    if (source.emissive !== undefined && this.emissive != null) {
      this.emissive.copy(source.emissive);
    }
    if (source.normalScale !== undefined && this.normalScale != null) {
      this.normalScale.copy(source.normalScale);
    }
    if (source.clippingPlanes !== undefined) {
      this.clippingPlanes =
        source.clippingPlanes === null ? null : source.clippingPlanes.map((p) => p.clone());
    }
    if (source.userData !== undefined) {
      this.userData = JSON.parse(JSON.stringify(source.userData));
    }
    return this;
  }
}
