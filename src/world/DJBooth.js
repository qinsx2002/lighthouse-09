import { Color, Group } from 'three/webgpu';
import { eventBus, Events } from '../config/events.js';
import { runtimeFlags, setInSpecialZone, setSoundEnabled } from '../config/env.js';
import { avatarFactory } from '../avatar/AvatarFactory.js';
import { player } from '../player/Player.js';
import { textManager } from '../text/TextManager.js';
import { TextGlitch3D } from '../text/TextGlitch3D.js';
import { audioManager } from '../audio/AudioEngine.js';
import {
  ActivationRing,
  createPortalBackdropMesh,
  easeInOutQuad,
} from './ActivationPortal.js';

const TRIGGER_RADIUS = 4;
const CHARGE_SECONDS = 2.5;

export class DJBooth extends Group {
  constructor() {
    super();
    this.isLoadingNextTrack = false;
    this._active = false;
    this.animated = false;
    this.eventsAdded = false;
  }

  async init() {
    this.currentActivationTimer = 0;

    // Giant DJ avatar on elevated deck
    const djAvatar = await avatarFactory.get();
    djAvatar.color = [0.02, 0.02, 0.02];
    djAvatar.emissiveAndFaceIndex = [1.5, 0, 0, 6];
    djAvatar.rotationY = Math.PI * 0.5;
    djAvatar.position = {
      x: -50.44762289523212,
      y: 20.972793115844727,
      z: -83.14707702250091,
    };
    djAvatar.scale = { x: 15, y: 15, z: 15 };
    djAvatar.animate('TALKING');

    // Giant waving avatar on the opposite side (near skin changer)
    const skinGiant = await avatarFactory.get();
    skinGiant.color = [0.02, 0.02, 0.02];
    skinGiant.emissiveAndFaceIndex = [1.5, 0, 0, 6];
    skinGiant.rotationY = -8;
    skinGiant.position = {
      x: 139.41536541492212,
      y: -1,
      z: -82.16399987994453,
    };
    skinGiant.scale = { x: 15, y: 15, z: 15 };
    skinGiant.animate('WAVING');

    const black = new Color(0x000000);
    const labelText = 'REQUEST NEXT TRACK';
    this.request = await textManager.get({
      lineHeight: 37,
      text: labelText,
      billboard: true,
      instanced: false,
      align: 'left',
      color: [black.r, black.g, black.b],
      font: 'formadjrbold',
    });
    this.request.scale.set(1.5, 1.5, 1.5);

    const portalPos = { x: -37.514002746809524, z: -84.19647067854945 };
    this.request.position.set(portalPos.x, 4, portalPos.z);
    if (typeof window !== 'undefined') window.rq = this.request;

    this.nextTrackButton = createPortalBackdropMesh(this.request, 'infos', 0xff0022);
    this.request.add(this.nextTrackButton);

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
    this.circleLines.circleLines.particles.autoSpawn = runtimeFlags.soundEnabled;
  }

  addEvents() {
    if (this.eventsAdded) return;
    this.eventsAdded = true;

    eventBus.on(Events.SOUND_TOGGLE, (enabled) => {
      setSoundEnabled(enabled);
      this.circleLines.circleLines.particles.autoSpawn = Boolean(enabled);
    });

    eventBus.on(Events.PRE_UPDATE, async (dt) => {
      if (runtimeFlags.soundEnabled === false) {
        this.circleLines.animateOut();
        this.remove(this.request);
        this.animated = false;
        this.currentActivationTimer = 0;
        return;
      }

      if (this.isLoadingNextTrack || !player.avatar) return;

      if (player.avatar.position.distanceTo(this.circleLines.position) < TRIGGER_RADIUS) {
        setInSpecialZone(true);
        this.currentActivationTimer += dt;
        this.nextTrackButton.material.transition = easeInOutQuad(
          Math.min(this.currentActivationTimer / CHARGE_SECONDS, 1)
        );

        if (this.currentActivationTimer > CHARGE_SECONDS) {
          this.isLoadingNextTrack = true;
          this.request.update({ text: 'LOADING NEXT TRACK...' });
          eventBus.emit(Events.HOVER);
          await audioManager.setNextTrack(null, true);
          this.datGlitch.start(2);
          this.currentActivationTimer = 0;
          this.isLoadingNextTrack = false;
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
    });
  }

  set active(value) {
    this._active = value;
    this.visible = value;
    this.addEvents();
  }

  get active() {
    return this._active;
  }
}
