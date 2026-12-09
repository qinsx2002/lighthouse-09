import { Mesh, MeshBasicNodeMaterial, PlaneGeometry, RepeatWrapping } from 'three/webgpu';
import { color, min, oneMinus, reflector, texture, uv, vec4 } from 'three/tsl';
import { assetLoader } from '../engine/AssetLoader.js';
import { mainScene } from '../engine/MainScene.js';
import { collisionManager } from '../engine/CollisionManager.js';

const FLOOR_SCALE_MULTIPLIER = 5;

export class ReflectiveFloor extends Mesh {
  constructor() {
    const bumpTex = assetLoader.loadTexture('/textures/bump-floor_fxrdig.jpg');
    bumpTex.wrapS = RepeatWrapping;
    bumpTex.wrapT = RepeatWrapping;

    const distortedUv = uv().mul(100 * FLOOR_SCALE_MULTIPLIER);
    const uvOffset = texture(bumpTex, distortedUv).yx.mul(2).sub(1).mul(0.01);

    const floorReflector = reflector({ resolutionScale: 0.75 });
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
    material.emissiveNode = mainScene.materialFogNode(maskedReflection.mul(color(uv(), 1)).mul(0.6));

    super(
      new PlaneGeometry(5000 * FLOOR_SCALE_MULTIPLIER, 5000 * FLOOR_SCALE_MULTIPLIER, 20, 20),
      material
    );
    this.geometry.rotateX(-Math.PI / 2);
    collisionManager.add(this.geometry);
  }
}
