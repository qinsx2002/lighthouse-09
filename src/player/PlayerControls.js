import { Box3, Euler, Line3, Matrix4, Raycaster, Vector3 } from 'three/webgpu';
import { eventBus, Events } from '../config/events.js';
import { IS_MOBILE } from '../config/env.js';
import { cameraManager } from '../engine/CameraManager.js';
import { collisionManager } from '../engine/CollisionManager.js';
import { VirtualJoystick } from './VirtualJoystick.js';

let keyForward = false;
let keyBackward = false;
let keyLeft = false;
let keyRight = false;

const UP_AXIS = new Vector3(0, 1, 0);
const tempTriPoint = new Vector3();
const tempSegPoint = new Vector3();
const tempBox = new Box3();
const tempMat = new Matrix4();
const tempSegment = new Line3();
const tempEuler = new Euler(0, Math.PI, 0, 'XYZ');
const facingAccum = new Vector3();
const worldMoveDir = new Vector3();
const prevPosition = new Vector3();
const inputVector = new Vector3(0, 0, 0);
const camDelta = new Vector3();
const targetPos = new Vector3();
const camOrigin = new Vector3();
const camCandidate = new Vector3();

const MOVE_CONFIG = {
  playerSpeed: 5,
  physicsSteps: 3,
  rotationLerpFactor: 10,
  cameraOffsetY: 1.8,
  accelerationRate: 1.2,
  maxSpeedMultiplier: 3,
  decelerationRate: 3,
  cameraCollisionBuffer: 0.2,
  cameraRestoreSpeed: 3,
};

const JUMP_CONFIG = {
  timeToJumpApex: 0.34,
  jumpAltitude: 6,
  timeToGround: 0.35,
  maxJumps: 2,
  sprintBoost: 2,
  coyoteTime: 0.1,
};

export class PlayerControls {
  constructor(avatar, capsule) {
    this.dirVec = new Vector3();
    this.raycaster = new Raycaster();
    this.timeJump = null;
    this._storedTarget = new Vector3();
    this._storedPosition = new Vector3();

    this.player = avatar;
    this.player.rotationY = Math.PI;
    this.capsule = capsule;
    this.jumpNumber = 0;
    this.isSprinting = false;
    this.isGrounded = false;
    this.playerVelocity = new Vector3(0, 0, 0);
    this.actualVelocity = new Vector3(0, 0, 0);
    this.shouldCheckJump = false;
    this.jumpStartTime = 0;
    this.jumpEndTime = 0;
    this.jumpStartPos = new Vector3();
    this.lastGroundLeave = 0;
    this.gravity = (2 * JUMP_CONFIG.jumpAltitude) / JUMP_CONFIG.timeToGround ** 2;
    this.currentSpeedMultiplier = 1;
    this.isMoving = false;
    this.noMove = false;
    this.manualMovement = false;
    this.manualMovementDirection = new Vector3(0, 0, 0);
    this.idealCameraDistance = 5;
    this.cameraDistanceSet = false;
    this.joystickInput = { x: 0, z: 0, power: 0 };
    this.jumpButtonPressed = false;

    if (IS_MOBILE) {
      this.joystick = new VirtualJoystick({
        outerRadius: 50,
        innerRadius: 25,
        position: { x: 30, y: 80 },
        landscapePosition: { x: 30, y: 40 },
        positionFrom: 'bottom-left',
        outerColor: 'rgba(0, 0, 0, 0.3)',
        innerColor: 'rgba(255, 255, 255, 0.8)',
        jumpButton: true,
        jumpButtonRadius: 50,
        jumpButtonPosition: { x: 30, y: 80 },
        landscapeJumpButtonPosition: { x: 30, y: 40 },
        jumpButtonPositionFrom: 'bottom-right',
        jumpButtonColor: 'rgba(0, 0, 0, 0.3)',
        jumpButtonImage: '/textures/up.png',
        onChange: this.onJoystickChange.bind(this),
        onStart: this.onJoystickStart.bind(this),
        onEnd: this.onJoystickEnd.bind(this),
        onJumpStart: this.onJumpButtonDown.bind(this),
        onJumpEnd: this.onJumpButtonUp.bind(this),
      });
    }
  }

