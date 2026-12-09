import { Color, Object3D } from 'three/webgpu';
import { eventBus, Events } from '../config/events.js';
import { AppState } from '../config/states.js';
import { IS_MOBILE } from '../config/env.js';
import { multiplayer } from '../multiplayer/MultiplayerManager.js';
import { player } from '../player/Player.js';
import { interactionManager } from './InteractionManager.js';

const PROMPT_RED = new Color(0xff0033).convertSRGBToLinear();

export class ProximityGroove extends Object3D {
  constructor() {
    super();
    this.characterClosest = null;
    this.activatedProximityAction = false;
    this._active = false;
    this.updateActive = false;
  }

  setState(nextState) {
    this.active = false;
    if (nextState === AppState.IDLE) {
      this.active = true;
      multiplayer.checkProximity(true);
      if (this.activatedProximityAction === true && this.interaction) {
        this.interaction.active = false;
      }
    }
  }

  async init() {
    const scale = IS_MOBILE ? 0.5 : 0.25;
    this.interaction = interactionManager.get({
      opacity: 1,
      billboard: true,
      callback: () => {
        this.interaction.active = false;
        this.activatedProximityAction = true;
        eventBus.emit(Events.HOVER);
        player.groove(this.characterClosest).then(() => {
          this.active = true;
          this.activatedProximityAction = false;
          multiplayer.checkProximity(true);
        });
        this.active = false;
      },
      key: ['KeyF'],
      atlas: 'keyboard_f',
      position: { x: 0, y: 0, z: 0 },
      scale: { x: scale, y: scale, z: scale },
      color: PROMPT_RED,
      source: player.avatar,
    });
  }

  checkProximity(partner) {
    if (this.activatedProximityAction === true) return;

    if (partner !== false) {
      this.interaction.active = true;
      this.interaction.position = {
        x: player.avatar.position.x,
        y: player.avatar.position.y + player.avatar.scale.y + 1 + (IS_MOBILE ? 1 : 0),
        z: player.avatar.position.z,
      };
      this.characterClosest = partner;
      this.addUpdateEvent();
    } else {
      if (this.interaction != null) {
        this.interaction.active = false;
      }
      this.characterClosest = null;
      this.removeUpdateEvent();
    }
  }

  addUpdateEvent() {
    if (this.updateEvent == null) {
      this.updateEvent = () => {
        this.interaction.position = {
          x: player.avatar.position.x,
          y: player.avatar.position.y + player.avatar.scale.y + 1 + (IS_MOBILE ? 0.5 : 0),
          z: player.avatar.position.z,
        };
      };
      eventBus.on(Events.PRE_UPDATE, this.updateEvent);
      this.updateActive = true;
    }
  }

  removeUpdateEvent() {
    if (this.updateEvent != null) {
      eventBus.off(Events.PRE_UPDATE, this.updateEvent);
      this.updateEvent = null;
      this.updateActive = false;
    }
  }

  addEvents() {
    if (this.event == null) {
      this.event = this.checkProximity.bind(this);
      eventBus.on(Events.PROXIMITY, this.event);
      this._active = true;
    }
  }

  removeEvents() {
    if (this.event != null) {
      eventBus.off(Events.PROXIMITY, this.event);
      this.event = null;
      this._active = false;
      this.activatedProximityAction = false;
    }
  }

  set active(value) {
    if (value === true) {
      this.addEvents();
      player.isEmote = false;
      player.currentEmote = null;
    } else {
      this.removeEvents();
      this.removeUpdateEvent();
      if (this.interaction != null) {
        this.interaction.active = false;
      }
      this.checkProximity(false);
      this.activatedProximityAction = false;
    }
  }

  get active() {
    return this._active;
  }
}
