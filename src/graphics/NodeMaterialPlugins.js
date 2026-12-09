import { MeshBasicNodeMaterial } from 'three/webgpu';
import {
  Fn,
  If,
  cos,
  float,
  mat2,
  max,
  min,
  mix,
  oneMinus,
  positionLocal,
  sin,
  uniform,
  uniformTexture,
  uv,
  vec2,
  vec4,
  materialAlphaTest,
  materialColor,
  materialNormal,
  materialOpacity,
} from 'three/tsl';

const rotate2D = Fn(([angle]) => {
  const a = float(angle).toVar();
  const s = float(sin(a)).toVar();
  const c = float(cos(a)).toVar();
  return mat2(c, s.negate(), s, c);
});

const PI_APPROX = float(3.1415);
const ROT_ANGLE_A = float(PI_APPROX.mul(0.25));
const ROT_ANGLE_B = float(PI_APPROX.negate().mul(0.75));

const videoTransitionColorNode = Fn((_inputs, builder) => {
  const videoMapA = uniformTexture(builder.material.videoMap).onObjectUpdate(
    (obj) => obj.material.videoMap
  );
  const videoMapB = uniformTexture(builder.material.videoMap2).onObjectUpdate(
    (obj) => obj.material.videoMap2
  );
  const transition = uniform(builder.material.transition).onObjectUpdate(
    (obj) => obj.material.transition
  );
  const isTransitioning = uniform(builder.material.isTransitionning).onObjectUpdate(
    (obj) => obj.material.isTransitionning
  );
  const noiseTex = uniformTexture(builder.material.noiseTex).onObjectUpdate(
    (obj) => obj.material.noiseTex
  );
  const intensity = uniform(builder.material.intensity).onObjectUpdate(
    (obj) => obj.material.intensity
  );

  const uvCoord = uv().toVar('uvNode');
  const finalColor = vec4(0).toVar('finalColor');

  If(isTransitioning.equal(1), () => {
    const noiseSample = vec4(noiseTex.sample(uvCoord)).toVar();
    const disp = vec2(noiseSample.r, noiseSample.g).toVar();
    const uvA = vec2(uvCoord.add(rotate2D(ROT_ANGLE_A).mul(disp).mul(2).mul(transition))).toVar();
    const colA = vec4(videoMapA.sample(uvA)).toVar();
    const uvB = vec2(
      uvCoord.add(rotate2D(ROT_ANGLE_B).mul(disp).mul(2).mul(oneMinus(transition)))
    ).toVar();
    const colB = vec4(videoMapB.sample(uvB)).toVar();
    finalColor.assign(mix(colA, colB, transition));
  }).Else(() => {
    If(transition.lessThan(0.5), () => {
      finalColor.assign(vec4(videoMapA.sample(uvCoord)));
    }).Else(() => {
      finalColor.assign(vec4(videoMapB.sample(uvCoord)));
    });
  });

  finalColor.rgb.mulAssign(intensity);
  finalColor.assign(max(vec4(0), min(finalColor, vec4(1))));
  return finalColor;
});

export const videoTransitionPlugin = () => videoTransitionColorNode();
videoTransitionPlugin.node = 'colorNode';

export function applyNodePlugin(material, plugin, context) {
  switch (plugin.node) {
    case 'opacityNode':
      if (material.opacityNode == null) material.opacityNode = materialOpacity;
      material.opacityNode = plugin(material.opacityNode, material, context);
      break;
    case 'colorNode':
      if (material.colorNode == null) material.colorNode = materialColor;
      material.colorNode = plugin(material.colorNode, material, context);
      break;
    case 'alphaTestNode':
      if (material.alphaTestNode == null) material.alphaTestNode = materialAlphaTest;
      material.alphaTestNode = plugin(material.alphaTestNode, material, context);
      break;
    case 'normalNode':
      if (material.normalNode == null) material.normalNode = materialNormal;
      material.normalNode = plugin(material.normalNode, material, context);
      break;
    case 'positionNode':
      if (material.positionNode == null) material.positionNode = positionLocal;
      material.positionNode = plugin(material.positionNode, material, context);
      break;
    case 'vertexNode':
      material.vertexNode = plugin(material.vertexNode, material, context);
      break;
  }

  if (plugin.uniforms) {
    if (material.uniforms == null) material.uniforms = {};
    for (const key in plugin.uniforms) {
      material.uniforms[key] = plugin.uniforms[key];
    }
  }
}

export function applyNodePlugins(material, plugins, context) {
  if (Array.isArray(plugins)) {
    for (let i = 0; i < plugins.length; i++) {
      applyNodePlugin(material, plugins[i], context);
    }
  } else if (plugins) {
    applyNodePlugin(material, plugins, context);
  }
}

export class PluginBasicNodeMaterial extends MeshBasicNodeMaterial {
  constructor(params = {}) {
    const opts = { ...params };
    const plugins = opts.plugins ?? null;
    delete opts.rotate;
    delete opts.plugins;
    super(opts);
    if (plugins) {
      applyNodePlugins(this, plugins);
    }
  }
}