  onJoystickChange({ angle, power }) {
    const rad = (angle * Math.PI) / 180;
    this.joystickInput.x = Math.cos(rad) * power;
    this.joystickInput.z = -Math.sin(rad) * power;
    this.joystickInput.power = power;
    const deadzone = 0.1;
    keyForward = this.joystickInput.z < -deadzone;
    keyBackward = this.joystickInput.z > deadzone;
    keyLeft = this.joystickInput.x < -deadzone;
    keyRight = this.joystickInput.x > deadzone;
  }

  onJoystickStart() {}

  onJoystickEnd() {
    this.joystickInput = { x: 0, z: 0, power: 0 };
    keyForward = false;
    keyBackward = false;
    keyLeft = false;
    keyRight = false;
  }

  onJumpButtonDown(e) {
    if (e && e.preventDefault) e.preventDefault();
    this.jumpButtonPressed = true;
    this.beginJump(performance.now());
  }

  onJumpButtonUp(e) {
    if (e && e.preventDefault) e.preventDefault();
    this.jumpButtonPressed = false;
  }

  preUpdate(dt, elapsed) {
    const clampedDt = Math.min(dt, 1);
    const steps = MOVE_CONFIG.physicsSteps;

    if (this.noMove === true) {
      this.currentSpeedMultiplier = 0;
    } else {
      this.updateSpeedMultiplier(clampedDt);
    }

    prevPosition.copy(this.capsule.position);
    const isRestingOnGround =
      this.isGrounded &&
      !this.isMoving &&
      !this.manualMovement &&
      !this.shouldCheckJump &&
      !this.isJumping &&
      Math.abs(this.playerVelocity.x) < 1e-4 &&
      Math.abs(this.playerVelocity.y) < 1e-4 &&
      Math.abs(this.playerVelocity.z) < 1e-4;

    if (isRestingOnGround) {
      this.lastGroundLeave = elapsed;
      this.syncCameraTarget();
    } else {
      for (let i = 0; i < steps; i++) {
        this.updatePlayer(clampedDt / steps, elapsed);
      }
    }

    this.checkCameraCollisions(clampedDt);
    this.actualVelocity.copy(this.capsule.position).sub(prevPosition);
    prevPosition.copy(this.capsule.position);

    const curRot = this.player.rotationY - Math.PI;
    const targetRot = this.capsule.rotation.y;
    const diff = Math.atan2(Math.sin(targetRot - curRot), Math.cos(targetRot - curRot));
    tempEuler.set(
      this.capsule.rotation.x,
      curRot + diff * Math.min(1, clampedDt * MOVE_CONFIG.rotationLerpFactor),
      this.capsule.rotation.z
    );
    this.player.rotationY = tempEuler.y + Math.PI;
  }

  updateSpeedMultiplier(dt) {
    if (IS_MOBILE) {
      this.isMoving = this.joystickInput.power > 0.1;
    } else {
      this.isMoving = keyForward || keyBackward || keyLeft || keyRight;
    }

    if (this.isMoving) {
      this.currentSpeedMultiplier = Math.min(
        MOVE_CONFIG.maxSpeedMultiplier,
        this.currentSpeedMultiplier + MOVE_CONFIG.accelerationRate * dt
      );
    } else {
      this.currentSpeedMultiplier = Math.max(
        1,
        this.currentSpeedMultiplier - MOVE_CONFIG.decelerationRate * dt
      );
    }
  }

