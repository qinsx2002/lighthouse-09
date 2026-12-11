import { WebGPURenderer, SRGBColorSpace } from 'three/webgpu';
import {
  canvas,
  PIXEL_RATIO,
  IS_FIREFOX,
  IS_IOS,
  IS_MOBILE,
  IS_DEBUG,
  setRenderPaused,
} from '../config/env.js';

let rendererInstance = null;
let contextBannerEl = null;

function showContextBanner(message, showReload = false) {
  if (typeof document === 'undefined') return;
  if (!contextBannerEl) {
    contextBannerEl = document.createElement('div');
    contextBannerEl.id = 'gpu-context-banner';
    contextBannerEl.setAttribute('role', 'status');
    contextBannerEl.style.cssText = [
      'position:fixed',
      'left:50%',
      'bottom:24px',
      'transform:translateX(-50%)',
      'z-index:10001',
      'padding:10px 18px',
      'background:rgba(10,10,14,0.92)',
      'border:1px solid #ff2a55',
      'color:#f5f5f7',
      'font-family:monospace',
      'font-size:12px',
      'display:flex',
      'align-items:center',
      'gap:12px',
    ].join(';');
    document.body.appendChild(contextBannerEl);
  }
  contextBannerEl.textContent = '';
  const textNode = document.createElement('span');
  textNode.textContent = message;
  contextBannerEl.appendChild(textNode);

  if (showReload) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = 'RELOAD';
    btn.style.cssText =
      'padding:4px 10px;border:1px solid #ff2a55;background:transparent;color:#fff;cursor:pointer;font-family:monospace;';
    btn.addEventListener('click', () => window.location.reload());
    contextBannerEl.appendChild(btn);
  }
}

function hideContextBanner() {
  if (contextBannerEl && contextBannerEl.parentNode) {
    contextBannerEl.parentNode.removeChild(contextBannerEl);
    contextBannerEl = null;
  }
}

function attachGpuContextRecovery(targetCanvas, targetRenderer) {
  targetCanvas.addEventListener(
    'webglcontextlost',
    (event) => {
      event.preventDefault();
      setRenderPaused(true);
      console.warn('[Renderer] WebGL context lost, pausing render loop until restored.');
      showContextBanner('GPU context lost — attempting automatic recovery...', true);
    },
    false
  );

  targetCanvas.addEventListener(
    'webglcontextrestored',
    () => {
      console.info('[Renderer] WebGL context restored, resuming render loop.');
      hideContextBanner();
      setRenderPaused(false);
    },
    false
  );

  // 包装 init() 以便 WebGPU 后端就绪后挂接 device.lost 恢复监听
  const originalInit = targetRenderer.init.bind(targetRenderer);
  targetRenderer.init = async (...args) => {
    const result = await originalInit(...args);
    const gpuDevice = targetRenderer.backend?.device;
    if (gpuDevice?.lost && typeof gpuDevice.lost.then === 'function') {
      gpuDevice.lost.then((info) => {
        if (info?.reason === 'destroyed') return;
        setRenderPaused(true);
        console.error('[Renderer] WebGPU device lost:', info);
        showContextBanner(
          `WebGPU device lost (${info?.reason || 'unknown'}). Reload to reinitialize.`,
          true
        );
      });
    }
    return result;
  };
}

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
  attachGpuContextRecovery(canvas, rendererInstance);
}

export const renderer = rendererInstance;
