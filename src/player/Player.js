import {
  Color,
  Group,
  Line3,
  Mesh,
  MeshStandardNodeMaterial,
  Vector2,
  Vector3,
} from 'three/webgpu';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { eventBus, Events } from '../config/events.js';
import { AppState, appState } from '../config/states.js';
import { ABOUT_POSITION, AVATAR_SKINS, HOME_POSITION } from '../config/constants.js';
import { IS_DEBUG, IS_EDITOR_MODE, IS_SAMSY_MODE, runtimeFlags } from '../config/env.js';
import { mainScene } from '../engine/MainScene.js';
import { cameraManager } from '../engine/CameraManager.js';
import { avatarManager } from '../avatar/AvatarManager.js';
import { avatarFactory } from '../avatar/AvatarFactory.js';
import { hologramScreenPlugin } from '../graphics/shaders/avatarPlugins.js';
import { multiplayer } from '../multiplayer/MultiplayerManager.js';
import { PlayerControls } from './PlayerControls.js';

const DEFAULT_AVATAR_COLOR = new Color(0x242424);
const tempVelocity = new Vector3();

class Player extends Group {
  constructor() {
    super();
    this._position = null;
    this._init = false;
    this.faceChanged = false;
    this.blinkTimeTransition = 0.025;
    this.isDoubleJumping = false;
    this.isDoneDoubleJumping = false;
    this.isFalling = false;
    this.ghostNumbers = 15;
    this.ghostLifetime = 2.5;
    this.ghostDelay = this.ghostLifetime / this.ghostNumbers;
    this.ghostTimer = 0;
    this.staticTimer = 0;
    this.tempVec2 = new Vector2();
    // 预分配 15 槽固定环形缓冲，彻底消除残影记录阶段的 Vector3.clone() 与 shift() 堆分配
    this._ghostRing = Array.from({ length: this.ghostNumbers }, () => ({
      position: new Vector3(),
      rotationY: 0,
      animation: 'IDLE',
      timestamp: 0,
    }));
    this._ghostRingHead = 0;
    this._ghostRingCount = 0;

    this.enabled = true;
    this.animations = {
      idle: 'IDLE',
      walk: 'WALK',
      jump: 'JUMP',
      run: 'RUN',
      fly: 'FLY',
      waving: 'WAVING',
      sitting: 'SITTING',
      jumpidle: 'JUMP_IDLE',
      jumprunning: 'JUMP_RUNNING',
      jumpsprinting: 'JUMP_SPRINTING',
      jumpwalking: 'JUMP_WALKING',
      sprint: 'SPRINT',
      talking: 'TALKING',
      droprunning: 'DROP_RUNNING',
      dropsprinting: 'DROP_SPRINTING',
      dropwalkingroll: 'DROP_WALKING_ROLL',
      dropwalking: 'DROP_WALKING',
      falling: 'FALLING',
      jumpdouble: 'JUMP_DOUBLE',
      dropidle: 'DROP_IDLE',
    };

    this.radius = 0.5;
    this.capsule = new Mesh(
      new RoundedBoxGeometry(1, 2, 1, 10, this.radius),
      new MeshStandardNodeMaterial()
    );
    this.capsule.capsuleInfo = {
      radius: this.radius,
      segment: new Line3(new Vector3(), new Vector3(-0.5, 0, 0)),
    };
    this.capsule.geometry.translate(0, 0.5, 0);

    this.lookAtCameraAfterAFewSeconds = true;
    this.lookAtCameraAfterAFewSecondsThreshold = 6;
    this.lookAtCameraAfterAFewSecondsTime = 0;
    this.lookAtCameraAfterAFewSecondsDone = false;
    this.isEmote = false;
    this.currentEmote = null;
    this.startOpacity = 1;

    mainScene.add(avatarManager);
    multiplayer.bindPlayer(this);
    if (typeof window !== 'undefined') {
      window.p = this;
    }
  }

