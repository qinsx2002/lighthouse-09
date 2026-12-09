import { Color, Group } from 'three/webgpu';
import { eventBus, Events } from '../config/events.js';
import { AppState, appState } from '../config/states.js';
import { WORKS_POSITION } from '../config/constants.js';
import { runtimeFlags } from '../config/env.js';
import { getRemainingQuestCount } from '../data/quests.js';
import { avatarFactory } from '../avatar/AvatarFactory.js';
import { player } from '../player/Player.js';
import { textManager } from '../text/TextManager.js';
import { TextGlitch3D } from '../text/TextGlitch3D.js';
import {
  ActivationRing,
  createPortalBackdropMesh,
  easeInOutQuad,
} from './ActivationPortal.js';

const TRIGGER_RADIUS = 4;
const CHARGE_SECONDS = 3.5;

export class PartyDance extends Group {
  constructor() {
    super();
    this.avatarInit = false;
    this.avatars = [];
    this._active = false;
    this.animated = false;

    eventBus.on(Events.SOUND_TOGGLE, (enabled) => {
      if (runtimeFlags.secretUnlocked === true) {
        this.active = false;
        return;
      }
      const allQuestsDone = getRemainingQuestCount() === 0;
      if (enabled === false) {
        this.active = false;
      } else if (enabled === true && allQuestsDone && appState.current === AppState.IDLE) {
        this.active = true;
      }
    });
  }

  async init() {
    this.currentActivationTimer = 0;
    const black = new Color(0x000000);
    const labelText = 'YOU MADE IT LETS PARTY';

    this.request = await textManager.get({
      lineHeight: 37,
      text: labelText,
      instanced: false,
      align: 'center',
      billboard: true,
      color: [black.r, black.g, black.b],
      font: 'formadjrbold',
    });
    this.request.scale.set(1.5, 1.5, 1.5);
    this.request.position.set(WORKS_POSITION.x, 4, WORKS_POSITION.z);

    this.bg = createPortalBackdropMesh(this.request, 'infos', 0xff0022);
    this.request.add(this.bg);

    this.circleLines = new ActivationRing();
    this.circleLines.position.set(WORKS_POSITION.x, 0, WORKS_POSITION.z);
    this.add(this.circleLines);

    this.datGlitch = new TextGlitch3D(labelText, {
      speed: 0.1,
      glitchAmount: 0.2,
      glitchDuration: 0.5,
      callback: (str) => {
        this.request.update({ text: str.toUpperCase() });
      },
    });
    this.circleLines.circleLines.particles.autoSpawn = true;
  }

  listen(dt) {
    if (!player.avatar) return;
    if (player.avatar.position.distanceTo(this.circleLines.position) < TRIGGER_RADIUS) {
      this.currentActivationTimer += dt;
      this.bg.material.transition = easeInOutQuad(
        Math.min(this.currentActivationTimer / CHARGE_SECONDS, 1)
      );
      if (this.currentActivationTimer > CHARGE_SECONDS) {
        eventBus.emit(Events.KONAMI_CODE);
      }
      if (this.animated) return;
      this.add(this.request);
      this.circleLines.animateIn();
      this.datGlitch.start(2);
      this.animated = true;
    } else {
      this.currentActivationTimer = 0;
      if (!this.animated) return;
      this.remove(this.request);
      this.circleLines.animateOut();
      this.animated = false;
    }
  }

  addEvents() {
    if (this.updateEvent == null) {
      this.updateEvent = this.listen.bind(this);
      eventBus.on(Events.PRE_UPDATE, this.updateEvent);
      this.konamiCodeEvent = this.removeEvents.bind(this);
      eventBus.on(Events.KONAMI_CODE, this.konamiCodeEvent);
    }
  }

  removeEvents() {
    if (this.updateEvent != null) {
      eventBus.off(Events.PRE_UPDATE, this.updateEvent);
      this.updateEvent = null;
      eventBus.off(Events.KONAMI_CODE, this.konamiCodeEvent);
      this.konamiCodeEvent = null;
      this.active = false;
    }
  }

  async enableAvatars(visible) {
    if (this.avatarInit === false && visible === true) {
      this.avatarInit = true;
      const left = await avatarFactory.get();
      const right = await avatarFactory.get();
      const center = await avatarFactory.get();

      left.position = { x: WORKS_POSITION.x - 10, y: 0, z: WORKS_POSITION.z + 10 };
      right.position = { x: WORKS_POSITION.x + 10, y: 0, z: WORKS_POSITION.z + 10 };
      center.position = { x: WORKS_POSITION.x, y: 0, z: WORKS_POSITION.z + 20 };

      left.color = [0.02, 0.02, 0.02];
      right.color = [0.02, 0.02, 0.02];
      center.color = [0.92, 0, 0];

      left.animate('TALKING');
      right.animate('TALKING');
      center.animate('WAVING');

      left.rotationY = Math.PI;
      right.rotationY = Math.PI;
      center.rotationY = Math.PI;

      left.scale = { x: 10, y: 10, z: 10 };
      right.scale = { x: 10, y: 10, z: 10 };
      center.scale = { x: 15, y: 15, z: 15 };

      left.emissiveAndFaceIndex = [3, 0, 0, 15];
      right.emissiveAndFaceIndex = [3, 0, 0, 15];
      center.emissiveAndFaceIndex = [4, 0, 0, 6];

      this.avatars.push(left, right, center);
    }

    for (let i = 0; i < this.avatars.length; i++) {
      this.avatars[i].visible = visible;
    }
  }

  set active(value) {
    this._active = runtimeFlags.secretUnlocked ? false : Boolean(value);
    this.visible = this._active;
    if (this._active === true) {
      this.addEvents();
      this.enableAvatars(true);
    } else {
      this.enableAvatars(false);
      this.removeEvents();
    }
  }

  get active() {
    return this._active;
  }
}
