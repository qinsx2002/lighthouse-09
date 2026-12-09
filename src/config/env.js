import UAParser from 'ua-parser-js';
import { AVATAR_STORAGE_KEY } from './constants.js';

const IS_BROWSER = typeof window !== 'undefined';

function parseQueryParams() {
  const params = {};
  if (!IS_BROWSER) return params;
  const search = new URLSearchParams(window.location.search);
  search.forEach((value, key) => {
    params[key] = value === 'true' ? true : value === 'false' ? false : value;
  });
  return params;
}

export const queryParams = parseQueryParams();

const uaResult = IS_BROWSER ? UAParser(navigator.userAgent) : null;

export const IS_IOS = uaResult?.os?.name === 'iOS';
export const IS_SAFARI = IS_BROWSER ? uaResult?.browser?.name === 'Safari' : false;
export const IS_FIREFOX = IS_BROWSER ? uaResult?.browser?.name === 'Firefox' : false;

const deviceType = IS_BROWSER ? uaResult?.device?.type : null;
export const IS_DESKTOP = deviceType !== 'tablet' && deviceType !== 'mobile';
export const IS_MOBILE = !IS_DESKTOP;

if (IS_MOBILE && IS_BROWSER && document.body) {
  document.body.classList.add('mobile');
}

export const IS_DEBUG = Boolean(queryParams.debug);
export const IS_SAMSY_MODE = Boolean(queryParams.samsy);
export const IS_EDITOR_MODE = queryParams.editor === true;
export const IS_GAMEBOY_MODE = queryParams.gameboy === true;
export const IS_DEBUG_COLLISION = Boolean(queryParams.debugcollision);
export const WEB_WORKER_DELAY = queryParams.webworkdelay || false;
export const CUSTOM_FPS = Number(queryParams.fps) || 0;
export const PIXEL_RATIO = IS_BROWSER ? Math.min(window.devicePixelRatio || 1, 2) : 1;

const IS_OFFICIAL_HOST =
  IS_BROWSER && /(^|\.)samsy\.ninja$/i.test(window.location.hostname || '');

// 仅在原站域名默认启用 BunnyCDN，本地与自托管环境默认读取本地 /videos/*.mp4（支持 ?cdn=true/false 覆写）
export let useCdn = IS_OFFICIAL_HOST && !(IS_MOBILE && IS_IOS);
if (queryParams.cdn != null) {
  useCdn = Boolean(queryParams.cdn);
}

const tempVideo = IS_BROWSER ? document.createElement('video') : null;
export const SUPPORTS_WEBM = Boolean(
  tempVideo && !IS_SAFARI && tempVideo.canPlayType('video/webm') !== ''
);

const tempAudio = IS_BROWSER ? document.createElement('audio') : null;
export const SUPPORTS_OPUS = Boolean(
  tempAudio &&
    (tempAudio.canPlayType('audio/opus') !== '' ||
      tempAudio.canPlayType('audio/ogg; codecs="opus"') !== '')
);

export const viewport = { w: 0, h: 0 };
export function setViewport(w, h) {
  viewport.w = w;
  viewport.h = h;
}

export const orientation = {
  value: null,
  isPortrait: true,
  isLandscape: false,
};

export function setOrientation(mode) {
  orientation.value = mode;
  if (IS_BROWSER && document.body) {
    document.body.classList.remove('landscape', 'portrait');
    document.body.classList.add(mode);
  }
  orientation.isPortrait = mode === 'portrait';
  orientation.isLandscape = mode === 'landscape';
}

export const runtimeFlags = {
  isFocused: true,
  controlsLocked: false,
  lowPowerMode: false,
  hasSkippedTutorial: false,
  isInTransition: false,
  savedSkinIndex: null,
  soundEnabled: false,
  userActive: false,
  secretUnlocked: false,
  isInSpecialZone: false,
  renderPaused: true,
};

export function setUserActive(value) {
  runtimeFlags.userActive = Boolean(value);
}

export function setSecretUnlocked(value) {
  runtimeFlags.secretUnlocked = Boolean(value);
}

export function setInSpecialZone(value) {
  runtimeFlags.isInSpecialZone = Boolean(value);
}

