import {
  Color,
  DoubleSide,
  Mesh,
  MeshBasicNodeMaterial,
  PlaneGeometry,
} from 'three/webgpu';
import {
  Discard,
  Fn,
  atan,
  attribute,
  float,
  length,
  materialAlphaTest,
  uniform,
  uv,
  vec2,
} from 'three/tsl';
import gsap from 'gsap';
import { eventBus, Events } from '../config/events.js';
import { HOME_POSITION } from '../config/constants.js';
import { IS_MOBILE } from '../config/env.js';
import { completeQuest, QuestId } from '../data/quests.js';
import { mainScene } from '../engine/MainScene.js';
import { player } from '../player/Player.js';
import { interactionManager } from './InteractionManager.js';

const AUTO_SKIP_DELAY_SECONDS = 20;

class TutorialController {
  constructor() {
    this.enabled = false;
    this.isNotFinished = false;
    this.interactions = [];
    this.init();
  }

  async init() {
    this.keyBoardLeft = 'a';
    this.keyBoardRight = 'd';
    this.keyBoardUp = 'w';
    this.keyBoardDown = 's';
    if (typeof navigator !== 'undefined' && navigator.language?.includes('fr')) {
      this.keyBoardUp = 'z';
    }
    this.completeInteraction = 0;

    try {
      if (typeof navigator !== 'undefined' && navigator.keyboard?.getLayoutMap) {
        this.keyBoardLayout = await navigator.keyboard.getLayoutMap();
        this.keyBoardLeft = this.keyBoardLayout.get('KeyA') || this.keyBoardLeft;
        this.keyBoardRight = this.keyBoardLayout.get('KeyD') || this.keyBoardRight;
        this.keyBoardUp = this.keyBoardLayout.get('KeyW') || this.keyBoardUp;
        this.keyBoardDown = this.keyBoardLayout.get('KeyS') || this.keyBoardDown;
      }
    } catch (err) {
      console.debug('[TutorialController] Keyboard layout API unavailable:', err);
    }
  }

  startupTimer() {
    if (this.circle == null) {
      const mat = new MeshBasicNodeMaterial({
        color: 0xff0000,
        side: DoubleSide,
        opacity: 0.25,
        transparent: true,
      });
      mat.timer = 0;
      mat.alphaTestNode = Fn((_inputs, builder) => {
        const progress = uniform(builder.material.timer).onObjectUpdate((obj) => obj.material.timer);
        const uvCoord = uv();
        const dist = length(uvCoord.sub(vec2(0.5)));
        Discard(dist.greaterThan(0.5));
        Discard(dist.lessThan(0.4));
        const pos = attribute('position', 'vec3');
        const angle = atan(pos.x, pos.y).div(float(2).mul(Math.PI)).add(0.5);
        Discard(angle.greaterThan(progress));
        return materialAlphaTest;
      })();

      this.circle = new Mesh(new PlaneGeometry(1, 1), mat);
      this.circle.scale.set(3, 3, 1);
      this.circle.rotation.x = -Math.PI * 0.5;
      this.circle.position.copy(HOME_POSITION);
      this.circle.position.y -= 0.499;
      this.circle.position.z += 0.5;
      this.circle.rotation.z = Math.PI;
      mainScene.add(this.circle);
    }

    this.circle.material.timer = 0;
    this.tween = gsap.to(this.circle.material, {
      delay: 4,
      duration: AUTO_SKIP_DELAY_SECONDS,
      timer: 1,
      ease: 'power1.inOut',
      onComplete: () => {
        eventBus.emit(Events.SKIP_TIMER);
      },
    });
  }

  killTimer() {
    if (this.tween) this.tween.kill();
    if (this.circle?.material) this.circle.material.timer = 0;
    this.startupTimer();
  }

  markTutorialCompleted() {
    if (!this.isNotFinished) {
      completeQuest(QuestId.TUTORIAL);
      eventBus.emit(Events.TUTORIAL_COMPLETED, true);
    }
  }