  checkCameraCollisions(dt) {
    const collider = collisionManager.collider;
    if (!collider) return false;

    const clampedDt = Math.min(dt, 0.2);
    const cam = cameraManager.current;
    if (!this.cameraDistanceSet) {
      this.idealCameraDistance = cam.controls.maxDistance;
      this.cameraDistanceSet = true;
    }

    const currentDist = cam.position.distanceTo(cam.controls.target);
    this.dirVec.set(0, 0, 0).subVectors(cam.position, cam.controls.target).normalize();
    camOrigin.copy(cam.controls.target);

    this.raycaster.set(camOrigin, this.dirVec);
    this.raycaster.firstHitOnly = true;
    this.raycaster.near = 0;
    this.raycaster.far = this.idealCameraDistance;

    const hits = this.raycaster.intersectObject(collider, true);
    if (hits && hits.length > 0) {
      const safeDist = hits[0].distance - MOVE_CONFIG.cameraCollisionBuffer;
      if (safeDist < currentDist) {
        cam.position.copy(camOrigin).addScaledVector(this.dirVec, safeDist);
        return true;
      }
    }

    if (currentDist < this.idealCameraDistance) {
      const step =
        (this.idealCameraDistance - currentDist) *
        Math.min(1, clampedDt * MOVE_CONFIG.cameraRestoreSpeed);
      if (step > 0.01) {
        camCandidate.copy(cam.position).addScaledVector(this.dirVec, step);
        this.raycaster.set(camOrigin, this.dirVec);
        this.raycaster.far = currentDist + step + MOVE_CONFIG.cameraCollisionBuffer;
        const backHits = this.raycaster.intersectObject(collider, true);
        if (!backHits || backHits.length === 0) {
          cam.position.copy(camCandidate);
          return true;
        }
      }
    }

    return false;
  }

  syncCameraTarget() {
    const cam = cameraManager.current;
    const camOffset = camDelta.subVectors(cam.position, cam.controls.target);
    targetPos.set(
      this.capsule.position.x,
      this.capsule.position.y + MOVE_CONFIG.cameraOffsetY,
      this.capsule.position.z
    );
    cam.controls.target.copy(targetPos);
    cam.position.copy(targetPos).add(camOffset);
  }