export function setRenderPaused(value) {
  runtimeFlags.renderPaused = Boolean(value);
}

export function setFocused(value) {
  runtimeFlags.isFocused = value;
}

export function setControlsLocked(value) {
  runtimeFlags.controlsLocked = value;
}

export function setLowPowerMode(value) {
  runtimeFlags.lowPowerMode = value;
}

export function setHasSkippedTutorial(value) {
  runtimeFlags.hasSkippedTutorial = value;
}

export function setInTransition(value) {
  runtimeFlags.isInTransition = value;
}

export function setSoundEnabled(value) {
  runtimeFlags.soundEnabled = value;
}

if (IS_BROWSER) {
  let storedSkin = parseInt(localStorage.getItem(AVATAR_STORAGE_KEY), 10);
  if (Number.isNaN(storedSkin)) {
    storedSkin = null;
  }
  if (IS_DEBUG) {
    localStorage.removeItem(AVATAR_STORAGE_KEY);
    storedSkin = 0;
  }
  runtimeFlags.savedSkinIndex = storedSkin;
}

function probeAudioAutoplay() {
  if (!IS_BROWSER || IS_MOBILE) {
    return { isAuthorized: false, state: 'suspended', requiresUserGesture: true };
  }
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) {
    return { isAuthorized: false, state: 'unsupported', requiresUserGesture: false };
  }
  const ctx = new AudioCtx();
  try {
    const result = {
      isAuthorized: ctx.state === 'running',
      state: ctx.state,
      requiresUserGesture: ctx.state === 'suspended',
    };
    ctx.close();
    return result;
  } catch (error) {
    try {
      ctx.close();
    } catch (closeErr) {
      console.debug('[env] AudioContext close during autoplay probe failed:', closeErr);
    }
    return {
      isAuthorized: false,
      state: 'unsupported',
      requiresUserGesture: false,
      error: error.message,
    };
  }
}

export const audioAutoplayStatus = probeAudioAutoplay();
runtimeFlags.soundEnabled = audioAutoplayStatus.requiresUserGesture === false;

let resolveAudioPromise = null;
export const audioUnlockedPromise = new Promise((resolve) => {
  resolveAudioPromise = resolve;
});
export const resolveAudioUnlocked = () => {
  if (resolveAudioPromise) resolveAudioPromise();
};

const PERF_SMOOTHING = 0.95;

export const perfStats = {
  FPS: 0,
  RENDER: 0,
  ENGINE: 'WebGL',
  CONNECTED: 1,
};

export function updateFpsStat(fpsValue) {
  perfStats.FPS = Math.round(fpsValue * (1 - PERF_SMOOTHING) + perfStats.FPS * PERF_SMOOTHING);
}

export function updateRenderMsStat(msValue) {
  const prev = parseFloat(perfStats.RENDER) || 0;
  let next = Math.round((msValue * (1 - PERF_SMOOTHING) + prev * PERF_SMOOTHING) * 10) / 10;
  if (next % 1 === 0) {
    perfStats.RENDER = `${next}.0`;
  } else {
    perfStats.RENDER = next;
  }
}

export function setEngineStat(name) {
  perfStats.ENGINE = name;
}

export function setConnectedCount(count) {
  if (typeof perfStats.CONNECTED !== 'string') {
    perfStats.CONNECTED = count;
  }
}

export let canvas = null;
if (IS_BROWSER) {
  canvas = document.createElement('canvas');
  canvas.style.width = '100%';
  canvas.style.height = '100%';
  canvas.style.outline = 'none';
  canvas.style.position = 'absolute';
  canvas.style.left = '0';
  canvas.style.top = '0';
  canvas.style.maxWidth = '100%';
  canvas.style.maxHeight = '100%';
  canvas.id = 'dat-canvas';
  document.body.prepend(canvas);
}

let guiInstance = null;
export async function getDebugGui() {
  if (!IS_DEBUG && !IS_EDITOR_MODE) return null;
  if (!guiInstance) {
    const { default: GUI } = await import('lil-gui');
    guiInstance = new GUI();
    guiInstance.close();
  }
  return guiInstance;
}
