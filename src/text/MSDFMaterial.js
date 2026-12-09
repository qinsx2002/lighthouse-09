import { DoubleSide, MeshBasicNodeMaterial } from 'three/webgpu';
import {
  Discard,
  Fn,
  attribute,
  cameraPosition,
  cameraViewMatrix,
  clamp,
  cross,
  dot,
  float,
  fwidth,
  int,
  max,
  min,
  modelWorldMatrix,
  mul,
  normalize,
  texture,
  uniform,
  uv,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';

export const applyQuat = Fn(([q, p]) =>
  p.add(mul(2, cross(q.xyz, cross(q.xyz, p).add(q.w.mul(p)))))
).setLayout({
  name: 'applyQuat',
  type: 'vec3',
  inputs: [
    { name: 'qqq', type: 'vec4' },
    { name: 'ppp', type: 'vec3' },
  ],
});

export const billboardTransform = (localPos, _viewMat, worldOrigin, scaleScalar, baseOffset) => {
  const origin = vec3(baseOffset).toVar();
  const s = float(scaleScalar).toVar();
  const center = vec3(worldOrigin).toVar();
  const lp = vec3(localPos).toVar();

  const camForward = vec3(
    cameraViewMatrix.element(int(0)).element(int(2)),
    cameraViewMatrix.element(int(1)).element(int(2)),
    cameraViewMatrix.element(int(2)).element(int(2))
  );
  const lookTarget = vec3(cameraPosition.add(camForward.mul(3000))).toVar();
  const forward = vec3(normalize(lookTarget.sub(center))).toVar();
  const camUp = vec3(
    cameraViewMatrix.element(int(0)).element(int(1)),
    cameraViewMatrix.element(int(1)).element(int(1)),
    cameraViewMatrix.element(int(2)).element(int(1))
  ).toVar();
  const right = vec3(cross(camUp, forward)).toVar();
  const up = vec3(cross(forward, right)).toVar();

  return vec3(origin.add(right.mul(lp.x).mul(s)).add(up.mul(lp.y).mul(s))).toVar();
};

const screenPxRange = Fn(([uvCoord, msdfUnit]) => {
  const unitRange = vec2(vec2(1).div(fwidth(uvCoord))).toVar();
  return max(mul(0.5, dot(msdfUnit, unitRange)), 1);
}).setLayout({
  name: 'screenPxRange',
  type: 'float',
  inputs: [
    { name: 'uv_immutable', type: 'vec2' },
    { name: 'msdfunit_immutable', type: 'vec2' },
  ],
});

const median = Fn(([r, g, b]) => max(min(r, g), min(max(r, g), b))).setLayout({
  name: 'median',
  type: 'float',
  inputs: [
    { name: 'r', type: 'float' },
    { name: 'g', type: 'float' },
    { name: 'b', type: 'float' },
  ],
});

export class MSDFMaterial extends MeshBasicNodeMaterial {
  constructor(options = {}) {
    const cfg = { alpha: 1, ...options };
    const uniforms = {
      alpha: uniform(cfg.alpha),
      map: uniform(cfg.map),
      msdfunit: uniform(vec2(6 / cfg.map.image.width, 6 / cfg.map.image.height)),
    };

    let posFn;
    let colorFn;

    if (cfg.instanced === true) {
      if (cfg.billboard === true) {
        posFn = Fn(() => {
          const pos = attribute('position', 'vec3');
          const offset = attribute('offset', 'vec3');
          const scale = attribute('scale', 'vec3');
          const charOS = attribute('char_offset_scale', 'vec4');
          return billboardTransform(
            vec3(pos.xy.mul(charOS.zw).add(charOS.xy), 0),
            cameraViewMatrix,
            offset,
            scale.x,
            offset.xyz
          );
        });
      } else {
        posFn = Fn(() => {
          const pos = attribute('position', 'vec3');
          const offset = attribute('offset', 'vec3');
          const scale = attribute('scale', 'vec3');
          const charOS = attribute('char_offset_scale', 'vec4');
          const rot = attribute('rotation', 'vec4');
          return applyQuat(rot, pos.mul(vec3(charOS.zw, 1)))
            .add(vec3(charOS.xy, 0))
            .mul(scale.x)
            .add(offset);
        });
      }

      colorFn = Fn(() => {
        const atlas = attribute('font_uv', 'vec4').toVar('atlasc');
        const rawUvs = attribute('uv', 'vec2').toVar('rawUvs');
        rawUvs.y.assign(float(1).sub(rawUvs.y));
        const sampleUv = atlas.xy.add(atlas.zw.mul(rawUvs)).toVar('uvs');
        sampleUv.y.assign(float(1).sub(sampleUv.y));
        const texel = texture(uniforms.map.value, sampleUv);
        const sd = float(median(texel.r, texel.g, texel.b));
        const pxDist = float(screenPxRange(sampleUv, uniforms.msdfunit).mul(sd.sub(0.5))).toVar();
        const alpha = float(clamp(pxDist.add(0.5), 0, 1)).toVar();
        Discard(alpha.lessThan(0.001));
        alpha.mulAssign(attribute('aOpacity', 'float'));
        const col = attribute('icolor', 'vec3');
        return vec4(col, alpha);
      });
    } else {
      if (cfg.normalBillboard === true) {
        posFn = Fn(() => {
          const pos = attribute('position', 'vec3');
          const worldOrigin = modelWorldMatrix.element(int(3)).xyz;
          return billboardTransform(vec3(pos.xy, 0), cameraViewMatrix, worldOrigin, 1, vec3(0, 0, 0));
        });
      } else {
        posFn = Fn(() => attribute('position', 'vec3'));
      }

      colorFn = Fn(() => {
        const texel = vec3(texture(uniforms.map.value, uv()));
        const sd = float(median(texel.r, texel.g, texel.b));
        const pxDist = float(screenPxRange(uv(), uniforms.msdfunit).mul(sd.sub(0.5))).toVar();
        const alpha = float(clamp(pxDist.add(0.5), 0, 1)).toVar();
        Discard(alpha.lessThan(0.001));
        alpha.mulAssign(uniforms.alpha);
        const col = attribute('color', 'vec3');
        return vec4(col, alpha);
      });
    }

    const materialParams = { ...cfg };
    delete materialParams.instanced;
    delete materialParams.billboard;
    delete materialParams.normalBillboard;
    delete materialParams.alpha;

    super(materialParams);
    this.positionNode = posFn();
    this.colorNode = colorFn();
    this.transparent = true;
    this.side = DoubleSide;
    this.uniforms = uniforms;
  }
}
