import { FrontSide, MeshBasicNodeMaterial } from 'three/webgpu';
import { globals } from '../engine/Globals.js';
import { avatarManager } from './AvatarManager.js';
import { faceAtlasPlugin, avatarColorEmissivePlugin } from '../graphics/shaders/avatarPlugins.js';

class AvatarFactory {
  async get() {
    return avatarManager.init('/vrm/owo7.vrm', {
      gpu: true,
      plugins: [faceAtlasPlugin, avatarColorEmissivePlugin],
      color: true,
      loadingCallback: (gltf) => {
        gltf.scene.traverse((obj) => {
          if (obj.isMesh) {
            obj.material.transparent = false;
            if (obj.name === 'cozyblanket_pull') {
              obj.material = new MeshBasicNodeMaterial({
                color: 0xffffff,
                map: obj.material.map,
                transparent: true,
                side: FrontSide,
              });
            } else {
              obj.material.name += '_facemesh';
              obj.material.color.setRGB(1, 1, 1);
              obj.material.map = globals.faceTexture;
              obj.material.alphaTest = 0.5;
              obj.material.bloom = true;
            }
          }
        });
      },
    });
  }
}

export const avatarFactory = new AvatarFactory();
