import {
  Fn,
  If,
  attribute,
  clamp,
  color,
  div,
  float,
  floor,
  hash,
  max,
  min,
  mix,
  mod,
  modelViewMatrix,
  positionLocal,
  positionWorld,
  sign,
  sin,
  smoothstep,
  texture,
  time,
  uniform,
  uniformTexture,
  uv,
  varying,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import { mainScene } from '../../engine/MainScene.js';

// ── Avatar Face Atlas Plugin (4x4 face sprite sheet) ─────────────────────────

const faceAtlasUV = Fn((_inputs, builder) => {
  const atlasWidth = uniform(builder.material.uniforms.atlasWidth).onObjectUpdate(
    (obj) => obj.material.uniforms.atlasWidth
  );
  const atlasHeight = uniform(builder.material.uniforms.atlasHeight).onObjectUpdate(
    (obj) => obj.material.uniforms.atlasHeight
  );
  const originalUVs = uv().toVar('originalUVs');
  const faceIndex = attribute('emissiveAndFaceIndex', 'vec4').w;
  const col = mod(faceIndex, atlasWidth);
  const row = floor(div(faceIndex, atlasWidth));
  const cellW = div(1, atlasWidth);
  const cellH = div(1, atlasHeight);
  return vec2(col.mul(cellW).add(originalUVs.x.mul(cellW)), row.mul(cellH).add(originalUVs.y.mul(cellH))).toVar();
})();

const faceAtlasSample = Fn((_inputs, builder) => {
  const texNode = uniformTexture(builder.material.map).onObjectUpdate((obj) => obj.material.map);
  const sampled = texture(texNode, varying(faceAtlasUV)).toVar('finalColor');
  sampled.rgb.mulAssign(color(builder.material.color));
  return sampled;
});

export const faceAtlasPlugin = (colorNode, material) => {
  if (material.name.includes('_facemesh')) {
    return faceAtlasSample();
  }
  return colorNode;
};
faceAtlasPlugin.node = 'colorNode';
faceAtlasPlugin.uniforms = {
  atlasWidth: 4,
  atlasHeight: 4,
};

// ── Avatar Instance Color & Emissive Face Plugin ─────────────────────────────

export const avatarColorEmissivePlugin = (colorNode, material) => {
  const instanceColor = attribute('icolor', 'vec3').toVar('instanceColor');
  if (material.name.includes('facemesh') === true) {
    const emissiveFace = attribute('emissiveAndFaceIndex', 'vec4').toVar('emissiveFaceColor');
    material.emissiveNode = vec4(emissiveFace.x, emissiveFace.y, emissiveFace.z, 1);
    return colorNode;
  }
  if (material.name === 'outline') {
    return vec4(0, 0, 0, 1);
  }
  return vec4(instanceColor.rgb.mul(colorNode.rgb), colorNode.a).toVar('finalColor');
};
avatarColorEmissivePlugin.node = 'colorNode';
avatarColorEmissivePlugin.attributes = {
  emissiveAndFaceIndex: {
    name: 'emissiveAndFaceIndex',
    array: [],
    length: 4,
    defaultValue: [1.5, 0, 0, 0],
  },
};

// ── Hologram / City Screen CRT Shader Plugin ─────────────────────────────────

const whenGt = Fn(([x, y]) => {
  const yf = float(y).toVar();
  const xf = float(x).toVar();
  return max(sign(xf.sub(yf)), 0);
}).setLayout({
  name: 'when_gt',
  type: 'float',
  inputs: [
    { name: 'x', type: 'float' },
    { name: 'y', type: 'float' },
  ],
});

const whenGt3 = Fn(([x, y]) => {
  const yv = vec3(y).toVar();
  const xv = vec3(x).toVar();
  return max(sign(xv.sub(yv)), 0);
}).setLayout({
  name: 'when_gt3',
  type: 'vec3',
  inputs: [
    { name: 'x', type: 'vec3' },
    { name: 'y', type: 'vec3' },
  ],
});

const SCANLINE_FREQ = float(20);
const GLITCH_STRENGTH = float(6);

const chromaticGlitchSample = Fn(([strength, uvCoord, mapNode]) => {
  const off1 = strength.mul(0.001);
  const off2 = strength.mul(0.002);
  const jitter = strength
    .mul(sin(float(0.3).mul(time).add(uvCoord.y.mul(21))))
    .mul(sin(float(0.7).mul(time).add(uvCoord.y.mul(29))))
    .mul(sin(float(0.3).add(float(0.33).mul(time)).add(uvCoord.y.mul(31))))
    .mul(0.0017);

  const r = texture(mapNode, vec2(jitter.add(uvCoord.x).add(off1), uvCoord.y.add(off1))).x.add(0.05);
  const g = texture(mapNode, vec2(jitter.add(uvCoord.x), uvCoord.y.sub(off2))).y.add(0.05);
  const b = texture(mapNode, vec2(jitter.add(uvCoord.x).sub(off2), uvCoord.y)).z.add(0.05);

  const ghostScale = strength.mul(0.75);
  r.addAssign(
    float(0.08).mul(
      texture(
        mapNode,
        ghostScale
          .mul(vec2(jitter.add(0.025), float(-0.027)))
          .add(strength.mul(vec2(uvCoord.x.add(0.001), uvCoord.y.add(0.001))))
      ).x
    )
  );
  g.addAssign(
    float(0.05).mul(
      texture(
        mapNode,
        ghostScale
          .mul(vec2(jitter.sub(0.022), float(-0.02)))
          .add(strength.mul(vec2(uvCoord.x, uvCoord.y.sub(0.002))))
      ).y
    )
  );
  b.addAssign(
    float(0.08).mul(
      texture(
        mapNode,
        ghostScale
          .mul(vec2(jitter.sub(0.02), float(-0.018)))
          .add(strength.mul(vec2(uvCoord.x.sub(0.002), uvCoord.y)))
      ).z
    )
  );

  return vec4(r, g, b, 1);
});

const sampleScreenColor = Fn(([glitchAmt, uvCoord], builder) => {
  const mapNode = uniformTexture(builder.material.map).onObjectUpdate((obj) => obj.material.map);
  const col = vec4(0, 0, 0, 1).toVar();
  If(glitchAmt.greaterThan(0), () => {
    col.assign(chromaticGlitchSample(glitchAmt, uvCoord, mapNode));
  }).Else(() => {
    col.assign(texture(mapNode, uvCoord));
  });
  return col;
});

const applyHorizontalScanline = Fn(([col, worldCoord]) => {
  const wave = float(0.35).add(
    float(0.35).mul(sin(float(3.5).mul(time).mul(5).add(worldCoord.y.mul(SCANLINE_FREQ))))
  );
  const factor = max(whenGt(wave, 0.1), 0.6);
  col.mulAssign(factor);
  return col;
});

const applyVerticalStripeMask = Fn(([col, nearMask, worldCoord]) => {
  const freq = nearMask.mul(SCANLINE_FREQ);
  const mask = whenGt3(
    float(1).sub(float(0.65).mul(vec3(clamp(mod(worldCoord.x.mul(freq), 2).sub(1).mul(2), 0, 1)))),
    vec3(0.5)
  );
  const out = col;
  out.mulAssign(mask);
  return out;
});

const applyLuminanceAlpha = Fn(([col]) => {
  col.a.mulAssign(min(col.r.add(col.g).add(col.b), 1));
  return col;
});

const screenWorldXY = Fn(() => vec2(positionWorld.x.add(positionWorld.z), positionWorld.y))();

const screenGlitchBurst = Fn(() =>
  mix(GLITCH_STRENGTH, 0, whenGt(0.965, hash(floor(positionWorld.z.add(time.mul(10))))))
)();

const screenProximityFade = Fn(() => {
  const viewZ = modelViewMatrix.mul(vec4(positionLocal, 1)).z.mul(-1);
  return smoothstep(8, float(8).sub(0.001), viewZ);
})();

const tintEmissiveByUv = Fn(([col]) => {
  const tinted = mix(col.rgb, col.rgb.mul(vec3(uv(), 1)), 0.9);
  return vec4(tinted, col.a);
});

const applyHeightShading = Fn(([col]) => {
  const out = col;
  out.rgb.mulAssign(float(0.3).mul(smoothstep(0, 20, positionWorld.y)));
  return out;
});

const hologramCache = {
  noscreen: null,
  screen: null,
  noscreenEmissive: null,
  screenEmissive: null,
};

export const hologramScreenPlugin = (colorNode, material) => {
  const isScreen = material.name.includes('screen');

  if (!isScreen && hologramCache.noscreen != null) {
    material.emissiveNode = hologramCache.noscreenEmissive;
    return hologramCache.noscreen;
  }
  if (isScreen && hologramCache.screen != null) {
    material.emissiveNode = hologramCache.screenEmissive;
    return hologramCache.screen;
  }

  let out = colorNode.toVar();
  if (!isScreen) {
    out = applyHeightShading(out).toVar();
    material.emissiveNode = vec4(0, 0, 0, out.a);
    hologramCache.noscreen = out;
    hologramCache.noscreenEmissive = material.emissiveNode;
  } else {
    const worldXY = varying(screenWorldXY);
    const proxFade = varying(screenProximityFade);
    const glitch = varying(screenGlitchBurst).toVar();
    out = sampleScreenColor(glitch, uv()).toVar();
    out = applyHorizontalScanline(out, worldXY).toVar();
    out = applyVerticalStripeMask(out, proxFade, worldXY).toVar();
    out = applyLuminanceAlpha(out).toVar();
    material.emissiveNode = mainScene.materialFogNode(tintEmissiveByUv(out)).toVar();
    hologramCache.screen = out;
    hologramCache.screenEmissive = material.emissiveNode;
  }

  return out;
};
hologramScreenPlugin.node = 'colorNode';
hologramScreenPlugin.cacheKeyGenerator = (material) => (material.name.includes('screen') ? 'screen' : '');
