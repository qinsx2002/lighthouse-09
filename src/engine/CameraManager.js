import { Frustum, Matrix4 } from 'three/webgpu';
import { eventBus, Events } from '../config/events.js';
import { AppState } from '../config/states.js';
import { MainCamera } from './Camera.js';

class CameraManager {
  constructor() {
    this.cameraPool = {
      main: new MainCamera(),
    };
    this.frustum = new Frustum();
    this.projScreenMatrix = new Matrix4();
    this._current = this.cameraPool.main;
    eventBus.on(Events.PRE_UPDATE, this.update.bind(this));
  }

  update() {
    this.updateFrustum();
  }

  updateFrustum(cam = null) {
    const active = cam || this.current;
    this.projScreenMatrix.multiplyMatrices(active.projectionMatrix, active.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.projScreenMatrix);
  }

  setState(state) {
    switch (state) {
      case AppState.IDLE:
      case AppState.VOID:
      case AppState.WORKS:
      case AppState.ABOUT:
        this.current.setState(state);
        break;
    }
  }

  set current(cam) {
    if (this._current?.desactivate) {
      this._current.desactivate();
    }
    this._current = cam;
    if (this._current?.activate) {
      this._current.activate();
    }
  }

  get current() {
    return this._current;
  }
}

export const cameraManager = new CameraManager();
