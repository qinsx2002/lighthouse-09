import { Mesh, MeshBasicNodeMaterial, PlaneGeometry, RepeatWrapping } from 'three/webgpu';
import { color, min, oneMinus, reflector, texture, uv, vec4 } from 'three/tsl';
import { IS_MOBILE, runtimeFlags } from '../config/env.js';
import { assetLoader } from '../engine/AssetLoader.js';
import { mainScene } from '../engine/MainScene.js';
import { collisionManager } from '../engine/CollisionManager.js';

const FLOOR_SCALE_MULTIPLIER = 5;
const FLOOR_SIZE = 5000 * FLOOR_SCALE_MULTIPLIER;

function resolveInitialReflectionScale() {
  if (runtimeFlags.lowPowerMode) return 0.25;
  if (IS_MOBILE) return 0.5;
  return 0.75;
}

export class ReflectiveFloor extends Mesh {
  constructor() {
    const bumpTex = assetLoader.loadTexture('/textures/bump-floor_fxrdig.jpg');
    bumpTex.wrapS = RepeatWrapping;
    bumpTex.wrapT = RepeatWrapping;

    const distortedUv = uv().mul(100 * FLOOR_SCALE_MULTIPLIER);
    const uvOffset = texture(bumpTex, distortedUv).yx.mul(2).sub(1).mul(0.01);

    const initialScale = resolveInitialReflectionScale();
    const floorReflector = reflector({ resolutionScale: initialScale });
    floorReflector.target.rotateX(-Math.PI / 2);
    floorReflector.uvNode = floorReflector.uvNode.add(uvOffset);
    mainScene.add(floorReflector.target);

    const fineMask = texture(bumpTex, uv().mul(500 * FLOOR_SCALE_MULTIPLIER));
    const coarseMask = texture(bumpTex, uv().mul(100 * FLOOR_SCALE_MULTIPLIER));

    const material = new MeshBasicNodeMaterial();
    const maskedReflection = floorReflector.mul(
      oneMinus(fineMask.g).mul(min(1, oneMinus(coarseMask.r.mul(1))))
    );

    material.colorNode = vec4(0, 0, 0, 1);
    material.emissiveNode = mainScene.materialFogNode(
      maskedReflection.mul(color(uv(), 1)).mul(0.6)
    );

    // 1x1 细分（2 三角形替代 20x20=800 三角形），视觉与碰撞完全等价
    super(new PlaneGeometry(FLOOR_SIZE, FLOOR_SIZE, 1, 1), material);
    this.floorReflector = floorReflector;
    this._reflectionEnabled = true;
    this.geometry.rotateX(-Math.PI / 2);
    collisionManager.add(this.geometry);
  }

  // WORKS / INFO 等地板完全不可见的状态关闭实时反射 Pass，直接省去第二遍全场景绘制
  setReflectionEnabled(enabled) {
    const next = Boolean(enabled);
    if (this._reflectionEnabled === next) return;
    this._reflectionEnabled = next;
    this.visible = next;
    if (this.floorReflector?.target) {
      this.floorReflector.target.visible = next;
    }
  }

  setResolutionScale(scale) {
    const baseNode = this.floorReflector?._reflectorBaseNode;
    if (!baseNode || typeof scale !== 'number') return;
    const clamped = Math.max(0.2, Math.min(1, scale));
    if (Math.abs(baseNode.resolutionScale - clamped) > 0.01) {
      baseNode.resolutionScale = clamped;
    }
  }
}