  activate() {
    return new Promise((resolve) => {
      this.startupTimer();
      this.enabled = true;
      this.fullResolve = resolve;

      const baseY = 3;
      const baseZ = HOME_POSITION.z + 2;
      const rot = { x: 0, y: Math.PI, z: 0 };
      const scale = { x: 0.5, y: 0.5, z: 0.5 };
      const red = new Color(0xff0033).convertSRGBToLinear();
      const redArr = [red.r, red.g, red.b];

      this.interactions = [];

      if (IS_MOBILE) {
        scale.x = 0.75;
        scale.y = 0.75;
        scale.z = 0.75;

        this.joystickInteraction = interactionManager.get({
          opacity: 0,
          callback: () => {},
          atlas: 'generic_joystick_left',
          rotation: rot,
          position: { x: HOME_POSITION.x + 1, y: baseY, z: baseZ },
          scale,
          color: redArr,
          source: player.capsule,
        });
        this.interactions.push(this.joystickInteraction);

        this.buttonInteraction = interactionManager.get({
          opacity: 0,
          callback: () => {},
          atlas: 'generic_button_finger',
          rotation: rot,
          position: { x: HOME_POSITION.x - 1, y: baseY, z: baseZ },
          scale,
          color: redArr,
          source: player.capsule,
        });
        this.interactions.push(this.buttonInteraction);

        this.listenJoystickMoveEvent = () => {
          this.trigger(this.joystickInteraction);
          eventBus.off(Events.JOYSTICK_MOVE, this.listenJoystickMoveEvent);
        };
        eventBus.on(Events.JOYSTICK_MOVE, this.listenJoystickMoveEvent);

        this.listenButtonPressEvent = () => {
          this.trigger(this.buttonInteraction);
          eventBus.off(Events.BUTTON_PRESSED, this.listenButtonPressEvent);
        };
        eventBus.on(Events.BUTTON_PRESSED, this.listenButtonPressEvent);
      } else {
        this.leftInteraction = interactionManager.get({
          opacity: 0,
          callback: () => this.trigger(this.leftInteraction),
          key: ['ArrowLeft', 'KeyA'],
          atlas: 'keyboard_arrow_left',
          rotation: rot,
          position: { x: HOME_POSITION.x + 4, y: baseY, z: baseZ },
          scale,
          color: redArr,
          source: player.capsule,
        });
        this.interactions.push(this.leftInteraction);

        this.upInteraction = interactionManager.get({
          opacity: 0,
          callback: () => this.trigger(this.upInteraction),
          key: ['ArrowUp', 'KeyW'],
          atlas: 'keyboard_arrow_up',
          rotation: rot,
          position: { x: HOME_POSITION.x + 2, y: baseY + 1.5, z: baseZ },
          scale,
          color: redArr,
          source: player.capsule,
        });
        this.interactions.push(this.upInteraction);

        this.rightInteraction = interactionManager.get({
          opacity: 0,
          callback: () => this.trigger(this.rightInteraction),
          key: ['ArrowRight', 'KeyD'],
          atlas: 'keyboard_arrow_right',
          rotation: rot,
          position: { x: HOME_POSITION.x, y: baseY, z: baseZ },
          scale,
          color: redArr,
          source: player.capsule,
        });
        this.interactions.push(this.rightInteraction);

        this.downInteraction = interactionManager.get({
          opacity: 0,
          callback: () => this.trigger(this.downInteraction),
          key: ['ArrowDown', 'KeyS'],
          atlas: 'keyboard_arrow_down',
          rotation: rot,
          position: { x: HOME_POSITION.x + 2, y: baseY, z: baseZ },
          scale,
          color: redArr,
          source: player.capsule,
        });
        this.interactions.push(this.downInteraction);

        this.spaceInteraction = interactionManager.get({
          opacity: 0,
          callback: () => this.trigger(this.spaceInteraction),
          key: ['Space'],
          atlas: 'keyboard_space',
          rotation: rot,
          position: { x: HOME_POSITION.x - 4, y: baseY, z: baseZ },
          scale,
          color: redArr,
          source: player.capsule,
        });
        this.interactions.push(this.spaceInteraction);
      }

      this.appear();
    });
  }

