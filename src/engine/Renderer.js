import { WebGPURenderer, SRGBColorSpace } from 'three/webgpu';
import { canvas, PIXEL_RATIO, IS_FIREFOX, IS_IOS, IS_MOBILE, IS_DEBUG } from '../config/env.js';

let rendererInstance = null;

if (canvas != null) {
  rendererInstance = new WebGPURenderer({
    canvas,
    antialias: PIXEL_RATIO === 1,
    forceWebGL: Boolean(IS_FIREFOX || (IS_IOS && IS_MOBILE)),
    alpha: false,
    stencil: false,
    powerPreference: 'high-performance',
  });

  rendererInstance.autoClear = false;
  rendererInstance.setPixelRatio(PIXEL_RATIO);
  rendererInstance.outputColorSpace = SRGBColorSpace;
  rendererInstance.info.autoReset = false;
  rendererInstance.setClearColor(0x000000, 1);
  rendererInstance.debug.checkShaderErrors = IS_DEBUG;
  rendererInstance.shadowMap.autoUpdate = false;
  rendererInstance.localClippingEnabled = false;

  rendererInstance.setTransparentSort((a, b) => {
    if (a.object._closestDistance != null) a.z = a.object._closestDistance;
    if (b.object._closestDistance != null) b.z = b.object._closestDistance;
    if (a.groupOrder !== b.groupOrder) return a.groupOrder - b.groupOrder;
    if (a.renderOrder !== b.renderOrder) return a.renderOrder - b.renderOrder;
    if (a.z !== b.z) return b.z - a.z;
    return a.id - b.id;
  });

  rendererInstance.setOpaqueSort((a, b) => {
    let az = a.z;
    let bz = b.z;
    if (a.object._closestDistance != null) az = a.object._closestDistance;
    if (b.object._closestDistance != null) bz = b.object._closestDistance;
    if (a.groupOrder !== b.groupOrder) return a.groupOrder - b.groupOrder;
    if (a.renderOrder !== b.renderOrder) return a.renderOrder - b.renderOrder;
    if (a.material.id !== b.material.id) return a.material.id - b.material.id;
    if (az !== bz) return az - bz;
    return a.id - b.id;
  });

  rendererInstance.info.render.manualFrame = 0;
}

export const renderer = rendererInstance;
