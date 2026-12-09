import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  FrontSide,
  MeshBasicNodeMaterial,
  Object3D,
  Uint16BufferAttribute,
  Vector3,
} from 'three/webgpu';
import {
  Fn,
  If,
  attribute,
  cameraProjectionMatrix,
  cos,
  float,
  hash,
  max,
  min,
  mix,
  modelViewMatrix,
  normalize,
  oneMinus,
  positionView,
  reference,
  sin,
  smoothstep,
  uniform,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import { AppState, appState } from '../config/states.js';
import { globals } from '../engine/Globals.js';
import { player } from '../player/Player.js';
import { ParticleSystem, PositionModifier, particleColorPlugin } from './ParticleSystem.js';

function stretchAlongDir(pos, _z, dir, length) {
  pos.assign(vec3(pos.x.mul(length)).mul(dir).mul(10));
}

const linearDisplacement = Fn(([_pos, _base, dir, life, speed]) => {
  const out = vec3(0, 0, 0).toVar();
  out.assign(life.mul(dir.mul(speed))).toVar();
  return out;
});

const orbitalDisplacement = Fn(([_pos, base, _dir, life, _speed, _osc, randSeed]) => {
  const out = vec3(0, 0, 0).toVar();
  const angle = life.add(base.x).add(hash(randSeed.mul(2))).mul(5).toVar();
  const radius = hash(randSeed).mul(1).add(3);
  out.assign(vec3(radius.mul(cos(angle)), float(0), radius.mul(sin(angle))));
  return out;
});

const clipToAspectNdc = Fn(([clipPos, aspect]) => {
  const asp = float(aspect).toVar();
  const v = vec4(clipPos).toVar();
  const ndc = vec2(v.xy.div(v.w)).toVar('ndc');
  return vec2(ndc.x.mul(asp), ndc.y).toVar('res');
}).setLayout({
  name: 'fix',
  type: 'vec2',
  inputs: [
    { name: 'i', type: 'vec4' },
    { name: 'aspect', type: 'float' },
  ],
});

const ribbonVertexBuilder = Fn((_inputs, builder) => {
  const widthRes = uniform(builder.material.widthResolution).onObjectUpdate(
    (obj) => obj.material.widthResolution
  );
  const lineWidth = uniform(builder.material.lineWidth).onObjectUpdate(
    (obj) => obj.material.lineWidth
  );
  const directionSpeed = uniform(builder.material.directionSpeed).onObjectUpdate(
    (obj) => obj.material.directionSpeed
  );
  const useOscillation = uniform(builder.material.useOscillation).onObjectUpdate(
    (obj) => obj.material.useOscillation
  );
  const useBorderScale = uniform(builder.material.useBorderScale).onObjectUpdate(
    (obj) => obj.material.useBorderScale
  );
  const lineLength = uniform(builder.material.lineLength).onObjectUpdate(
    (obj) => obj.material.lineLength
  );

  const stepRange = float(1).div(widthRes.sub(1)).toVar('range');
  const offset = attribute('offset', 'vec3').toVar();
  const now = reference('value', 'float', globals.timer);
  const timers = attribute('particleTimers', 'vec2');
  const born = timers.x.toVar('diff');
  const life = oneMinus(max(timers.y.sub(now), 0).div(timers.y.sub(born))).toVar('life');
  const aspect = globals.aspect.toVar('aspect');
  const mvp = cameraProjectionMatrix.mul(modelViewMatrix).toVar('mvpMatrix');

  const aPos = attribute('position', 'vec3').toVar('aPosition');
  const dir = attribute('particleDirection', 'vec3').toVar('direction');
  const randSeed = attribute('particleRandom', 'float').toVar();

  const isGrowing = life.lessThan(0.5).toVar('growPhase');
  const growLife = min(life.mul(2), 1).toVar('growLife');
  const hideLife = min(life.sub(0.5).mul(2), 1).toVar('hideLife');
  const phase = isGrowing.select(growLife, hideLife).toVar('sinLife');
  const minT = isGrowing.select(0, phase);
  const maxT = isGrowing.select(phase, 1);

  const along = smoothstep(minT, maxT, min(max(aPos.x, minT), maxT));
  const baseCur = vec3(min(max(aPos.x, minT), maxT), 0, 0).toVar('baseP');
  const basePrev = vec3(min(max(aPos.x.sub(stepRange), minT), maxT), 0, 0).toVar('basePreviousP');
  const baseNext = vec3(min(max(aPos.x.add(stepRange), minT), maxT), 0, 0).toVar('baseNextP');

  const curPos = baseCur.toVar('cPosition');
  const prevPos = basePrev.toVar('pp2');
  const nextPos = baseNext.toVar('pp3');

  If(useOscillation.equal(0), () => {
    stretchAlongDir(curPos, aPos.z, dir, lineLength);
    stretchAlongDir(prevPos, aPos.z, dir, lineLength);
    stretchAlongDir(nextPos, aPos.z, dir, lineLength);

    curPos.addAssign(offset.add(linearDisplacement(curPos, baseCur, dir, life, directionSpeed)));
    prevPos.addAssign(offset.add(linearDisplacement(prevPos, basePrev, dir, life, directionSpeed)));
    nextPos.addAssign(offset.add(linearDisplacement(nextPos, baseNext, dir, life, directionSpeed)));
  }).Else(() => {
    curPos.addAssign(
      offset.add(orbitalDisplacement(curPos, baseCur, dir, life, directionSpeed, useOscillation, randSeed))
    );
    prevPos.addAssign(
      offset.add(orbitalDisplacement(prevPos, basePrev, dir, life, directionSpeed, useOscillation, randSeed))
    );
    nextPos.addAssign(
      offset.add(orbitalDisplacement(nextPos, baseNext, dir, life, directionSpeed, useOscillation, randSeed))
    );
  });

  const clipCur = mvp.mul(vec4(curPos, 1)).toVar();
  const clipPrev = mvp.mul(vec4(prevPos, 1)).toVar();
  const clipNext = mvp.mul(vec4(nextPos, 1)).toVar();

  const ndcCur = clipToAspectNdc(clipCur, aspect).toVar('currentP');
  const ndcPrev = clipToAspectNdc(clipPrev, aspect).toVar('prevP');
  const ndcNext = clipToAspectNdc(clipNext, aspect).toVar('nextP');

  const width = float(lineWidth).mul(mix(1, sin(along.mul(Math.PI)), useBorderScale)).toVar('w');
  const dirA = normalize(ndcCur.sub(ndcPrev)).toVar('dir1');
  const dirB = normalize(ndcNext.sub(ndcCur)).toVar('dir2');
  const tangent = normalize(dirA.add(dirB)).toVar('dir');
  const normal = vec4(tangent.y.negate(), tangent.x, 0, 1).toVar('normal');
  normal.xy.mulAssign(width.mul(0.5));
  normal.x.divAssign(aspect);

  positionView.assign(modelViewMatrix.mul(curPos));
  clipCur.xy.addAssign(normal.xy.mul(aPos.y));
  return clipCur;
});

let cachedRibbonVertexNode = null;

const speedLineVertexPlugin = (vNode, material, ctx = {}) => {
  if (cachedRibbonVertexNode == null) {
    cachedRibbonVertexNode = ribbonVertexBuilder(vNode, material, ctx);
  }
  return cachedRibbonVertexNode;
};
speedLineVertexPlugin.node = 'vertexNode';
speedLineVertexPlugin.attributes = {
  particleTimers: { name: 'particleTimers', array: [], length: 2, defaultValue: [0, 0] },
  particleDirection: { name: 'particleDirection', array: [], length: 3, defaultValue: [0, 0, 0] },
  particleRandom: { name: 'particleRandom', array: [], length: 1, defaultValue: [0] },
};

const tempDir = new Vector3();

class DirectionModifier {
  constructor() {
    this._currentFrame = -1;
  }

  update(particle, source) {
    if (this._currentFrame !== particle.frame && source?.getWorldDirection) {
      source.getWorldDirection(tempDir);
      this._currentFrame = particle.frame;
    }
    particle.particleDirection = [tempDir.x, tempDir.y, tempDir.z];
    particle.particleRandom = [Math.random() * 1000];
  }
}

const DEFAULT_SPEED_LINE_COLORS = [0xff0033, 0x8d0033, 0x3c0033, 0x730017, 0x3f000d];

export class SpeedLines extends Object3D {
  constructor(options = {}) {
    super();
    this.lineWidth = options?.lineWidth ?? 0.1;
    this.source = options?.source || player.capsule;
    this.definition = options?.definition || 20;
    this.lifeSpan = options?.lifeSpan || 0.5;
    this.autoSpawnRate = options?.autoSpawnRate || 50;
    this.autoSpawn = options?.autoSpawn || false;
    this.useDefaultSpawnCondition =
      options?.useDefaultSpawnCondition != null ? options.useDefaultSpawnCondition : true;
    this.particlesColors = options?.particlesColors || DEFAULT_SPEED_LINE_COLORS;
    this.directionSpeed = options?.directionSpeed || 20;
    this.useOscillation = options?.useOscillation != null ? options.useOscillation : false;
    this.lineLength = options?.lineLength || 10;
    this.useBorderScale = options?.useBorderScale != null ? options.useBorderScale : 1;
    this.spawnCondition = options?.spawnCondition || null;
    this.particlesModifierConfig = options?.particlesModifierConfig || {
      offset: { x: 0, y: 1, z: -20 },
      random: { x: 0, y: 0, z: 0 },
      randomOffset: { x: 20, y: 20, z: 10 },
      minRandomOffset: { x: 25, y: 25, z: 0 },
      useWorld: false,
    };

    this.init();
  }

  init() {
    this.particlePositionModifier = new PositionModifier(this.particlesModifierConfig);
    const modifiers = [this.particlePositionModifier, new DirectionModifier()];

    this.particles = new ParticleSystem({
      source: this.source,
      primitive: this.getPrimitive(),
      lifeSpan: this.lifeSpan,
      autoSpawnRate: this.autoSpawnRate,
      overridePlugins: true,
      baseMaterial: new MeshBasicNodeMaterial({
        color: 0xffffff,
        transparent: true,
        blending: AdditiveBlending,
        side: FrontSide,
      }),
      spawnCondition: this.spawnCondition
        ? this.spawnCondition
        : this.useDefaultSpawnCondition
        ? () => {
            if (appState.current === AppState.VOID) return true;
            if (player?.controls?.actualVelocity != null) {
              return player.controls.actualVelocity.length() > 0.1;
            }
            return false;
          }
        : null,
      plugins: [speedLineVertexPlugin, particleColorPlugin],
      modifiers,
      particleColors: this.particlesColors,
      lines: { width: this.definition },
    });

    const mat = this.particles.instancedMesh.material;
    mat.widthResolution = this.definition;
    mat.lineWidth = this.lineWidth;
    mat.directionSpeed = this.directionSpeed;
    mat.useOscillation = this.useOscillation === true ? 1 : 0;
    mat.useBorderScale = this.useBorderScale;
    mat.lineLength = this.lineLength;

    this.particles.frustumCulled = false;
    this.particles.autoSpawn = this.autoSpawn;
    this.add(this.particles);
  }

  getPrimitive() {
    const geometry = new BufferGeometry();
    const positions = new Float32Array(this.definition * 6);
    const step = 1 / (this.definition - 1);

    let offset = 0;
    let idx = 0;
    while (offset < positions.length) {
      positions[offset] = step * idx;
      positions[offset + 1] = 1;
      positions[offset + 2] = idx;
      positions[offset + 3] = step * idx;
      positions[offset + 4] = -1;
      positions[offset + 5] = idx;
      idx++;
      offset += 6;
    }

    const indices = [];
    const segs = positions.length / 6;
    for (let i = 0; i < segs - 1; i++) {
      const base = i * 2;
      indices.push(base, base + 1, base + 2);
      indices.push(base + 2, base + 1, base + 3);
    }

    geometry.setIndex(new Uint16BufferAttribute(new Uint16Array(indices), 1));
    geometry.setAttribute('position', new BufferAttribute(positions, 3));
    return geometry;
  }

  set active(value) {
    this.particles.active = value;
  }

  get active() {
    return this.particles.active;
  }

  reset() {
    this.particles.reset();
  }
}