  setState(nextState) {
    if (appState.current === AppState.IDLE && nextState !== AppState.IDLE) {
      this.store();
    }
    return new Promise((resolve) => {
      if (this.avatar) {
        this.avatar.scale.set(1.65, 1.65, 1.65);
        if (IS_SAMSY_MODE) {
          this.avatar.scale.set(2, 2, 2);
        }
      }

      switch (nextState) {
        case AppState.VOID:
        case AppState.IDLE:
          break;
        case AppState.WORKS:
          this.desactivate();
          break;
        case AppState.ABOUT:
          this.activate();
          this.lookAtCameraAfterAFewSecondsDone = false;
          if (this.controls) this.controls.isMoving = true;
          this.isEmote = false;
          if (this.avatar) this.avatar.scale.set(3, 3, 3);
          break;
      }
      resolve();
    });
  }

  stateDone(nextState) {
    return new Promise((resolve) => {
      switch (nextState) {
        case AppState.VOID:
          if (IS_EDITOR_MODE !== true) {
            this.activate();
            this.controls.noMove = true;
          }
          break;
        case AppState.IDLE:
          if (IS_EDITOR_MODE !== true) {
            if (appState.current === AppState.IDLE) {
              resolve();
              return;
            }
            this.desactivate();
            this.restore();
            this.capsule.rotation.y = this.getLookAtTargetRotation();
            this.avatar.rotationY = this.capsule.rotation.y;
            if (this.controls) {
              this.controls.manualMovement = false;
              this.controls.noMove = false;
            }
            this.activate();
          }
          break;
        case AppState.WORKS:
          if (IS_EDITOR_MODE !== true && this.controls) {
            this.controls.manualMovement = false;
            this.controls.noMove = false;
            this.controls.desactivate();
          }
          break;
        case AppState.ABOUT:
          if (this.controls) {
            this.controls.manualMovement = true;
            this.controls.manualMovementDirection = new Vector3(10, 0, 0);
            this.controls.desactivate();
          }
          this.avatar.position.copy(ABOUT_POSITION);
          this.capsule.position.copy(ABOUT_POSITION);
          break;
      }
      resolve();
    });
  }

  setColor(bodyColor, emissiveColor, faceIndex = 0) {
    this.avatar.color = [bodyColor.r, bodyColor.g, bodyColor.b];
    this.avatar.emissiveAndFaceIndex = [
      emissiveColor.r * 3,
      emissiveColor.g * 3,
      emissiveColor.b * 3,
      IS_SAMSY_MODE ? 15 : faceIndex,
    ];
  }

  store() {
    if (appState.current === AppState.IDLE && this.avatar) {
      this._position = new Vector3();
      this._position.copy(this.avatar.position);
      this._position.y += 0.5;
    }
  }

  restore() {
    if (this.avatar && this._position) {
      this.avatar.position.copy(this._position);
      this.capsule.position.copy(this._position);
      this._position = null;
    }
  }

  async preload() {
    if (!this._initPromise) {
      this._initPromise = this.init();
    }
    return this._initPromise;
  }

