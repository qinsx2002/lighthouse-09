import {
  Color,
  DoubleSide,
  FrontSide,
  MeshBasicNodeMaterial,
  NoBlending,
  Object3D,
  PlaneGeometry,
  Vector3,
} from 'three/webgpu';
import {
  Fn,
  attribute,
  cameraViewMatrix,
  div,
  dot,
  float,
  floor,
  fract,
  hash,
  inverseSqrt,
  max,
  min,
  mix,
  oneMinus,
  reference,
  select,
  step,
  sub,
  texture,
  uniformTexture,
  uv,
  varying,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import { eventBus, Events } from '../config/events.js';
import { assetLoader } from '../engine/AssetLoader.js';
import { globals } from '../engine/Globals.js';
import { mainScene } from '../engine/MainScene.js';
import { CustomInstancedGeometry } from '../graphics/InstancedGeometry.js';
import { InstancedMeshWrapper } from '../graphics/InstancedMeshWrapper.js';
import { InstancedNodeMaterial } from '../graphics/InstancedNodeMaterial.js';
import { applyQuat, billboardTransform } from '../text/MSDFMaterial.js';
import { cameraProximityFadePlugin } from '../avatar/AvatarSkinningMaterial.js';

// ── Particle Life & Transform TSL Plugins ────────────────────────────────────

export const particleLifePlugin = (posNode, _mat, ctx = {}) => {
  const offset = attribute('offset', 'vec3');
  ctx.particlePosition = vec3(offset).toVar('particlePosition');
  const now = reference('value', 'float', globals.timer);
  const timers = attribute('particleTimers', 'vec2');
  const born = timers.x.toVar('diff');
  const life = oneMinus(max(timers.y.sub(now), 0).div(timers.y.sub(born))).toVar('life');
  ctx.particleLife = life;
  return posNode;
};
particleLifePlugin.node = 'positionNode';
particleLifePlugin.attributes = {
  particleTimers: {
    name: 'particleTimers',
    array: [],
    length: 2,
    defaultValue: [0, 0],
  },
};

export const particleTransformPlugin = (_posNode, _mat, ctx = {}) => {
  const scale = attribute('scale', 'vec3');
  const rot = attribute('rotation', 'vec4');
  const pos = attribute('position', 'vec3');
  if (ctx.billboard === true) {
    return billboardTransform(
      vec3(pos.xy, 0),
      cameraViewMatrix,
      ctx.particlePosition,
      scale.x.mul(oneMinus(ctx.particleLife)),
      ctx.particlePosition.xyz
    );
  }
  return applyQuat(rot, pos.mul(scale.mul(oneMinus(ctx.particleLife)))).add(ctx.particlePosition);
};
particleTransformPlugin.node = 'positionNode';

// ── Atlas Texture & Color Plugins ────────────────────────────────────────────

const sampleSpriteAtlas = Fn(([_col], builder) => {
  const atlas = attribute('atlas', 'vec4').toVar();
  const sampleUv = varying(vec2(atlas.xy.add(atlas.zw.mul(uv()))));
  const mapNode = uniformTexture(builder.material.map).onObjectUpdate((obj) => obj.material.map);
  return texture(mapNode, sampleUv);
});

const sampleUiSpriteAtlas = Fn(([_col], builder) => {
  const atlas = attribute('atlas', 'vec4').toVar();
  const alphaAttr = attribute('aOpacity', 'float').toVar();
  const sampleUv = varying(vec2(atlas.xy.add(atlas.zw.mul(vec2(uv().x, oneMinus(uv().y))))));
  const mapNode = uniformTexture(builder.material.map).onObjectUpdate((obj) => obj.material.map);
  const texel = texture(mapNode, sampleUv);
  texel.a.mulAssign(alphaAttr);
  const icolor = attribute('icolor', 'vec3').toVar();
  texel.rgb.mulAssign(icolor);
  return texel;
});

function computeAtlasRect(col, row, cols, rows) {
  const cellW = 1 / cols;
  const cellH = 1 / rows;
  return { x: col * cellW, y: row * cellH, z: cellW, w: cellH };
}

export const atlasColorPlugin = (colorNode) => sampleSpriteAtlas(colorNode);
atlasColorPlugin.node = 'colorNode';
atlasColorPlugin.modifiers = (particle) => {
  const col = Math.ceil(Math.random() * particle.atlasSize.x) - 1;
  const row = Math.ceil(Math.random() * particle.atlasSize.y) - 1;
  particle.atlas = computeAtlasRect(col, row, particle.atlasSize.x, particle.atlasSize.y);
};

export const uiAtlasColorPlugin = (colorNode) => sampleUiSpriteAtlas(colorNode);
uiAtlasColorPlugin.node = 'colorNode';

const tempParticleColor = new Color();

export const particleColorPlugin = (colorNode, material) => {
  const instCol = attribute('aColor', 'vec3').toVar('instanceColor');
  const finalCol = vec4(instCol.rgb.mul(colorNode.rgb), colorNode.a).toVar('finalColor');
  material.emissiveNode = mainScene.materialFogNode(finalCol);
  return finalCol;
};
particleColorPlugin.node = 'colorNode';
particleColorPlugin.modifiers = (particle) => {
  const idx = Math.floor(Math.random() * particle.particleColors.length);
  tempParticleColor.setHex(particle.particleColors[idx]);
  particle.aColor = [tempParticleColor.r, tempParticleColor.g, tempParticleColor.b];
};
particleColorPlugin.attributes = {
  aColor: {
    name: 'aColor',
    array: [],
    length: 3,
    defaultValue: [1, 1, 1],
  },
};

// ── 3D Simplex Derivative & Curl Noise Plugin ────────────────────────────────

const fastHash3D = (gridCell, v1Mask, v2Mask, hashX, hashY, hashZ) => {
  const OFFSET = vec2(50, 161);
  const DOMAIN = float(69);
  const SOMELARGEFLOATS = vec3(635.298681, 682.357502, 668.926525);
  const ZINC = vec3(48.500388, 65.294118, 63.934599);

  gridCell.xyz.assign(gridCell.xyz.sub(floor(gridCell.xyz.mul(div(1, DOMAIN))).mul(DOMAIN)));
  const gridCellInc1 = vec3(step(gridCell, vec3(DOMAIN.sub(1.5))).mul(gridCell.add(1))).toVar();
  const p = vec4(vec4(gridCell.xy, gridCellInc1.xy).add(OFFSET.xyxy)).toVar();
  p.mulAssign(p);
  const v1xyV2xy = vec4(mix(p.xyxy, p.zwzw, vec4(v1Mask.xy, v2Mask.xy))).toVar();
  p.assign(vec4(p.x, v1xyV2xy.xz, p.z).mul(vec4(p.y, v1xyV2xy.yw, p.w)));
  const lowzMod = vec3(div(1, SOMELARGEFLOATS.xyz.add(gridCell.zzz.mul(ZINC.xyz)))).toVar();
  const highzMod = vec3(div(1, SOMELARGEFLOATS.xyz.add(gridCellInc1.zzz.mul(ZINC.xyz)))).toVar();
  v1Mask.assign(select(v1Mask.z.lessThan(0.5), lowzMod, highzMod));
  v2Mask.assign(select(v2Mask.z.lessThan(0.5), lowzMod, highzMod));
  hashX.assign(fract(p.mul(vec4(lowzMod.x, v1Mask.x, v2Mask.x, highzMod.x))));
  hashY.assign(fract(p.mul(vec4(lowzMod.y, v1Mask.y, v2Mask.y, highzMod.y))));
  hashZ.assign(fract(p.mul(vec4(lowzMod.z, v1Mask.z, v2Mask.z, highzMod.z))));
};

const simplex3DGetCornerVectors = (p, pi, pi1, pi2, v1234X, v1234Y, v1234Z) => {
  const SKEWFACTOR = float(1 / 3);
  const UNSKEWFACTOR = float(1 / 6);
  const SIMPLEX_CORNER_POS = float(0.5);
  const SIMPLEX_TETRAHADRON_HEIGHT = float(0.7071067811865476);

  p.mulAssign(SIMPLEX_TETRAHADRON_HEIGHT);
  pi.assign(floor(p.add(dot(p, vec3(SKEWFACTOR)))));
  const x0 = vec3(p.sub(pi).add(dot(pi, vec3(UNSKEWFACTOR)))).toVar();
  const g = vec3(step(x0.yzx, x0.xyz)).toVar();
  const l = vec3(sub(1, g)).toVar();
  pi1.assign(min(g.xyz, l.zxy));
  pi2.assign(max(g.xyz, l.zxy));
  const x1 = vec3(x0.sub(pi1).add(UNSKEWFACTOR)).toVar();
  const x2 = vec3(x0.sub(pi2).add(SKEWFACTOR)).toVar();
  const x3 = vec3(x0.sub(SIMPLEX_CORNER_POS)).toVar();
  v1234X.assign(vec4(x0.x, x1.x, x2.x, x3.x));
  v1234Y.assign(vec4(x0.y, x1.y, x2.y, x3.y));
  v1234Z.assign(vec4(x0.z, x1.z, x2.z, x3.z));
};

const simplexPerlin3DDeriv = Fn(([inputPos]) => {
  const p = vec3(inputPos).toVar();
  const pi = vec3().toVar();
  const pi1 = vec3().toVar();
  const pi2 = vec3().toVar();
  const vX = vec4().toVar();
  const vY = vec4().toVar();
  const vZ = vec4().toVar();
  simplex3DGetCornerVectors(p, pi, pi1, pi2, vX, vY, vZ);

  const hX = vec4().toVar();
  const hY = vec4().toVar();
  const hZ = vec4().toVar();
  fastHash3D(pi, pi1, pi2, hX, hY, hZ);
  hX.subAssign(0.49999);
  hY.subAssign(0.49999);
  hZ.subAssign(0.49999);

  const norm = vec4(inverseSqrt(hX.mul(hX).add(hY.mul(hY)).add(hZ.mul(hZ)))).toVar();
  hX.mulAssign(norm);
  hY.mulAssign(norm);
  hZ.mulAssign(norm);

  const gradResults = vec4(hX.mul(vX).add(hY.mul(vY)).add(hZ.mul(vZ))).toVar();
  const m = vec4(vX.mul(vX).add(vY.mul(vY)).add(vZ.mul(vZ))).toVar();
  m.assign(max(sub(0.5, m), 0));
  const m2 = vec4(m.mul(m)).toVar();
  const m3 = vec4(m.mul(m2)).toVar();
  const temp = vec4(float(-6).mul(m2).mul(gradResults)).toVar();

  const dx = float(dot(temp, vX).add(dot(m3, hX))).toVar();
  const dy = float(dot(temp, vY).add(dot(m3, hY))).toVar();
  const dz = float(dot(temp, vZ).add(dot(m3, hZ))).toVar();
  return vec3(dx, dy, dz).mul(float(37.837227241611316));
}).setLayout({
  name: 'SimplexPerlin3D_Deriv',
  type: 'vec3',
  inputs: [{ name: 'P', type: 'vec3' }],
});

const DEFAULT_CURL_OPTS = {
  noise: {
    curlPower: 0.5,
    curlDomain: 1,
    curlSpeed: 0.1,
    curlSpeedVariation: 0.1,
  },
};

export const curlNoisePlugin = (posNode, _mat, ctx = {}) => {
  const cfg = { ...DEFAULT_CURL_OPTS, ...ctx };
  const curlPower = float(cfg.noise.curlPower);
  const curlDomain = float(cfg.noise.curlDomain);
  const curlSpeed = float(cfg.noise.curlSpeed);
  const curlSpeedVar = float(cfg.noise.curlSpeedVariation);
  const timer = reference('value', 'float', globals.timer);

  const speedJitter = float(timer)
    .mul(
      curlSpeed.add(
        curlSpeedVar.mul(
          hash(
            vec2(ctx.particlePosition.x.add(ctx.particlePosition.y.add(ctx.particlePosition.z))).mul(40)
          )
        )
      )
    )
    .toVar();

  const sampleA = vec3(ctx.particlePosition).add(vec3(speedJitter).mul(curlDomain)).toVar();
  const sampleB = vec3().add(sampleA).add(vec3(31.341, -43.23, 12.34)).toVar();
  const sampleC = vec3().add(sampleA).add(vec3(-231.341, 124.23, -54.34)).toVar();

  const derivX = simplexPerlin3DDeriv(sampleA).toVar('derivX');
  const derivY = simplexPerlin3DDeriv(sampleB).toVar('derivY');
  const derivZ = simplexPerlin3DDeriv(sampleC).toVar('derivZ');

  const curlDir = vec3(
    derivZ.y.sub(derivY.z),
    derivX.z.sub(derivZ.x),
    derivY.x.sub(derivX.y)
  ).toVar('curlDir');

  ctx.particlePosition = ctx.particlePosition.add(curlDir.mul(curlPower)).toVar();
  return posNode;
};
curlNoisePlugin.node = 'positionNode';

// ── Particle Modifiers ───────────────────────────────────────────────────────

const tempWorldPos = new Vector3();
const localFrameParent = new Object3D();
const localFrameChild = new Object3D();
localFrameParent.add(localFrameChild);

export class PositionModifier {
  constructor(options = {}) {
    this._currentFrame = -1;
    this.opts = options;
    this.setup();
  }

  setup() {
    this.offset = this.opts.offset || { x: 0, y: 0, z: 0 };
    this.randomOffset = this.opts.randomOffset || { x: 0, y: 0, z: 0 };
    this.minRandomOffset = this.opts.minRandomOffset || { x: 0, y: 0, z: 0 };
    this.useWorld = this.opts.useWorld ?? true;
    this.random = this.opts.random || { x: 0, y: 0, z: 0 };
    this.minRadius = Math.sqrt(
      this.minRandomOffset.x ** 2 + this.minRandomOffset.y ** 2 + this.minRandomOffset.z ** 2
    );
    this.additionalRadius = Math.sqrt(
      (this.randomOffset.x / 2) ** 2 +
        (this.randomOffset.y / 2) ** 2 +
        (this.randomOffset.z / 2) ** 2
    );
    this.maxRadius = this.minRadius + this.additionalRadius;
  }

  update(particle, source) {
    if (this.useWorld === false && source != null) {
      if (particle.frame !== this._currentFrame) {
        if (source.matrixWorld != null) {
          localFrameParent.position.copy(particle.position);
          localFrameParent.rotation.copy(source.rotation);
        } else {
          localFrameParent.position.copy(source.position);
          localFrameParent.rotation.set(0, source.rotationY + Math.PI, 0);
        }
        this._currentFrame = particle.frame;
      }
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      const r = this.minRadius + Math.random() * this.additionalRadius;
      const rx = r * Math.sin(phi) * Math.cos(theta);
      const ry = r * Math.cos(phi);
      const rz = r * Math.sin(phi) * Math.sin(theta);

      localFrameChild.position.set(this.offset.x + rx, this.offset.y + ry, this.offset.z + rz);
      localFrameChild.getWorldPosition(tempWorldPos);
      particle.position.x = tempWorldPos.x;
      particle.position.y = tempWorldPos.y;
      particle.position.z = tempWorldPos.z;
    } else {
      particle.position.x += this.offset.x;
      particle.position.y += this.offset.y;
      particle.position.z += this.offset.z;
    }
  }
}

export class ScaleModifier {
  constructor(options = {}) {
    this.min = options.min ?? 0.1;
    this.max = options.max ?? 1;
  }

  update(particle) {
    particle.scale.x += this.min + Math.random() * (this.max - this.min);
    particle.scale.y += this.min + Math.random() * (this.max - this.min);
    particle.scale.z += this.min + Math.random() * (this.max - this.min);
  }
}

// ── Instanced Particle System ────────────────────────────────────────────────

export class ParticleSystem extends Object3D {
  constructor(options = {}) {
    super();
    this.mesh = null;
    this.instancedMesh = null;
    this.timeAccumulator = 0;
    this.instances = [];
    this.prePlugin = null;
    this.plugins = [];
    this.instantSpawn = false;
    this.perpetualLife = false;
    this.frame = -1;
    this.autoSpawn = false;
    this.autoSpawnRate = 20;
    this.source = null;
    this.debug = false;
    this.lifeSpan = 1;
    this._active = false;

    if (options.autoSpawnRate != null) this.autoSpawnRate = options.autoSpawnRate;
    if (options.overridePlugins != null) this.overridePlugins = true;
    if (options.source != null) this.source = options.source;
    if (options.lifeSpan != null) this.lifeSpan = options.lifeSpan;
    if (options.spawnCondition != null) this.spawnCondition = options.spawnCondition;
    if (options.debug === true) this.debug = true;

    this.opts = options;
    this.plugins = [];
    if (this.overridePlugins !== true) this.plugins.push(particleLifePlugin);
    this.modifiers = options.modifiers ?? [];
    this.plugins.push(...(options.plugins ?? []));
    if (this.overridePlugins !== true) this.plugins.push(particleTransformPlugin);

    const primitive = options.primitive || new PlaneGeometry(1, 1, 1, 1);
    const material = new InstancedNodeMaterial({
      opacity: 1,
      transparent: true,
      plugins: this.plugins,
      side: DoubleSide,
      billboard: options.billboard || false,
      noise: options.noise || null,
      lines: options.lines || null,
      overridePlugins: this.overridePlugins,
    });
    if (options.baseMaterial != null) {
      material.copy(options.baseMaterial);
    }

    this.atlasSize = options.atlasSize ?? { x: 1, y: 1 };
    this.particleColors = options.particleColors ?? [0xffffff];

    const geometry = new CustomInstancedGeometry(primitive, {
      plugins: this.plugins,
      rotation: true,
      scale: true,
      atlas: options.atlas ?? false,
      transparencySorting: false,
      useSorting: false,
      useFrustumCulling: false,
      useNormal: true,
      name: 'particle_geometry',
    });

    this.instancedMesh = new InstancedMeshWrapper(geometry, material, { type: 'particle' });
    this.add(this.instancedMesh);
  }

  set active(value) {
    this._active = Boolean(value);
    if (value === true) {
      this.addEvents();
    } else {
      this.removeEvents();
    }
  }

  get active() {
    return this._active;
  }

  onFrame(dt) {
    this._maximumSpawn = Math.ceil(this.autoSpawnRate * this.lifeSpan);
    if ((this.autoSpawn || (this.spawnCondition && this.spawnCondition())) && this.instancedMesh) {
      const interval = 1 / this.autoSpawnRate;
      this.timeAccumulator = Math.min(this.timeAccumulator + dt, 5);
      while (this.timeAccumulator >= interval) {
        this.spawn(this.opts);
        this.timeAccumulator -= interval;
      }
    }
    this.frame++;
  }

  spawn(opts) {
    if (!this.instancedMesh) return;
    const cfg = opts == null ? this.opts : opts;

    const particle = {
      frame: this.frame,
      plugins: this.plugins,
      position: {
        x: this.source ? this.source.position.x : cfg?.position?.x ?? 0,
        y: this.source ? this.source.position.y : cfg?.position?.y ?? 0,
        z: this.source ? this.source.position.z : cfg?.position?.z ?? 0,
      },
      rotation: {
        x: cfg?.rotation?.x ?? 0,
        y: cfg?.rotation?.y ?? 0,
        z: cfg?.rotation?.z ?? 0,
      },
      opacity: cfg?.opacity ?? 1,
      scale: {
        x: cfg?.scale?.x ?? 1,
        y: cfg?.scale?.y ?? 1,
        z: cfg?.scale?.z ?? 1,
      },
      atlasSize: this.atlasSize,
      particleColors: this.particleColors,
    };

    for (let i = 0; i < this.plugins.length; i++) {
      if (this.plugins[i].modifiers != null) {
        this.plugins[i].modifiers(particle);
      }
    }
    for (let i = 0; i < this.modifiers.length; i++) {
      if (this.modifiers[i].update != null) {
        this.modifiers[i].update(particle, this.source);
      }
    }

    particle.particleTimers = [globals.timer.value, globals.timer.value + this.lifeSpan];
    const proxy = this.instancedMesh.add(particle);
    if (proxy != null) {
      proxy.bornTime = globals.timer.value;
      proxy.endTime = globals.timer.value + this.lifeSpan;
      this.instances.push(proxy);
      if (this.perpetualLife !== true) {
        this.limitInstances();
      }
    }
  }

  limitInstances() {
    while (this.instances.length > this._maximumSpawn) {
      this.instancedMesh.remove(this.instances[0]);
      this.instances.shift();
    }
  }

  addEvents() {
    if (this.updateEvent == null) {
      this.updateEvent = this.onFrame.bind(this);
      eventBus.on(Events.PRE_UPDATE, this.updateEvent);
    }
  }

  reset() {
    this.instancedMesh.reset();
    this.instances = [];
  }

  removeEvents() {
    if (this.updateEvent != null) {
      eventBus.off(Events.PRE_UPDATE, this.updateEvent);
      this.updateEvent = null;
    }
  }

  dispose() {
    this.active = false;
    this.instancedMesh.dispose();
  }
}

// ── Emoji Particle Trail Emitter ─────────────────────────────────────────────

let emojiAtlasTex = null;

export class EmojiParticles extends Object3D {
  static async preload() {
    emojiAtlasTex = await assetLoader.loadTextureAsync('/textures/atlasemoji.png');
    emojiAtlasTex.generateMipmaps = false;
  }

  constructor(source, spawnCondition = null) {
    super();
    this.particles = new ParticleSystem({
      debug: true,
      source,
      lifeSpan: 5,
      billboard: true,
      baseMaterial: new MeshBasicNodeMaterial({
        color: 0xffffff,
        map: emojiAtlasTex,
        blending: NoBlending,
        transparent: true,
        side: FrontSide,
      }),
      spawnCondition,
      plugins: [curlNoisePlugin, atlasColorPlugin, particleColorPlugin, cameraProximityFadePlugin],
      modifiers: [
        new PositionModifier({
          offset: { x: 0, y: 0, z: 9 },
          random: { x: 0, y: 0, z: 0 },
          useWorld: false,
        }),
        new ScaleModifier({ min: 0.1, max: 0.7 }),
      ],
      noise: {
        curlPower: 1,
        curlDomain: 0.35,
        curlSpeed: 0.5,
        curlSpeedVariation: 0.2,
      },
      scale: { x: 0.2, y: 0.2, z: 0.2 },
      atlas: true,
      atlasSize: { x: 2, y: 2 },
      particleColors: [0xff0033, 0xffffff, 0x3180ff],
    });
    this.particles.autoSpawn = false;
    this.add(this.particles);
  }

  set active(value) {
    this.particles.active = value;
  }

  get active() {
    return this.particles.active;
  }

  dispose() {
    this.particles.dispose();
  }
}
