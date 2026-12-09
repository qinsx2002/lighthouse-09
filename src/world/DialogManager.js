import {
  DoubleSide,
  Mesh,
  MeshBasicNodeMaterial,
  Object3D,
  Shape,
  ShapeGeometry,
} from 'three/webgpu';
import {
  Fn,
  attribute,
  cameraPosition,
  cameraProjectionMatrix,
  cameraViewMatrix,
  cross,
  float,
  int,
  mat4,
  modelViewMatrix,
  normalize,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import gsap from 'gsap';
import { eventBus, Events } from '../config/events.js';
import { mainScene } from '../engine/MainScene.js';
import { disposePipelineMesh } from '../graphics/PipelineMesh.js';
import { textManager } from '../text/TextManager.js';

let sharedDialogVertexNode = null;

class DialogBackgroundMaterial extends MeshBasicNodeMaterial {
  constructor(options = {}) {
    super({
      color: options.color || 0x000000,
      transparent: false,
      side: DoubleSide,
    });
    this.name = 'DialogBackgroundMaterial';

    if (sharedDialogVertexNode == null) {
      const billboardOffset = (localPos, viewMat, origin, scaleVal, baseOffset) => {
        const base = vec3(baseOffset).toVar();
        const s = float(scaleVal).toVar();
        const center = vec3(origin).toVar();
        const vm = mat4(viewMat).toVar();
        const lp = vec3(localPos).toVar();

        const camZ = vec3(
          vm.element(int(0)).element(int(2)),
          vm.element(int(1)).element(int(2)),
          vm.element(int(2)).element(int(2))
        ).toVar();
        const lookPt = vec3(cameraPosition.add(camZ.mul(3000))).toVar();
        const forward = vec3(normalize(lookPt.sub(center))).toVar();
        const camY = vec3(
          vm.element(int(0)).element(int(1)),
          vm.element(int(1)).element(int(1)),
          vm.element(int(2)).element(int(1))
        ).toVar();
        const right = vec3(cross(camY, forward)).toVar();
        const up = vec3(cross(forward, right)).toVar();
        return vec3(base.add(right.mul(lp.x).mul(s)).add(up.mul(lp.y).mul(s))).toVar();
      };

      this.vertexNode = Fn(() => {
        const pos = attribute('position', 'vec3');
        const bbPos = billboardOffset(pos, cameraViewMatrix, vec3(0, 0, 0), vec2(1), vec3(0, 0, 0));
        const clipPos = cameraProjectionMatrix.mul(modelViewMatrix).mul(vec4(bbPos, 1));
        clipPos.w.subAssign(0.003);
        return clipPos;
      })();
      sharedDialogVertexNode = this.vertexNode;
    } else {
      this.vertexNode = sharedDialogVertexNode;
    }
  }
}

const BUBBLE_PADDING = 0.5;

export class DialogBubble extends Object3D {
  constructor(options) {
    super();
    this.opts = options;
    this.backgroundMesh = null;
    this.text = options.textBlock;
    this.update();
  }

  update(options = {}) {
    if (options.text) {
      this.text.update(options.text);
    }
    this.background = this.getBackground();
    this.background.position.set(this.text.size.center.x, this.text.size.center.y, 0);
    if (this.opts.billboard === false) {
      this.background.position.z = -0.1;
    }
    this.hide();
  }

  setPosition(pos) {
    if (pos.x != null) {
      this.position.x = pos.x;
      this.text.position.x = pos.x;
    }
    if (pos.y != null) {
      this.position.y = pos.y;
      this.text.position.y = pos.y;
    }
    if (pos.z != null) {
      this.position.z = pos.z;
      this.text.position.z = pos.z;
    }
  }

  show(charDelay = 0.05, startDelay = 0, holdDuration = 1) {
    return new Promise((resolve) => {
      this.tween = gsap.delayedCall(startDelay, () => {
        this.backgroundMesh.visible = true;
        this.nextShow(0, charDelay, holdDuration, resolve);
      });
    });
  }

  async showScript(script) {
    for (let i = 0; i < script.texts.length; i++) {
      this.hide();
      this.update({ text: script.texts[i] });
      await this.show(script.speed);
      this.tween = gsap.delayedCall(script.delay, () => {});
      await this.tween;
    }
    this.tween = gsap.delayedCall(script.delay, () => {});
    this.hide();
  }

  async nextShow(index = 0, charDelay = 0.2, holdDuration = 1, onComplete = () => {}) {
    if (index < this.text.wrappers.length) {
      const charProxy = this.text.wrappers[index];
      const nextIndex = index + 1;
      this.tween = gsap.delayedCall(charDelay, () => {
        eventBus.emit(Events.TEXT);
        charProxy.opacity = 1;
        this.nextShow(nextIndex, charDelay, holdDuration, onComplete);
      });
    } else {
      await gsap.delayedCall(holdDuration, () => {});
      onComplete();
    }
  }

  hide() {
    const wrappers = this.text.wrappers;
    for (let i = 0; i < wrappers.length; i++) {
      wrappers[i].opacity = 0;
    }
    if (this.backgroundMesh) {
      this.backgroundMesh.visible = false;
    }
  }

  getBackground() {
    const x = -this.text.size.width * 0.5 - BUBBLE_PADDING;
    const y = -this.text.size.height * 0.5 - BUBBLE_PADDING;
    const w = this.text.size.width + BUBBLE_PADDING * 2;
    const h = this.text.size.height + BUBBLE_PADDING * 2;
    const r = 0.5;

    const shape = new Shape();
    shape.moveTo(x, y + r);
    shape.lineTo(x, y + h - r);
    shape.quadraticCurveTo(x, y + h, x + r, y + h);
    shape.lineTo(x + w - r, y + h);
    shape.quadraticCurveTo(x + w, y + h, x + w, y + h - r);
    shape.lineTo(x + w, y + r);
    shape.quadraticCurveTo(x + w, y, x + w - r, y);
    shape.lineTo(x + r, y);
    shape.quadraticCurveTo(x, y, x, y + r);

    const geometry = new ShapeGeometry(shape);
    if (this.backgroundMesh == null) {
      const material =
        this.opts.billboard === false
          ? new MeshBasicNodeMaterial({
              color: this.opts.backgroundColor,
              transparent: true,
              opacity: this.opts.backgroundOpacity,
              side: DoubleSide,
            })
          : new DialogBackgroundMaterial({
              color: this.opts.backgroundColor,
              transparent: true,
              opacity: this.opts.backgroundOpacity,
              side: DoubleSide,
            });
      this.backgroundMesh = new Mesh(geometry, material);
      this.add(this.backgroundMesh);
    } else {
      this.backgroundMesh.geometry.dispose();
      this.backgroundMesh.geometry = geometry;
    }
    return this.backgroundMesh;
  }

  dispose() {
    if (this.tween) this.tween.kill();
    this.text.dispose();
    if (this.backgroundMesh) {
      disposePipelineMesh(this.backgroundMesh);
      this.backgroundMesh = null;
    }
  }
}

const DEFAULT_DIALOG_OPTS = {
  position: { x: 0, y: 0, z: 0 },
  billboard: true,
  align: 'center',
  width: 800,
  color: 0xffffff,
  backgroundOpacity: 0.5,
  backgroundColor: 0x0052ff,
  text: 'hello world',
};

class DialogManager extends Object3D {
  constructor() {
    super();
    this.name = 'DialogContainer';
    mainScene.add(this);
  }

  async get(anchor, options = {}) {
    const cfg = { ...DEFAULT_DIALOG_OPTS, ...options };
    const worldPos = anchor.position.clone
      ? anchor.position.clone()
      : { x: anchor.position.x || 0, y: anchor.position.y || 0, z: anchor.position.z || 0 };

    if (worldPos.add) {
      worldPos.add(cfg.position);
    } else {
      worldPos.x += cfg.position.x;
      worldPos.y += cfg.position.y;
      worldPos.z += cfg.position.z;
    }

    const textBlock = await textManager.get({
      instanced: true,
      instancedBillBoard: options.billboard,
      text: options.text,
      align: options.align,
      font: 'formadjrbold',
      color: cfg.color,
      width: cfg.width,
      opacity: 1,
      scale: { x: 1, y: 1, z: 1 },
      parent: this.container,
    });
    textBlock.position.copy(worldPos);
    cfg.textBlock = textBlock;

    const bubble = new DialogBubble(cfg);
    bubble.position.copy(worldPos);
    this.add(bubble);
    return bubble;
  }
}

export const dialogManager = new DialogManager();
