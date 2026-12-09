import { Color, Group } from 'three/webgpu';
import { eventBus, Events } from '../config/events.js';
import { AVATAR_SKINS, AVATAR_STORAGE_KEY } from '../config/constants.js';
import { runtimeFlags, setInSpecialZone } from '../config/env.js';
import { completeQuest, QuestId } from '../data/quests.js';
import { multiplayer } from '../multiplayer/MultiplayerManager.js';
import { player } from '../player/Player.js';
import { textManager } from '../text/TextManager.js';
import { TextGlitch3D } from '../text/TextGlitch3D.js';
import {
  ActivationRing,
  createPortalBackdropMesh,
  easeInOutQuad,
} from './ActivationPortal.js';

const TRIGGER_RADIUS = 4;
const CHARGE_SECONDS = 2.5;

export class ColorMachine extends Group {
  constructor() {
    super();
    this._active = false;
    this.animated = false;
    this.index = runtimeFlags.savedSkinIndex != null ? runtimeFlags.savedSkinIndex + 1 : 1;
    this.startingIndex = this.index;
  }

  async init() {
    this.currentActivationTimer = 0;
    const black = new Color(0x000000);
    const labelText = 'REQUEST NEW SKIN';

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

    const portalPos = { x: 139.9581598845806, z: -98.84548449610362 };
    this.request.position.set(portalPos.x, 4, portalPos.z);

    this.bg = createPortalBackdropMesh(this.request, 'infos', 0xff0022);
    this.request.add(this.bg);

    this.circleLines = new ActivationRing();
    this.circleLines.position.set(portalPos.x, 0, portalPos.z);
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
      setInSpecialZone(true);
      this.currentActivationTimer += dt;
      this.bg.material.transition = easeInOutQuad(
        Math.min(this.currentActivationTimer / CHARGE_SECONDS, 1)
      );

      if (this.currentActivationTimer > CHARGE_SECONDS) {
        eventBus.emit(Events.HOVER);
        if (this.index >= AVATAR_SKINS.length) {
          this.index = 0;
        }
        this.currentActivationTimer = 0;
        const skin = AVATAR_SKINS[this.index];
        player.setColor(skin.color, skin.emissive, skin.faceIndex);
        localStorage.setItem(AVATAR_STORAGE_KEY, String(this.index));
        multiplayer.updateColor(skin.color.getHex(), player.avatar.emissiveAndFaceIndex);
        this.datGlitch.start(4);

        this.index++;
        if (this.index >= AVATAR_SKINS.length) {
          this.index = 0;
        }
        if (this.index === this.startingIndex) {
          completeQuest(QuestId.ALL_COLORS);
        }
      }

      if (this.animated) return;
      this.add(this.request);
      this.circleLines.animateIn();
      this.datGlitch.start(2);
      this.animated = true;
    } else {
      setInSpecialZone(false);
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
    }
  }

  removeEvents() {
    if (this.updateEvent != null) {
      eventBus.off(Events.PRE_UPDATE, this.updateEvent);
      this.updateEvent = null;
    }
  }

  set active(value) {
    this._active = value;
    this.visible = value;
    if (value === true) {
      this.addEvents();
    } else {
      this.removeEvents();
      this.currentActivationTimer = 0;
    }
  }

  get active() {
    return this._active;
  }
}
