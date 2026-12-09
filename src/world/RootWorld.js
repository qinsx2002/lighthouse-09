import { Group } from 'three/webgpu';
import { AppState } from '../config/states.js';
import { MainWorldScene } from './MainWorldScene.js';

export class RootWorld extends Group {
  async preload() {
    this.scene1 = new MainWorldScene();
    await this.scene1.preload();
  }

  async setState(nextState, opts) {
    const tasks = [];
    switch (nextState) {
      case AppState.VOID:
        tasks.push(this.scene1.init());
        this.add(this.scene1);
        tasks.push(this.scene1.setState(nextState, opts));
        break;
      case AppState.IDLE:
        tasks.push(this.scene1.setState(nextState, opts));
        break;
      case AppState.WORKS:
      case AppState.INFO:
      case AppState.ABOUT:
        await this.scene1.setState(nextState, opts);
        break;
    }

    const results = await Promise.all(tasks);
    await this.stateDone(nextState, opts);
    return results.flat();
  }

  async stateDone() {
    return [];
  }

  setCurrentWork(work) {
    return this.scene1.setCurrentWork(work);
  }
}