  toggleKeys() {
    if (this.enabled === false) return;

    if (IS_MOBILE) {
      if (this.joystickInteraction) {
        this.joystickInteraction.atlas =
          this.joystickInteraction.atlas === 'generic_joystick_left'
            ? 'generic_joystick_right'
            : 'generic_joystick_left';
      }
      if (this.buttonInteraction) {
        this.buttonInteraction.atlas =
          this.buttonInteraction.atlas === 'generic_button_finger'
            ? 'generic_button_finger_pressed'
            : 'generic_button_finger';
      }
    } else {
      this.toggleKey(this.leftInteraction, this.keyBoardLeft, 'left');
      this.toggleKey(this.rightInteraction, this.keyBoardRight, 'right');
      this.toggleKey(this.upInteraction, this.keyBoardUp, 'up');
      this.toggleKey(this.downInteraction, this.keyBoardDown, 'down');
      if (this.spaceInteraction && this.spaceInteraction.callback != null) {
        this.spaceInteraction.atlas =
          this.spaceInteraction.atlas === 'keyboard_space_outline'
            ? 'keyboard_space'
            : 'keyboard_space_outline';
      }
    }

    gsap.delayedCall(0.75, () => this.toggleKeys());
  }

  toggleKey(sprite, keyChar, dirName) {
    if (!sprite || sprite.callback == null) return;
    const arrow = `keyboard_arrow_${dirName}`;
    const arrowOut = `${arrow}_outline`;
    const letter = `keyboard_${keyChar.toLowerCase()}`;
    const letterOut = `${letter}_outline`;

    switch (sprite.atlas) {
      case arrow:
        sprite.atlas = arrowOut;
        break;
      case arrowOut:
        sprite.atlas = letter;
        break;
      case letter:
        sprite.atlas = letterOut;
        break;
      case letterOut:
        sprite.atlas = arrow;
        break;
    }
  }

  async hide() {
    if (this.tween) this.tween.kill();
    if (this.circle) mainScene.remove(this.circle);
    this.isNotFinished = true;

    if (IS_MOBILE) {
      if (this.joystickInteraction) await this.trigger(this.joystickInteraction, false);
      if (this.buttonInteraction) await this.trigger(this.buttonInteraction, false);
      if (this.listenJoystickMoveEvent) {
        eventBus.off(Events.JOYSTICK_MOVE, this.listenJoystickMoveEvent);
      }
      if (this.listenButtonPressEvent) {
        eventBus.off(Events.BUTTON_PRESSED, this.listenButtonPressEvent);
      }
    } else {
      if (this.leftInteraction) await this.trigger(this.leftInteraction, false);
      if (this.rightInteraction) await this.trigger(this.rightInteraction, false);
      if (this.upInteraction) await this.trigger(this.upInteraction, false);
      if (this.downInteraction) await this.trigger(this.downInteraction, false);
      if (this.spaceInteraction) await this.trigger(this.spaceInteraction, false);
    }

    this.enabled = false;
  }

  appear() {
    for (let i = 0; i < this.interactions.length; i++) {
      const isLast = i === this.interactions.length - 1;
      const sprite = this.interactions[i];
      if (sprite.tween) sprite.tween.kill();
      sprite.opacity = 0;
      sprite.tween = gsap.to(sprite, {
        duration: 1,
        delay: 1.5 + i * 0.2,
        opacity: 1,
        onUpdate: () => {
          sprite.opacity = Math.max(0, sprite.opacity * Math.random());
        },
        onComplete: () => {
          sprite.opacity = 1;
          if (isLast) this.toggleKeys();
        },
      });
    }
  }

  trigger(sprite, playSound = true) {
    return new Promise((resolve) => {
      if (!sprite) {
        resolve();
        return;
      }
      if (playSound) {
        this.killTimer();
      }
      if (sprite.callback == null) {
        resolve();
        return;
      }
      sprite.callback = null;
      if (sprite.tween) sprite.tween.kill();

      const fadeObj = { opacity: sprite.opacity || 1 };
      if (playSound === true) {
        eventBus.emit(Events.HOVER);
      }

      gsap.to(fadeObj, {
        duration: 0.15,
        opacity: 0,
        onUpdate: () => {
          sprite.opacity = Math.max(0, fadeObj.opacity * Math.random());
        },
        onComplete: () => {
          interactionManager.remove(sprite);
          resolve();
        },
      });

      const liftObj = { y: sprite.position.y };
      gsap.to(liftObj, {
        duration: 0.15,
        y: liftObj.y + 1,
        ease: 'power2.inOut',
        onUpdate: () => {
          sprite.position = {
            x: sprite.position.x,
            y: liftObj.y,
            z: sprite.position.z,
          };
        },
      });

      this.completeInteraction++;
      if (this.completeInteraction >= this.interactions.length) {
        this.markTutorialCompleted();
        if (playSound && this.fullResolve) {
          this.fullResolve();
        }
      }
    });
  }
}

export const tutorialController = new TutorialController();