  updatePlayer(stepDt, elapsed) {
    this.applyJump(stepDt, elapsed);

    this.playerVelocity.y -= this.gravity * stepDt;
    if (Math.abs(this.playerVelocity.x) < 0.03) this.playerVelocity.x = 0;
    if (Math.abs(this.playerVelocity.y) < 0.03) this.playerVelocity.y = 0;
    if (Math.abs(this.playerVelocity.z) < 0.03) this.playerVelocity.z = 0;

    this.capsule.position.addScaledVector(this.playerVelocity, stepDt);
    facingAccum.set(0, 0, 0);
    worldMoveDir.set(0, 0, 0);

    const cam = cameraManager.current;
    const azimuth = cam.controls.getAzimuthalAngle();
    let stepDist =
      MOVE_CONFIG.playerSpeed *
      this.currentSpeedMultiplier *
      stepDt *
      (this.isSprinting ? JUMP_CONFIG.sprintBoost : 1);

    inputVector.set(0, 0, 0);
    if (IS_MOBILE) {
      if (this.joystickInput.power > 0.1) {
        inputVector.x = this.joystickInput.x;
        inputVector.z = this.joystickInput.z;
      }
    } else {
      if (keyForward) inputVector.z -= 1;
      if (keyBackward) inputVector.z += 1;
      if (keyLeft) inputVector.x -= 1;
      if (keyRight) inputVector.x += 1;
    }

    if (this.manualMovement) {
      inputVector.copy(this.manualMovementDirection);
      stepDist = MOVE_CONFIG.playerSpeed * this.manualMovementDirection.length() * stepDt;
      inputVector.normalize();
      this.capsule.position.addScaledVector(inputVector, stepDist);
      worldMoveDir.copy(inputVector);
      facingAccum.add(worldMoveDir);
    } else if (inputVector.length() > 0) {
      inputVector.normalize();
      worldMoveDir.copy(inputVector).applyAxisAngle(UP_AXIS, azimuth);
      this.capsule.position.addScaledVector(worldMoveDir, stepDist);
      facingAccum.add(worldMoveDir);
    }

    this.inputDirection = inputVector;
    this.capsule.updateMatrixWorld();

    const capsuleInfo = this.capsule.capsuleInfo;
    const collider = collisionManager.collider;

    if (collider && collider.geometry && collider.geometry.boundsTree) {
      tempBox.makeEmpty();
      tempMat.copy(collider.matrixWorld).invert();
      tempSegment.copy(capsuleInfo.segment);
      tempSegment.start.applyMatrix4(this.capsule.matrixWorld).applyMatrix4(tempMat);
      tempSegment.end.applyMatrix4(this.capsule.matrixWorld).applyMatrix4(tempMat);

      tempBox.expandByPoint(tempSegment.start);
      tempBox.expandByPoint(tempSegment.end);
      tempBox.min.addScalar(-capsuleInfo.radius);
      tempBox.max.addScalar(capsuleInfo.radius);

      if (this.shapeCastOp == null) {
        this.shapeCastOp = {
          intersectsBounds: (box) => box.intersectsBox(tempBox),
          intersectsTriangle: (tri) => {
            const dist = tri.closestPointToSegment(tempSegment, tempTriPoint, tempSegPoint);
            if (dist < capsuleInfo.radius) {
              const depth = capsuleInfo.radius - dist;
              const pushDir = tempSegPoint.sub(tempTriPoint).normalize();
              tempSegment.start.addScaledVector(pushDir, depth);
              tempSegment.end.addScaledVector(pushDir, depth);
            }
          },
        };
      }

      collider.geometry.boundsTree.shapecast(this.shapeCastOp);

      const resolvedStart = tempTriPoint;
      resolvedStart.copy(tempSegment.start).applyMatrix4(collider.matrixWorld);
      const deltaVec = tempSegPoint;
      deltaVec.subVectors(resolvedStart, this.capsule.position);

      this.isGrounded = deltaVec.y > Math.abs(stepDt * this.playerVelocity.y * 0.25);
      if (this.isGrounded) {
        this.jumpNumber = 0;
      }

      const offsetLen = Math.max(0, deltaVec.length() - 0.00001);
      deltaVec.normalize().multiplyScalar(offsetLen);
      this.capsule.position.add(deltaVec);

      if (this.isGrounded) {
        this.playerVelocity.set(0, 0, 0);
      } else {
        deltaVec.normalize();
        this.playerVelocity.addScaledVector(deltaVec, -deltaVec.dot(this.playerVelocity));
      }
    }

    if (facingAccum.length() > 0) {
      facingAccum.normalize();
      const yaw = Math.atan2(facingAccum.x, -facingAccum.z);
      this.capsule.rotation.set(0, -yaw, 0);
    }

    if (this.capsule.position.y < 0.5) {
      this.capsule.position.y = 0.50001;
      this.isGrounded = true;
      this.playerVelocity.y = 0;
    }

    this.player.position.copy(this.capsule.position);
    this.player.position.y -= capsuleInfo.radius;
    this.player.position.y = Math.max(0, this.player.position.y);

    this.syncCameraTarget();
  }

