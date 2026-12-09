import { PerspectiveCamera, Vector2, Vector3, MathUtils } from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { eventBus, Events } from '../config/events.js';
import {
  canvas,
  IS_MOBILE,
  IS_EDITOR_MODE,
  IS_GAMEBOY_MODE,
  orientation,
  viewport,
} from '../config/env.js';
import {
  HOME_POSITION,
  ABOUT_POSITION,
  CAMERA_OFFSET,
  AVATAR_HEIGHT_SCALE,
  WORLD_FOG_RADIUS,
} from '../config/constants.js';
import { AppState, appState } from '../config/states.js';
import { mainScene } from './MainScene.js';

class CustomOrbitControls extends OrbitControls {
  constructor(camera, domElement) {
    super(camera, domElement);
    this.keyRotateSpeed = 15;
    this.keyPanSpeed = 100;
  }

  rotateLeft(angle) {
    this._rotateLeft(angle);
  }

  rotateUp(angle) {
    this._rotateUp(angle);
  }

  setPolarAngle(angle) {
    this._spherical.phi = angle;
  }

  setAzimuteAngle(angle) {
    this._spherical.theta = angle;
  }
}

class ResponsiveCamera extends PerspectiveCamera {
  constructor(fov, aspect, near, far) {
    super(fov, aspect, near, far);
    this.resizeEvent = this.resize.bind(this);
    eventBus.on(Events.RESIZE, this.resizeEvent);
    this.layers.enableAll();
  }

  resize(width, height) {
    this.aspect = width / height;
    this.updateProjectionMatrix();
  }
}

const tempLookAt = new Vector3();

export class MainCamera extends ResponsiveCamera {
  constructor(fov = 60, aspect = 1, near = 0.1, far = 2000) {
    super(fov, aspect, near, far);

    this.originalCurrentSmoothFov = 60;
    this.currentFovSmooth = 60;
    this.maxDistance = 8;
    this.minFovWorks = 70;
    this.minFovWorksMobile = { portrait: 90, landscape: 75 };
    this.minFov = IS_MOBILE ? 90 : 70;
    this.maxFov = IS_MOBILE ? 110 : 100;
    this.landscapeMinFov = 65;
    this.landscapeMaxFov = 75;
    this.deactivated = false;
    this._storePosition = null;
    this._storeTarget = null;
    this._mouse = new Vector2();
    this._mouseSmooth = new Vector2();
    this._mouseForce = new Vector2(9, 3);

    this.originalFar = far;
    this.position.set(0, 30, 0);

    if (!IS_EDITOR_MODE) {
      this.position.copy(HOME_POSITION);
      this.position.y += 0.8;
      this.position.z -= 6;
      this.position.y -= 1;
      this.lookAt(new Vector3(HOME_POSITION.x, HOME_POSITION.y, HOME_POSITION.z));

      this.controls = new CustomOrbitControls(this, canvas);
      this.controls.enableDamping = !IS_GAMEBOY_MODE;
      this.controls.dampingFactor = 0.1;
      this.controls.enablePan = false;
      this.controls.target.copy(HOME_POSITION);
      this.controls.minPolarAngle = 0.75;
      this.controls.maxPolarAngle = 2.5;
      this.controls.maxDistance = 8;
      this.controls.update();
    } else {
      this.controls = new CustomOrbitControls(this, canvas);
      this.position.copy(HOME_POSITION);
      this.position.z -= 10;
      this.position.y += 10;
      this.controls.target.copy(HOME_POSITION);
      this.controls.listenToKeyEvents(window);
      this.controls.zoomToCursor = true;
      this.controls.update();
    }

    if (typeof window !== 'undefined') {
      window.camera = this;
    }

    this.isTransitioning = false;
    this.transitionStartTime = 0;
    this.transitionDuration = 1.5;
    this.transitionStartPosition = new Vector3();
    this.transitionTargetPosition = new Vector3();
    this.basePosition = new Vector3();
    this.lookAtPosition = new Vector3();
    this.updateEvent = null;
    this.mouseMoveEvent = null;
  }

  rotateLeft(angle) {
    this.controls.rotateLeft(angle);
  }

  rotateUp(angle) {
    this.controls.rotateUp(angle);
  }

  updateVelocity(speed, dt) {
    const blend = Math.min(dt * 3, 0.2);
    const factor = MathUtils.smoothstep(speed, 0.12, 0.2);

    const targetFov =
      orientation.isLandscape && IS_MOBILE
        ? MathUtils.lerp(this.landscapeMinFov, this.landscapeMaxFov, factor)
        : MathUtils.lerp(this.minFov, this.maxFov, factor);

    this.currentFovSmooth = this.currentFovSmooth * (1 - blend) + blend * targetFov;
    this.maxDistance = this.maxDistance * (1 - blend) + blend * MathUtils.lerp(8, 6, factor);
    this.fov = this.currentFovSmooth;
    this.far = Math.min(this.originalFar, mainScene.far.value);
    this.updateProjectionMatrix();

    this.controls.maxDistance = this.maxDistance;
    this.controls.update();
  }

