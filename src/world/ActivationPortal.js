import { Group, Mesh } from 'three/webgpu';
import {
  Fn,
  attribute,
  cameraPosition,
  cameraViewMatrix,
  cross,
  float,
  int,
  modelWorldMatrix,
  normalize,
  uniform,
  uv,
  vec3,
} from 'three/tsl';
import gsap from 'gsap';
import { eventBus, Events } from '../config/events.js';
import { PluginBasicNodeMaterial } from '../graphics/NodeMaterialPlugins.js';
import { createRoundedRectGeometry } from '../graphics/RoundedRectGeometry.js';
import { player } from '../player/Player.js';
import { SpeedLines } from './SpeedLines.js';

function lerp(a, b, t) {
  return a * (1 - t) + b * t;
}

function inverseLerpClamped(a, b, x) {
  if (a === b) return x <= a ? 0 : 1;
  return Math.max(0, Math.min(1, (x - a) / (b - a)));
}

export function easeInOutQuad(t) {
  return t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
}

// ── Progress Fill Mask Shader Plugin ─────────────────────────────────────────

const progressMaskFn = Fn(([col], builder) => {
  const progress = uniform(builder.material.transition).onObjectUpdate(
    (obj) => obj.material.transition
  );
  return col.mul(uv().x.lessThan(progress));
});

export const activationProgressPlugin = (colorNode) => progressMaskFn(colorNode);
activationProgressPlugin.node = 'colorNode';

// ── World Billboard Offset Shader Plugin ─────────────────────────────────────

const billboardOffsetVec = (localPos, worldOrigin, scaleVal, zBias) => {
  const bias = vec3(zBias).toVar();
  const s = float(scaleVal).toVar();
  const origin = vec3(worldOrigin).toVar();
  const lp = vec3(localPos).toVar();

  const camZ = vec3(
    cameraViewMatrix.element(int(0)).element(int(2)),
    cameraViewMatrix.element(int(1)).element(int(2)),
    cameraViewMatrix.element(int(2)).element(int(2))
  );
  const lookPt = vec3(cameraPosition.add(camZ.mul(3000))).toVar();
  const forward = vec3(normalize(lookPt.sub(origin))).toVar();
  const camY = vec3(
    cameraViewMatrix.element(int(0)).element(int(1)),
    cameraViewMatrix.element(int(1)).element(int(1)),
    cameraViewMatrix.element(int(2)).element(int(1))
  ).toVar();
  const right = vec3(cross(camY, forward)).toVar();
  const up = vec3(cross(forward, right)).toVar();

  return vec3(right.mul(lp.x).mul(s).add(up.mul(lp.y).mul(s)).add(bias.mul(forward))).toVar();
};

export const billboardLabelPlugin = () => {
  const pos = attribute('position', 'vec3');
  const worldOrigin = modelWorldMatrix.element(int(3)).xyz;
  return billboardOffsetVec(vec3(pos.xy, 0), worldOrigin, 1, vec3(-0.02, -0.02, -0.02));
};
billboardLabelPlugin.node = 'positionNode';

// ── Rounded Progress Backdrop Helper ─────────────────────────────────────────

export function createPortalBackdropMesh(textMesh, tag, hexColor = 0xff0022) {
  const bbox = textMesh.mesh.geometry.boundingBox;
  const geo = createRoundedRectGeometry(
    bbox.max.x - bbox.min.x + 1.2,
    bbox.max.y - bbox.min.y + 0.4,
    0.33,
    10
  );
  const mat = new PluginBasicNodeMaterial({
    color: hexColor,
    transparent: true,
    opacity: 0.8,
    plugins: [activationProgressPlugin, billboardLabelPlugin],
  });
  mat.transition = 0;

  const mesh = new Mesh(geo, mat);
  mesh.geometry.computeBoundingBox();
  mesh.position.z -= 0.01;
  mesh._data = tag;
  textMesh.add(mesh);
  textMesh.raycastMesh = mesh;
  return mesh;
}

// ── Swirling Energy Activation Ring ──────────────────────────────────────────

export class ActivationRing extends Group {
  constructor() {
    super();
    this.animated = false;

    eventBus.on(Events.PRE_UPDATE, () => {
      this.checkDistance();
    });

    this.circleLines = new SpeedLines({
      source: this,
      definition: 30,
      lifeSpan: 1,
      lineLength: 3,
      useBorderScale: 1,
      autoSpawnRate: 20,
      autoSpawn: true,
      directionSpeed: 20,
      useOscillation: true,
      lineWidth: 0.25,
      useDefaultSpawnCondition: false,
      particlesColors: [0xaa0011],
      particlesModifierConfig: {
        offset: { x: 0, y: 0, z: 0 },
        random: { x: 0, y: 0, z: 0 },
        randomOffset: { x: 0, y: 2, z: 0 },
        minRandomOffset: { x: 0, y: 0, z: 0 },
        useWorld: false,
      },
    });
    this.add(this.circleLines);
    this.circleLines.reset();
    this.circleLines.active = true;
  }

  animateIn() {
    if (this.animated) return;
    if (this.tween) this.tween.kill();
    this.circleLines.particles.particleColors = [0xff0000, 0xffffff];
    this.tween = gsap.to(this.circleLines.particlesModifierConfig.randomOffset, {
      duration: 0.1,
      y: 6,
      onUpdate: () => {
        this.circleLines.particlePositionModifier.setup();
      },
    });
    this.animated = true;
  }

  checkDistance() {
    if (this.animated === true || !player.avatar) return;
    const pos = player.avatar.position;
    const dist = Math.sqrt((pos.x - this.position.x) ** 2 + (pos.z - this.position.z) ** 2);
    const height = lerp(20, 2, inverseLerpClamped(30, 20, dist));
    this.circleLines.particlesModifierConfig.randomOffset.y = height;
    this.circleLines.particlePositionModifier.setup();
  }

  animateOut() {
    if (!this.animated) return;
    if (this.tween) this.tween.kill();
    this.circleLines.particles.particleColors = [0xff0000];
    this.tween = gsap.to(this.circleLines.particlesModifierConfig.randomOffset, {
      duration: 0.1,
      y: 2,
      onUpdate: () => {
        this.circleLines.particlePositionModifier.setup();
      },
    });
    this.animated = false;
  }
}