  async init() {
    if (this._init) return;
    this._init = true;

    const ghostOpts = {
      loadingCallback: (gltf) => {
        gltf.scene.traverse((obj) => {
          if (obj.material) {
            obj.material.name += '_screen';
          }
        });
      },
      plugins: [hologramScreenPlugin],
      materialName: 'datscreen-trail',
      gpu: true,
    };

    // 主角与残影原型并发准备；残影网格就绪后其余 14 份同步复用创建，告别 15 轮串行 await
    const [playerAvatar, firstGhost] = await Promise.all([
      avatarFactory.get(),
      avatarManager.init('/vrm/owo3.vrm', ghostOpts),
    ]);

    this.avatar = playerAvatar;
    this.avatar.color = [DEFAULT_AVATAR_COLOR.r, DEFAULT_AVATAR_COLOR.g, DEFAULT_AVATAR_COLOR.b];
    this.avatar.scale.set(1.65, 1.65, 1.65);
    this.avatar.animate(this.animations.waving);

    const savedSkin = runtimeFlags.savedSkinIndex;
    let bodyColor = AVATAR_SKINS[0].color;
    let emissiveColor = AVATAR_SKINS[0].emissive;

    if (savedSkin != null && AVATAR_SKINS[savedSkin]) {
      bodyColor = AVATAR_SKINS[savedSkin].color;
      emissiveColor = AVATAR_SKINS[savedSkin].emissive;
      const faceIdx = AVATAR_SKINS[savedSkin].faceIndex;
      this.setColor(bodyColor, emissiveColor, faceIdx);
      multiplayer.updateColor(bodyColor.getHex(), this.avatar.emissiveAndFaceIndex);
    }

    if (IS_SAMSY_MODE) {
      this.setColor(bodyColor, emissiveColor, 15);
      multiplayer.updateColor(bodyColor.getHex(), this.avatar.emissiveAndFaceIndex);
    }

    this.capsule.position.copy(HOME_POSITION);
    this.avatar.position.copy(HOME_POSITION);

    // 15 holographic ghost trails
    firstGhost.scale = this.avatar.scale;
    firstGhost.visible = false;
    this.ghosts = [firstGhost];
    for (let i = 1; i < this.ghostNumbers; i++) {
      const ghost = avatarManager.createWrapper(firstGhost.mesh, ghostOpts);
      ghost.scale = this.avatar.scale;
      ghost.visible = false;
      this.ghosts.push(ghost);
    }

    // Two giant background monolith avatar silhouettes on the skyline
    const [giantA, giantB] = await Promise.all([avatarFactory.get(), avatarFactory.get()]);
    giantA.rotationY = Math.PI;
    giantA.position = { x: 250, y: 0, z: 260 };
    giantA.scale = { x: 200, y: 200, z: 200 };
    giantA.color = [0, 0, 0];

    giantB.rotationY = -Math.PI * 0.5;
    giantB.position = { x: 336.23543191451915, y: 0, z: -160.3989780550935 };
    giantB.scale = { x: 200, y: 200, z: 200 };
    giantB.color = [0, 0, 0];

    if ((IS_SAMSY_MODE || IS_DEBUG) && typeof window !== 'undefined') {
      window.player = this;
    }
  }

