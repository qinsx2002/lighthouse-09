import { Color, MathUtils, Mesh, MeshBasicMaterial, Object3D, Raycaster, Vector2 } from 'three/webgpu';
import gsap from 'gsap';
import { eventBus, Events } from '../config/events.js';
import { IS_DESKTOP, IS_MOBILE, viewport } from '../config/env.js';
import { appState } from '../config/states.js';
import { cameraManager } from '../engine/CameraManager.js';
import { createRoundedRectGeometry } from '../graphics/RoundedRectGeometry.js';
import { textManager } from '../text/TextManager.js';
import { TextGlitch3D } from '../text/TextGlitch3D.js';

const UI_SCALE = IS_DESKTOP ? 1 : 1.5;
const TITLE_SCALE = 20 * UI_SCALE;
const BUTTON_SCALE = 4.5 * UI_SCALE;
const PILL_PAD_X = 1.2;
const PILL_PAD_Y = 0.4;
const PILL_RADIUS = 0.33;
const PILL_SEGMENTS = 10;
const PILL_IDLE_OPACITY = 0.65;
const VISIT_OFFSET_X = -11;

export class WorksText3D extends Object3D {
  constructor(videoHandler) {
    super();
    this.isTransitioning = false;
    this.isOpacityVisible = true;
    this.lastRaycastedMesh = null;
    this.lastHoverElement = null;

    this.videoHandler = videoHandler;
    this.raycaster = new Raycaster();
    this.mouse = new Vector2(0, 0);
    this.currentIndex = -1;
    this.animateDirection = -1;
    this.currentOpacity = 1;
    this.isHiding = false;
    this.mouseDownRaycast = false;
    this.raycastMeshes = [];
    this.localData = null;
    this.currentData = null;
    this.offset = 5;
    this.duration = 0.5;
    this.textGlitchVisit = null;
    this.textGlitchInfos = null;
  }

  async initText(worksData) {
    this.localData = worksData;
    const accent = new Color(0xff0022);
    const rgb = [accent.r, accent.g, accent.b];
    await this.createFonts(rgb);
    this.setupRaycastMeshes();
  }

  async createFonts(titleRgb) {
    this.titleFont = await textManager.get({
      lineHeight: 37,
      text: 'CLONEX',
      instanced: false,
      align: 'left',
      color: titleRgb,
      font: 'formadjrbold',
    });
    this.positionFont(this.titleFont, TITLE_SCALE);

    this.infosFont = await textManager.get({
      lineHeight: 37,
      text: 'INFOS',
      instanced: false,
      align: 'left',
      color: [0, 0, 0],
      font: 'formadjrbold',
    });
    this.positionFont(this.infosFont, BUTTON_SCALE, -3.3 * UI_SCALE);

    this.visitFont = await textManager.get({
      lineHeight: 37,
      text: 'VISIT',
      instanced: false,
      align: 'left',
      color: [0, 0, 0],
      font: 'formadjrbold',
    });
    this.positionFont(this.visitFont, BUTTON_SCALE, -0.6 * UI_SCALE);

    this.alignFontGeometry(this.infosFont);
    this.alignFontGeometry(this.visitFont);
  }

  positionFont(fontMesh, scale, offsetX = 0) {
    fontMesh.scale.set(scale, scale, scale);
    fontMesh.position.z = -20;
    fontMesh.position.x = this.videoHandler.videoMesh.scale.x + offsetX;
    fontMesh.position.y = this.videoHandler.videoMesh.scale.y * 0.5;
    fontMesh.rotation.set(0, Math.PI, 0);
  }

  alignFontGeometry(fontMesh) {
    fontMesh.mesh.geometry.computeBoundingBox();
    fontMesh.mesh.position.x = -fontMesh.mesh.geometry.boundingBox.min.x;
  }

  setupRaycastMeshes() {
    this.raycastMeshes = [];
    this.createRaycastMesh(this.infosFont, 'infos', 0xff0022);
    this.createRaycastMesh(this.visitFont, 'visit', 0xff0022);
  }

