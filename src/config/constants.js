import { Color } from 'three/webgpu';

export const HOME_POSITION = {
  x: 46.15826390715561,
  y: 0.499990000000008,
  z: -180.28122830433426,
};

export const ABOUT_POSITION = {
  x: -10000,
  y: 0.499990000000008,
  z: -180.28122830433426,
};

export const WORKS_POSITION = {
  x: HOME_POSITION.x,
  y: HOME_POSITION.y,
  z: -100.28908746388777,
};

export const WORKS_FOCUS_POSITION = {
  x: HOME_POSITION.x,
  y: HOME_POSITION.y,
  z: -280,
};

export const CAMERA_OFFSET = {
  x: 0,
  y: 0,
  z: -10,
};

export function setCameraOffset(offset) {
  CAMERA_OFFSET.x = offset.x;
  CAMERA_OFFSET.y = offset.y;
  CAMERA_OFFSET.z = offset.z;
}

export const GLOBAL_TEXT_SCALE = 0.02 * 0.4;
export const MOBILE_CAMERA_ZOOM_FACTOR = 2.7;
export const TARGET_FPS = 60;
export const BAKING_FPS = 20;
export const MAX_PLAYERS_MULTIPLAYER = 5;
export const AVATAR_HEIGHT_SCALE = 1.88;
export const WORLD_FOG_RADIUS = 50;
export const PROXIMITY_DISTANCE = 5;

export const AVATAR_STORAGE_KEY = 'avatar_color';
export const CDN_BASE_URL = 'https://smsygen02.b-cdn.net/';

export const NOTIFICATION_TYPE = Object.freeze({
  MUSIC: 'MUSIC',
  QUEST: 'QUEST',
});

export const AVATAR_SKINS = [
  { color: new Color(0x242424), emissive: new Color(0xff0000), faceIndex: 0 },
  { color: new Color(0x1e90ff), emissive: new Color(0x00bfff), faceIndex: 0 },
  { color: new Color(0xff1493), emissive: new Color(0xff69b4), faceIndex: 3 },
  { color: new Color(0xf6d326), emissive: new Color(0xf6d326), faceIndex: 2 },
  { color: new Color(0x7fff00), emissive: new Color(0x32cd32), faceIndex: 6 },
  { color: new Color(0xff8c00), emissive: new Color(0xb87600), faceIndex: 4 },
];