  preUpdate(dt, elapsed) {
    if (appState.current === AppState.ABOUT && this.avatar.position.x > 9000) {
      this.avatar.position.copy(ABOUT_POSITION);
      this.capsule.position.copy(ABOUT_POSITION);
    }

    if (this.controls.noMove === false) {
      this.displayTrails(dt);
    }

    this.controls.preUpdate(dt, elapsed);

    // Periodic eye blink on default face (index 0 <-> 1) — 原地改写第 4 位避免每帧新建数组
    const faceArr = this.avatar.emissiveAndFaceIndex;
    if (faceArr[3] === 0 || faceArr[3] === 1) {
      const phase = (elapsed * 0.25) % 1;
      let faceIdx = 0;
      if (
        (phase > 0.9 && phase < 0.9 + this.blinkTimeTransition) ||
        (phase > 0.85 && phase < 0.85 + this.blinkTimeTransition)
      ) {
        faceIdx = 1;
      }
      if (faceArr[3] !== faceIdx) {
        faceArr[3] = faceIdx;
      }
    }

    const speed = this.controls.actualVelocity.length();

    // Idle wave at camera after 6 seconds of standing still
    if (
      this.controls.manualMovement === false &&
      this.controls.noMove !== true &&
      this.controls.isMoving === false &&
      this.lookAtCameraAfterAFewSeconds &&
      this.lookAtCameraAfterAFewSecondsDone === false
    ) {
      this.lookAtCameraAfterAFewSecondsTime += dt;
      if (
        this.lookAtCameraAfterAFewSecondsTime > this.lookAtCameraAfterAFewSecondsThreshold &&
        this.isEmote === false
      ) {
        this.lookAtCameraAfterAFewSecondsTime = 0;
        this.lookAtCameraAfterAFewSecondsDone = true;
        this.currentEmote = this.animations.waving;
        eventBus.emit(Events.WAVING);
        this.isEmote = true;
      }
    } else if (this.controls.isMoving) {
      this.isEmote = false;
      this.lookAtCameraAfterAFewSecondsDone = false;
    }

    if (this.isEmote === false && this.lookAtCameraAfterAFewSecondsDone) {
      let diff = this.getLookAtTargetRotation() - this.capsule.rotation.y;
      while (diff > Math.PI) diff -= 2 * Math.PI;
      while (diff < -Math.PI) diff += 2 * Math.PI;
      this.capsule.rotation.y += diff * 2 * dt;
    }

    // Animation state machine
    if (this.controls.isGrounded) {
      const wasFalling = this.isFalling;
      this.isDoneDoubleJumping = false;
      this.isDoubleJumping = false;
      this.isFalling = false;

      if (this.isEmote && this.currentEmote != null) {
        this.avatar.animate(this.currentEmote);
      } else if (this.controls.isSprinting && speed > 0.1) {
        this.avatar.animate(this.animations.sprint);
      } else if (speed < 0.01) {
        if (wasFalling) {
          this.avatar.animate(this.animations.dropidle, () => {
            if (this.avatar.currentActionName === this.animations.dropidle) {
              this.avatar.animate(this.animations.idle);
            }
          });
        } else if (this.avatar.currentActionName !== this.animations.dropidle) {
          this.avatar.animate(this.animations.idle);
        }
      } else {
        this.avatar.animate(this.animations.run);
      }
    } else if (
      this.controls.jumpNumber === 2 &&
      this.isDoubleJumping === false &&
      this.isDoneDoubleJumping === false
    ) {
      this.isFalling = true;
      this.isDoubleJumping = true;
      this.avatar.animate(this.animations.jumpdouble, () => {
        this.isDoubleJumping = false;
        this.isDoneDoubleJumping = true;
        if (!this.controls.isGrounded && this.controls.jumpNumber === 2) {
          this.avatar.animate(this.animations.falling);
        }
      });
    } else if (this.controls.jumpNumber === 1 || this.isDoneDoubleJumping) {
      this.isFalling = true;
      this.isDoubleJumping = false;
      this.avatar.animate(this.animations.falling);
    } else {
      this.isFalling = true;
    }

    if (
      this.avatar.currentActionName !== this.animations.talking &&
      this.isEmote === false &&
      this.currentEmote === this.animations.talking &&
      this.grooveResolve
    ) {
      this.isEmote = false;
      if (this.grooveResolve) {
        this.grooveResolve();
        this.grooveResolve = null;
      }
    }

    tempVelocity.copy(this.controls.actualVelocity);
    tempVelocity.y = 0;
    cameraManager.current.updateVelocity(tempVelocity.length(), dt);
    this.capsule.getWorldDirection(tempVelocity);
    multiplayer.updatePosition(
      this.avatar.position.x,
      this.avatar.position.y,
      this.avatar.position.z,
      this.avatar.rotationY,
      this.avatar.currentActionName
    );
  }

  getLookAtTargetRotation() {
    const camPos = cameraManager.current.position;
    return Math.atan2(camPos.x - this.capsule.position.x, camPos.z - this.capsule.position.z) + Math.PI;
  }

