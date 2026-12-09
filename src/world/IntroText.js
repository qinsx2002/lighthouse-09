import { Object3D } from 'three/webgpu';
import { HOME_POSITION } from '../config/constants.js';
import { textManager } from '../text/TextManager.js';

export class IntroText extends Object3D {
  constructor() {
    super();
    this.position.copy(HOME_POSITION);
    this.position.z += 30;
    this.position.y += -5;
    this.scale.set(8, 8, 8);
    this.visible = false;
  }

  async preload() {
    this.smsyText = await textManager.get({
      text: 'SMSY',
      letterSpacing: 10,
      instanced: false,
    });
    this.smsyText.scale.set(10, -10, 10);
    this.smsyText.rotation.set(0, Math.PI, 0);
    this.smsyText.position.set(0, 5, 0);
    this.add(this.smsyText);

    this.creative = await textManager.get({
      text: 'CREATIVE DEVELOPMENT \n& EXPERIENCE DESIGNER',
      instanced: false,
      letterSpacing: 5,
      width: 1000,
    });
    this.creative.scale.set(3, -3, 3);
    this.creative.rotation.set(0, Math.PI, 0);
    this.creative.position.set(0, 1.5, 0);
    this.add(this.creative);
  }
}