  createRaycastMesh(fontObj, tag, colorHex) {
    const box = fontObj.mesh.geometry.boundingBox;
    const mesh = new Mesh(
      createRoundedRectGeometry(
        box.max.x - box.min.x + PILL_PAD_X,
        box.max.y - box.min.y + PILL_PAD_Y,
        PILL_RADIUS,
        PILL_SEGMENTS
      ),
      new MeshBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity: 0.8,
      })
    );
    mesh.geometry.computeBoundingBox();
    mesh.geometry.translate(-mesh.geometry.boundingBox.min.x - PILL_PAD_X * 0.5, 0, 0);
    mesh.position.z -= 0.01;
    mesh._data = tag;
    fontObj.add(mesh);
    fontObj.raycastMesh = mesh;
    this.raycastMeshes.push(mesh);
    return mesh;
  }

  show(index, direction = -1, force = false) {
    if (this.currentIndex === index && !force) return;
    this.isHiding = false;
    this.currentIndex = index;
    this.updateTextContent(index);
    this.animateIn(direction, force);
  }

  hide(direction = -1) {
    if (!this.isHiding) {
      this.isHiding = true;
      this.animateOut(direction);
    }
  }

  animateIn(direction, delayed = false) {
    this.isTransitioning = true;
    this.killTweens();
    this.position.x = (direction === 1 ? -this.offset : this.offset) * 0.5;
    this.currentOpacity = 0;
    this.updateOpacity(0);
    const delaySec = delayed ? 0.75 : 0;
    this.visible = false;

    gsap.to(this.position, {
      x: 0,
      delay: delaySec,
      duration: 1,
      ease: 'power2.out',
      onUpdate: () => {
        this.visible = true;
      },
    });

    gsap.to(this, {
      delay: delaySec,
      currentOpacity: 1,
      duration: this.duration,
      onUpdate: () => this.updateOpacity(this.currentOpacity),
      onComplete: () => {
        this.isTransitioning = false;
      },
    });
  }

  animateOut(direction) {
    this.killTweens();
    this.isTransitioning = true;
    const delta = direction === -1 ? -this.offset : this.offset;

    gsap.to(this.position, {
      x: this.position.x + delta,
      duration: 1,
      ease: 'power2.out',
    });
    gsap.to(this, {
      currentOpacity: 0,
      duration: this.duration * 0.75,
      onUpdate: () => this.updateOpacity(this.currentOpacity),
      onComplete: () => {
        this.isTransitioning = false;
      },
    });
  }

  killTweens() {
    gsap.killTweensOf(this.position);
    gsap.killTweensOf(this);
  }

  updateTextContent(index) {
    const item = this.localData.content[index];
    const cleanTitle = item.title.replace(/<\/br>/g, '\n');
    this.currentData = item;

    if (item.url && appState.current) {
      this.add(this.visitFont);
    } else {
      this.remove(this.visitFont);
    }

    this.updateTitleFont(cleanTitle);
    this.positionInfoFonts();
  }

  updateTitleFont(text) {
    this.titleFont.update({ text });
    this.titleFont.mesh.geometry.computeBoundingBox();
    const box = this.titleFont.mesh.geometry.boundingBox;
    const width = box.max.x - box.min.x;
    const t = MathUtils.smoothstep(width, 2, 3);
    const sc = MathUtils.lerp(TITLE_SCALE, TITLE_SCALE * 0.75, t);
    this.titleFont.scale.set(sc, sc, sc);
    this.titleFont.mesh.geometry.translate(-box.min.x, 0, 0);
  }

  positionInfoFonts() {
    const box = this.titleFont.mesh.geometry.boundingBox;
    const height = box.max.y - box.min.y;
    this.infosFont.scale.set(BUTTON_SCALE, BUTTON_SCALE, BUTTON_SCALE);
    this.infosFont.position.y =
      this.titleFont.position.y - this.titleFont.scale.y * 0.5 * height - 2.5 * UI_SCALE;

    this.visitFont.scale.copy(this.infosFont.scale);
    this.visitFont.position.x = this.infosFont.position.x + VISIT_OFFSET_X * UI_SCALE;
    this.visitFont.position.y = this.infosFont.position.y;
    this.visitFont.position.z = this.infosFont.position.z;
  }

  updateOpacity(alpha) {
    this.titleFont.mesh.material.opacity = alpha;
    this.infosFont.mesh.material.opacity = alpha;
    if (this.visitFont.parent) {
      this.visitFont.mesh.material.opacity = alpha;
    }
    this.raycastMeshes.forEach((m) => {
      m.material.opacity = alpha * PILL_IDLE_OPACITY;
    });
    this.isOpacityVisible = alpha !== 0;
  }

  performRaycast() {
    let externalUrl = null;
    if (this.isTransitioning || !this.isOpacityVisible) return;

    this.raycaster.setFromCamera(this.mouse, cameraManager.current);
    const hits = this.raycaster.intersectObjects(this.raycastMeshes, true);

    if (hits.length > 0) {
      externalUrl = this.handleIntersection(hits[0]);
      document.body.classList.add('glhover');
      this.lastRaycastedMesh = hits[0].object;
      if (!this.mouseDownRaycast) {
        this.lastRaycastedMesh.material.opacity = 1;
      }
    } else {
      if (this.lastRaycastedMesh) {
        this.lastRaycastedMesh.material.opacity = PILL_IDLE_OPACITY;
        this.lastRaycastedMesh = null;
        this.lastHoverElement = null;
      }
      document.body.classList.remove('glhover');
    }

    this.mouseDownRaycast = false;
    if (!IS_DESKTOP) {
      this.mouse.set(-1000, -1000);
    }
    return externalUrl;
  }

  handleIntersection(hit) {
    let externalUrl = null;
    const tag = hit.object._data;

    if (this.mouseDownRaycast) {
      if (tag === 'visit' && this.currentData.url) {
        if (IS_MOBILE) {
          externalUrl = this.currentData.url;
        } else {
          window.open(this.currentData.url, '_blank');
        }
      } else {
        eventBus.emit(Events.CUSTOM, {
          type: 'videoInfos',
          content: this.currentData,
        });
      }
    } else if (this.lastHoverElement == null || this.lastHoverElement !== hit.object) {
      this.lastHoverElement = hit.object;
      eventBus.emit(Events.HOVER);

      if (tag === 'visit' && this.currentData.url) {
        if (this.textGlitchVisit == null) {
          this.textGlitchVisit = new TextGlitch3D('VISIT', {
            speed: 0.1,
            callback: (txt) => this.visitFont.update({ text: txt.toUpperCase() }),
          });
        }
        this.textGlitchVisit.start(0.5);
      }

      if (tag === 'infos') {
        if (this.textGlitchInfos == null) {
          this.textGlitchInfos = new TextGlitch3D('INFOS', {
            speed: 0.1,
            callback: (txt) => this.infosFont.update({ text: txt.toUpperCase() }),
          });
        }
        this.textGlitchInfos.start(0.5);
      }
    }

    return externalUrl;
  }

  addEvents() {
    this.mouseDownEvent = this.onMouseDown.bind(this);
    this.mouseMoveEvent = this.onMouseMove.bind(this);

    if (!IS_DESKTOP) {
      document.addEventListener('click', this.mouseDownEvent);
    } else {
      eventBus.on(Events.MOUSE_DOWN, this.mouseDownEvent);
    }
    eventBus.on(Events.MOUSE_MOVE, this.mouseMoveEvent);

    if (this.titleFont) this.add(this.titleFont);
    if (this.infosFont) this.add(this.infosFont);
    if (this.visitFont && this.visitFont.hadParent) this.add(this.visitFont);
  }

  removeEvents() {
    if (this.mouseDownEvent) {
      if (!IS_DESKTOP) {
        document.removeEventListener('click', this.mouseDownEvent);
      } else {
        eventBus.off(Events.MOUSE_DOWN, this.mouseDownEvent);
      }
      this.mouseDownEvent = null;
    }
    if (this.mouseMoveEvent) {
      eventBus.off(Events.MOUSE_MOVE, this.mouseMoveEvent);
      this.mouseMoveEvent = null;
    }

    if (this.titleFont) this.remove(this.titleFont);
    if (this.infosFont) this.remove(this.infosFont);
    if (this.visitFont && this.visitFont.parent) {
      this.visitFont.hadParent = true;
      this.visitFont.parent.remove(this.visitFont);
    } else if (this.visitFont) {
      this.visitFont.hadParent = false;
    }
  }

  onMouseMove(e) {
    this.mouse.x = e.normalized.x;
    this.mouse.y = -e.normalized.y;
  }

  onMouseDown(e) {
    this.mouseDownRaycast = true;
    if (!IS_DESKTOP) {
      this.mouse.x = (e.clientX / (viewport.w || window.innerWidth)) * 2 - 1;
      this.mouse.y = -(e.clientY / (viewport.h || window.innerHeight)) * 2 + 1;
      const url = this.performRaycast();
      if (url) window.open(url, '_blank');
    } else {
      this.mouse.x = e.normalized.x;
      this.mouse.y = -e.normalized.y;
    }
  }

  resize(width) {
    if (this.titleFont) {
      this.titleFont.position.x = width * 0.5;
    }
  }

  reset() {
    document.body.classList.remove('glhover');
  }
}