  displayTrails(dt = 1 / 60) {
    this.tempVec2.set(this.controls.actualVelocity.x, this.controls.actualVelocity.z);
    const speedXZ = this.tempVec2.length() || 0;
    this.isPlayerMoving =
      (speedXZ > 0.15 && this.controls.isMoving) || appState.current === AppState.ABOUT;

    const nowSec = performance.now() * 0.001;
    if (this.isPlayerMoving && this.capsule && this.avatar) {
      this.ghostTimer += dt;
      if (this.ghostTimer >= this.ghostDelay) {
        this.ghostTimer = 0;
        const slot = this._ghostRing[this._ghostRingHead];
        slot.position.copy(this.avatar.position);
        slot.rotationY = this.capsule.rotation.y;
        slot.animation = this.avatar.currentActionName || this.animations.idle;
        slot.timestamp = nowSec;
        this._ghostRingHead = (this._ghostRingHead + 1) % this.ghostNumbers;
        if (this._ghostRingCount < this.ghostNumbers) {
          this._ghostRingCount++;
        }
      }
    }

    if (this.ghosts && this.ghosts.length === this.ghostNumbers) {
      for (let i = 0; i < this.ghostNumbers; i++) {
        const ghost = this.ghosts[i];
        if (this._ghostRingCount > i + 1) {
          const ringIdx =
            (this._ghostRingHead - 2 - i + this.ghostNumbers * 2) % this.ghostNumbers;
          const snapshot = this._ghostRing[ringIdx];
          ghost.position = snapshot.position;
          ghost.rotationY = snapshot.rotationY + Math.PI;
          ghost.visible = true;
          if (ghost.animate && snapshot.animation) {
            ghost.animate(snapshot.animation, null, true);
          }
          const age = nowSec - snapshot.timestamp;
          const progress = Math.min(age / this.ghostLifetime, 1);
          ghost.opacity = Math.max(this.startOpacity * (1 - progress), 0);
          if (ghost.update) ghost.update(dt);
        } else {
          ghost.visible = false;
        }
      }
    }

    if (this.isPlayerMoving) {
      this.staticTimer = 0;
    } else {
      this.staticTimer += dt;
      if (this.staticTimer > 2 && this._ghostRingCount > 0) {
        this._ghostRingHead = 0;
        this._ghostRingCount = 0;
        for (let i = 0; i < this.ghostNumbers; i++) {
          if (this.ghosts[i]) this.ghosts[i].visible = false;
        }
      }
    }
  }

  groove(partner) {
    return new Promise((resolve) => {
      this.isEmote = true;
      this.currentEmote = this.animations.talking;
      let rot;
      if (partner == null) {
        rot = this.getLookAtTargetRotation();
      } else if (partner.direction != null) {
        rot = partner.direction + Math.PI;
      } else {
        rot = partner.rotationY + Math.PI;
      }
      this.capsule.rotation.y = rot;
      this.avatar.rotationY = rot;
      multiplayer.updatePosition(
        this.avatar.position.x,
        this.avatar.position.y,
        this.avatar.position.z,
        this.avatar.rotationY,
        this.currentEmote
      );
      this.grooveResolve = resolve;
    });
  }

  postUpdate() {}

  activate() {
    if (this.controls == null) {
      this.controls = new PlayerControls(this.avatar, this.capsule);
    }
    this.controls.activate();
    this.addEvents();
  }

  desactivate() {
    if (this.controls) {
      this.controls.desactivate();
    }
    this.removeEvents();
  }

  addEvents() {
    if (this.preUpdateEvent == null) {
      this.preUpdateEvent = this.preUpdate.bind(this);
      eventBus.on(Events.PRE_UPDATE, this.preUpdateEvent);
      this.postUpdateEvent = this.postUpdate.bind(this);
      eventBus.on(Events.POST_UPDATE, this.postUpdateEvent);
    }
  }

  removeEvents() {
    if (this.preUpdateEvent != null) {
      eventBus.off(Events.PRE_UPDATE, this.preUpdateEvent);
      this.preUpdateEvent = null;
    }
    if (this.postUpdateEvent != null) {
      eventBus.off(Events.POST_UPDATE, this.postUpdateEvent);
      this.postUpdateEvent = null;
    }
  }
}

export const player = new Player();