  applyJump(_stepDt, elapsed) {
    if (this.isGrounded) {
      this.isJumping = false;
      this.jumpNumber = 0;
      this.lastGroundLeave = elapsed;
    } else {
      const withinCoyote =
        !this.isJumping && elapsed - this.lastGroundLeave < JUMP_CONFIG.coyoteTime;
      if (withinCoyote) {
        this.jumpNumber = 0;
      } else if (this.jumpNumber === 0) {
        this.jumpNumber = 1;
      }
    }

    if (this.jumpEndTime < elapsed) {
      this.isJumping = false;
    }

    if (this.shouldCheckJump && this.jumpNumber < JUMP_CONFIG.maxJumps) {
      this.jumpStartTime = elapsed;
      this.jumpEndTime = this.jumpStartTime + JUMP_CONFIG.timeToJumpApex;
      this.jumpStartPos.copy(this.capsule.position);
      this.isJumping = true;
      eventBus.emit(Events.JUMP);

      const jumpVel = (2 * JUMP_CONFIG.jumpAltitude) / JUMP_CONFIG.timeToJumpApex;
      this.playerVelocity.y = jumpVel;
      this.jumpNumber++;
      this.shouldCheckJump = false;
      if (this.isGrounded) {
        this.isGrounded = false;
      }
    } else if (this.shouldCheckJump) {
      this.shouldCheckJump = false;
    }
  }

  keyDown(e) {
    if (IS_MOBILE) return;
    switch (e.code) {
      case 'KeyW':
      case 'ArrowUp':
        keyForward = true;
        break;
      case 'KeyS':
      case 'ArrowDown':
        keyBackward = true;
        break;
      case 'KeyD':
      case 'ArrowRight':
        keyRight = true;
        break;
      case 'KeyA':
      case 'ArrowLeft':
        keyLeft = true;
        break;
      case 'Space':
        this.beginJump(e.timeStamp);
        break;
      case 'ShiftLeft':
      case 'ShiftRight':
        this.isSprinting = true;
        break;
    }
  }

  keyUp(e) {
    if (IS_MOBILE) return;
    switch (e.code) {
      case 'KeyW':
      case 'ArrowUp':
        keyForward = false;
        break;
      case 'KeyS':
      case 'ArrowDown':
        keyBackward = false;
        break;
      case 'KeyD':
      case 'ArrowRight':
        keyRight = false;
        break;
      case 'KeyA':
      case 'ArrowLeft':
        keyLeft = false;
        break;
      case 'ShiftLeft':
      case 'ShiftRight':
        this.isSprinting = false;
        break;
    }
  }

  beginJump(timestamp) {
    this.timeJump = timestamp;
    if (!((this.jumpEndTime || Infinity) < this.jumpStartTime)) {
      this.shouldCheckJump = true;
      this.potentialJumpStartTime = timestamp / 1000;
    }
  }

  activate() {
    this.addEvents();
    if (IS_MOBILE && this.joystick) {
      this.joystick.activate();
    }
  }

  desactivate() {
    this.removeEvents();
    if (IS_MOBILE && this.joystick) {
      this.joystick.desactivate();
    }
  }

  deactivate() {
    this.desactivate();
  }

  resize() {
    if (IS_MOBILE && this.joystick) {
      this.joystick.resize();
    }
  }

  addEvents() {
    if (IS_MOBILE) {
      if (this.resizeEvent == null) {
        this.resizeEvent = this.resize.bind(this);
        eventBus.on(Events.RESIZE, this.resizeEvent);
      }
    } else if (this.keyDownEvent == null) {
      this.keyDownEvent = this.keyDown.bind(this);
      eventBus.on(Events.KEY_DOWN, this.keyDownEvent);
      this.keyUpEvent = this.keyUp.bind(this);
      eventBus.on(Events.KEY_UP, this.keyUpEvent);
    }
  }

  removeEvents() {
    keyForward = false;
    keyBackward = false;
    keyLeft = false;
    keyRight = false;
    this.isSprinting = false;
    if (IS_MOBILE) {
      if (this.resizeEvent != null) {
        eventBus.off(Events.RESIZE, this.resizeEvent);
      }
      this.resizeEvent = null;
    } else if (this.keyDownEvent != null) {
      eventBus.off(Events.KEY_DOWN, this.keyDownEvent);
      this.keyDownEvent = null;
      eventBus.off(Events.KEY_UP, this.keyUpEvent);
      this.keyUpEvent = null;
    }
  }

  dispose() {
    this.desactivate();
    if (IS_MOBILE && this.joystick) {
      this.joystick.dispose();
    }
  }
}