  setState(state) {
    this.removeWorksEvents();
    switch (state) {
      case AppState.VOID:
        break;
      case AppState.IDLE:
        if (appState.previous !== AppState.VOID) {
          this.fov = 100;
          this.currentFovSmooth = 100;
        }
        this.restore();
        this.controls.enableZoom = true;
        this.controls.enableRotate = true;
        this.controls.enablePan = true;
        this.activate();
        break;
      case AppState.WORKS:
        this.setupFov(state);
        this.desactivate();
        this.transportToWorks();
        this.addWorkEvents();
        break;
      case AppState.ABOUT:
        this.fov = 70;
        this.currentFovSmooth = 70;
        this.controls.enableZoom = false;
        this.controls.enableRotate = false;
        this.controls.enablePan = false;
        this.store();
        this.position.set(ABOUT_POSITION.x + 3, ABOUT_POSITION.y + 1, ABOUT_POSITION.z + 5);
        this.controls.target.set(ABOUT_POSITION.x, ABOUT_POSITION.y, ABOUT_POSITION.z);
        break;
    }
  }

  transportToWorks() {
    const dist = Math.max(70, this.calculateCameraDistance());
    this.basePosition = new Vector3(CAMERA_OFFSET.x, CAMERA_OFFSET.y - 5, CAMERA_OFFSET.z - dist);
    this.lookAtPosition = new Vector3(CAMERA_OFFSET.x, CAMERA_OFFSET.y, CAMERA_OFFSET.z);

    const dir = new Vector3().subVectors(this.basePosition, this.lookAtPosition).normalize();
    this.transitionStartPosition.copy(this.lookAtPosition).add(dir.multiplyScalar(dist + 25));
    this.transitionTargetPosition.copy(this.basePosition);
    this.isTransitioning = true;
    this.transitionStartTime = 0;
    this.position.copy(this.transitionStartPosition);
  }

  resize(width, height) {
    super.resize(width, height);
    if (appState.current === AppState.WORKS) {
      this.setupFov(appState.current);
      this.transportToWorks();
    }
  }

  activate() {
    if (this.deactivated) {
      this.deactivated = false;
      this.controls.enabled = true;
      this.restore();
      this.controls.update();
    }
  }

  store() {
    if (appState.current === AppState.IDLE) {
      this._storePosition = new Vector3().copy(this.position);
      this._storeTarget = new Vector3().copy(this.controls.target);
    }
  }

  restore() {
    if (this._storePosition != null) {
      this.controls.target.copy(this._storeTarget);
      this.position.copy(this._storePosition);
      this._storeTarget = null;
      this._storePosition = null;
    }
  }

  desactivate() {
    this.deactivated = true;
    this.store();
    this.controls.enabled = false;
  }

  update(dt, time) {
    if (this.controls.enableDamping) {
      this.controls.update(dt);
    }
    const blend = Math.min(dt * 3, 0.3);
    const inv = 1 - blend;

    if (this.isTransitioning) {
      this.transitionStartTime += dt;
      const t = Math.min(this.transitionStartTime / this.transitionDuration, 1);
      const eased = 1 - (1 - t) ** 3;
      this.basePosition.lerpVectors(this.transitionStartPosition, this.transitionTargetPosition, eased);
      if (t >= 1) {
        this.isTransitioning = false;
        this.basePosition.copy(this.transitionTargetPosition);
      }
    }

    this._mouseSmooth.x = this._mouseSmooth.x * inv + blend * this._mouse.x;
    this._mouseSmooth.y = this._mouseSmooth.y * inv + blend * this._mouse.y;

    this.position.set(
      this.basePosition.x + this._mouseSmooth.x * this._mouseForce.x + Math.sin(time) * 2,
      this.basePosition.y + this._mouseSmooth.y * this._mouseForce.y + Math.cos(time) * 2,
      this.basePosition.z
    );

    tempLookAt.copy(this.lookAtPosition);
    tempLookAt.x += this._mouseSmooth.x * this._mouseForce.x * 0.5;
    this.lookAt(tempLookAt);
  }

  setupFov(state) {
    if (state === AppState.WORKS || state === AppState.INFO) {
      if (IS_MOBILE) {
        this.fov = orientation.isPortrait
          ? this.minFovWorksMobile.portrait
          : this.minFovWorksMobile.landscape;
      } else {
        this.fov = this.minFovWorks;
      }
    }
    this.updateProjectionMatrix();
  }

  mouseMove(e) {
    this._mouse.x = e.normalized.x;
    this._mouse.y = e.normalized.y;
  }

  addWorkEvents() {
    if (this.updateEvent == null) {
      this.updateEvent = this.update.bind(this);
      eventBus.on(Events.PRE_UPDATE, this.updateEvent);
    }
    if (!IS_MOBILE && this.mouseMoveEvent == null) {
      this.mouseMoveEvent = this.mouseMove.bind(this);
      eventBus.on(Events.MOUSE_MOVE, this.mouseMoveEvent);
    }
  }

  removeWorksEvents() {
    if (this.updateEvent != null) {
      eventBus.off(Events.PRE_UPDATE, this.updateEvent);
      this.updateEvent = null;
    }
    if (this.mouseMoveEvent != null) {
      eventBus.off(Events.MOUSE_MOVE, this.mouseMoveEvent);
      this.mouseMoveEvent = null;
    }
  }

  calculateCameraDistance() {
    const targetSpan = (WORLD_FOG_RADIUS + (IS_MOBILE ? 10 : 30)) * AVATAR_HEIGHT_SCALE;
    const vFov = (this.fov * Math.PI) / 180;
    const aspect = (viewport.w || window.innerWidth) / (viewport.h || window.innerHeight || 1);
    const hFov = 2 * Math.atan(Math.tan(vFov / 2) * aspect);
    return targetSpan / 2 / Math.tan(hFov / 2);
  }
}
