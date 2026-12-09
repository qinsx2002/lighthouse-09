import { Raycaster } from 'three/webgpu';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { eventBus, Events } from '../config/events.js';
import { canvas, getDebugGui } from '../config/env.js';
import { cameraManager } from '../engine/CameraManager.js';
import { collisionManager } from '../engine/CollisionManager.js';
import { mainScene } from '../engine/MainScene.js';

export default class SceneEditor {
  constructor() {
    this.clicked = false;
    this.isDowned = false;
    this.metaDataDisplayMesh = null;
    this.mouse = { x: 0, y: 0 };
    this.undoStack = [];
    this.redoStack = [];
    this.maxStackSize = 50;
    this.isApplyingUndoRedo = false;
    this.raycaster = new Raycaster();
    this.lastRaycastedMesh = null;
    this.initialTransformState = null;

    this.addEvents();
  }

  mousemove(ev) {
    this.mouse.x = (ev.rawEvent.clientX / window.innerWidth) * 2 - 1;
    this.mouse.y = -(ev.rawEvent.clientY / window.innerHeight) * 2 + 1;
  }

  mouseDown() {
    if (this.lastRaycastedMesh && this.clicked === false) {
      this.lastRaycastedMesh.material.color.setHex(0x00ff00);
      this.clicked = true;
      this.enableTransformControls();
    }
    this.isDowned = true;
  }

  mouseUp() {
    if (this.clicked && this.lastRaycastedMesh) {
      this.lastRaycastedMesh.material.color.setHex(0xff0000);
      this.clicked = false;
      cameraManager.current.controls.enabled = true;
    }
  }

  update() {
    if (
      (this.control && this.control.isHovered?.()) ||
      this.clicked ||
      (this.control != null && this.control.isHovering === true)
    ) {
      return;
    }

    if (this.lastRaycastedMesh) {
      this.lastRaycastedMesh.visible = false;
    }

    this.raycaster.setFromCamera(this.mouse, cameraManager.current);
    const hits = this.raycaster.intersectObjects(collisionManager.raycastScene.children, false);
    if (hits.length > 0) {
      this.lastRaycastedMesh = hits[0].object;
      this.lastRaycastedMesh.visible = true;
    } else {
      this.lastRaycastedMesh = null;
    }
  }

  saveTransformState(object, action = 'transform') {
    if (this.isApplyingUndoRedo || !object) return undefined;
    return {
      id: object.uuid,
      object,
      action,
      timestamp: Date.now(),
      transform: {
        position: { x: object.position.x, y: object.position.y, z: object.position.z },
        rotation: { x: object.rotation.x, y: object.rotation.y, z: object.rotation.z },
        scale: { x: object.scale.x, y: object.scale.y, z: object.scale.z },
      },
    };
  }

  recordTransformChange(before, after) {
    if (this.isApplyingUndoRedo) return;
    this.undoStack.push({ type: 'transform', before, after, timestamp: Date.now() });
    if (this.undoStack.length > this.maxStackSize) this.undoStack.shift();
    this.redoStack = [];
  }

  recordDuplicateAction(originalObject, duplicatedObject) {
    if (this.isApplyingUndoRedo) return;
    this.undoStack.push({
      type: 'duplicate',
      originalObject,
      duplicatedObject,
      originalData: structuredClone(originalObject.object.data),
      timestamp: Date.now(),
    });
    if (this.undoStack.length > this.maxStackSize) this.undoStack.shift();
    this.redoStack = [];
  }

  recordRemoveAction(removedObject) {
    if (this.isApplyingUndoRedo) return;
    this.undoStack.push({
      type: 'remove',
      removedObject,
      wrapper: removedObject.object.raycastMesh.wrapper,
      data: structuredClone(removedObject.object.data),
      timestamp: Date.now(),
    });
    if (this.undoStack.length > this.maxStackSize) this.undoStack.shift();
    this.redoStack = [];
  }

  undo() {
    if (this.undoStack.length === 0) return;
    this.isApplyingUndoRedo = true;
    const entry = this.undoStack.pop();

    if (entry.type === 'transform' && entry.before?.object) {
      const obj = entry.before.object;
      const t = entry.before.transform;
      obj.position.set(t.position.x, t.position.y, t.position.z);
      obj.rotation.set(t.rotation.x, t.rotation.y, t.rotation.z);
      obj.scale.set(t.scale.x, t.scale.y, t.scale.z);
      if (obj.object) {
        obj.object.position = obj.position;
        obj.object.rotation = obj.rotation;
        obj.object.scale = obj.scale;
      }
      this.redoStack.push(entry);
    } else if (entry.type === 'duplicate') {
      try {
        const wrapper =
          entry.duplicatedObject?.object?.raycastMesh?.wrapper ||
          entry.duplicatedObject?.lastRaycastedMesh?.object?.raycastMesh?.wrapper ||
          entry.duplicatedObject?.raycastMesh?.wrapper;
        if (wrapper && entry.originalObject?.object?.item) {
          entry.originalObject.object.item.remove(wrapper);
          if (
            this.control &&
            (this.control.object === entry.duplicatedObject ||
              this.control.object === entry.duplicatedObject.lastRaycastedMesh)
          ) {
            this.disableTransformControls();
          }
        }
      } catch (err) {
        console.warn('[SceneEditor] Failed to undo duplicate action:', err);
      }
      this.redoStack.push(entry);
    } else if (entry.type === 'remove') {
      entry.restoredObject = entry.removedObject.object.item.duplicate(structuredClone(entry.data));
      this.redoStack.push(entry);
    }

    this.isApplyingUndoRedo = false;
  }

  redo() {
    if (this.redoStack.length === 0) return;
    this.isApplyingUndoRedo = true;
    const entry = this.redoStack.pop();

    if (entry.type === 'transform' && entry.after?.object) {
      const obj = entry.after.object;
      const t = entry.after.transform;
      obj.position.set(t.position.x, t.position.y, t.position.z);
      obj.rotation.set(t.rotation.x, t.rotation.y, t.rotation.z);
      obj.scale.set(t.scale.x, t.scale.y, t.scale.z);
      if (obj.object) {
        obj.object.position = obj.position;
        obj.object.rotation = obj.rotation;
        obj.object.scale = obj.scale;
      }
      this.undoStack.push(entry);
    } else if (entry.type === 'duplicate') {
      entry.duplicatedObject = entry.originalObject.object.item.duplicate(
        structuredClone(entry.originalData)
      );
      this.undoStack.push(entry);
    } else if (entry.type === 'remove' && entry.restoredObject) {
      try {
        const wrapper =
          entry.restoredObject?.lastRaycastedMesh?.object?.raycastMesh?.wrapper ||
          entry.restoredObject?.raycastMesh?.wrapper ||
          entry.wrapper;
        if (wrapper) {
          const item = entry.removedObject?.object?.item || entry.restoredObject.item;
          if (item) item.remove(wrapper);
          if (
            this.control &&
            (this.control.object === entry.restoredObject.lastRaycastedMesh ||
              this.control.object === entry.restoredObject)
          ) {
            this.disableTransformControls();
          }
        }
      } catch (err) {
        console.warn('[SceneEditor] Failed to redo remove action:', err);
      }
      this.undoStack.push(entry);
    }

    this.isApplyingUndoRedo = false;
  }

  enableTransformControls() {
    if (this.control == null) {
      this.control = new TransformControls(cameraManager.current, canvas);
      this.control.setSpace('world');
      this.control.uniformScale = true;
      this.control.preventNegativeScale = true;
      this.control.setRotationSnap(Math.PI / 2);

      this.control.addEventListener('hover', () => {
        this.control.isHovering = true;
      });
      this.control.addEventListener('hover-off', () => {
        this.control.isHovering = false;
      });
      this.control.addEventListener('mouseDown', () => {
        if (this.control.object) {
          this.initialTransformState = this.saveTransformState(
            this.control.object,
            'transform_start'
          );
        }
        if (this.control.mode === 'rotate') {
          this.control.axis = 'Y';
        }
      });
      this.control.addEventListener('change', () => {
        if (this.control.dragging && this.control.object) {
          this.control.object.position.y = Math.max(0, this.control.object.position.y);
          this.control.object.object.position = this.control.object.position;
          if (this.control.object.object.vrmScale != null) {
            this.control.object.object.quaternion = this.control.object.quaternion;
          } else {
            this.control.object.object.rotation = this.control.object.rotation;
          }
          this.control.object.object.scale = this.control.object.scale;
        }
      });
      this.control.addEventListener('mouseUp', () => {
        if (this.control.object && this.initialTransformState) {
          const after = this.saveTransformState(this.control.object, 'transform_end');
          this.recordTransformChange(this.initialTransformState, after);
          this.initialTransformState = null;
        }
      });
      this.control.addEventListener('dragging-changed', (ev) => {
        cameraManager.current.controls.enabled = !ev.value;
      });

      this.gizmo = this.control.getHelper();
      mainScene.add(this.gizmo);
    }

    this.control.attach(this.lastRaycastedMesh);
    const snap = this.lastRaycastedMesh?._scriptData?.rotationSnap;
    this.control.setRotationSnap(snap != null ? snap : Math.PI / 2);
    this.displayMetadata(this.lastRaycastedMesh);
  }

  disableTransformControls() {
    if (this.control) this.control.detach();
  }

  isMac() {
    return navigator.platform.toUpperCase().includes('MAC');
  }

  isDuplicateKeyCombo(e) {
    return (this.isMac() ? e.metaKey : e.ctrlKey) && e.key.toLowerCase() === 'd' && !e.shiftKey;
  }

  isUndoKeyCombo(e) {
    return (this.isMac() ? e.metaKey : e.ctrlKey) && e.key.toLowerCase() === 'z' && !e.shiftKey;
  }

  isRedoKeyCombo(e) {
    return (this.isMac() ? e.metaKey : e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'z';
  }

  addEvents() {
    this.mouseMoveEvent = this.mousemove.bind(this);
    this.updateEvent = this.update.bind(this);
    this.mouseDownEvent = this.mouseDown.bind(this);
    this.mouseUpEvent = this.mouseUp.bind(this);

    eventBus.on(Events.MOUSE_MOVE, this.mouseMoveEvent);
    eventBus.on(Events.PRE_UPDATE, this.updateEvent);
    eventBus.on(Events.MOUSE_DOWN, this.mouseDownEvent);
    eventBus.on(Events.MOUSE_UP, this.mouseUpEvent);

    this.keyDownEvent = (e) => {
      if (this.isUndoKeyCombo(e)) {
        e.preventDefault();
        this.undo();
        return;
      }
      if (this.isDuplicateKeyCombo(e)) {
        e.preventDefault();
        if (this.control?.object) {
          const dup = this.control.object.object.item.duplicate(
            structuredClone(this.control.object.object.data)
          );
          this.recordDuplicateAction(this.control.object, dup);
          this.lastRaycastedMesh = dup.lastRaycastedMesh;
          this.isDowned = false;
          this.mouseDown();
        }
        return;
      }
      if (e.key === 'Backspace' || e.key === 'Delete') {
        e.preventDefault();
        if (this.control?.object) {
          this.recordRemoveAction(this.control.object);
          const wrapper = this.control.object.object.raycastMesh.wrapper;
          this.control.object.object.item.remove(wrapper);
          this.disableTransformControls();
        }
        return;
      }
      if (this.isRedoKeyCombo(e)) {
        e.preventDefault();
        this.redo();
        return;
      }
      if (e.key === 'Escape') {
        this.disableTransformControls();
      }
      if ((e.key === 'r' || e.key === 'R') && this.control) {
        this.control.setMode(this.control.mode === 'rotate' ? 'translate' : 'rotate');
      }
      if ((e.key === 't' || e.key === 'T') && this.control) {
        this.control.setMode('translate');
      }
      if ((e.key === 'y' || e.key === 'Y') && this.control) {
        this.control.setMode(this.control.mode === 'scale' ? 'translate' : 'scale');
      }
    };
    eventBus.on(Events.KEY_DOWN, this.keyDownEvent);
  }

  async displayMetadata(mesh) {
    this.metaDataDisplayMesh = mesh;
    if (mesh._scriptData == null) {
      mesh._scriptData = { id: '', class: '' };
    }
    if (this.guiFolder == null) {
      const gui = await getDebugGui();
      if (!gui) return;
      this.metadataOptions = { id: '', class: '' };
      this.guiFolder = gui.addFolder('Editor');
      this.guiFolder.open();
      this.guiFolder
        .add(this.metadataOptions, 'id')
        .name('script id')
        .listen()
        .onChange(() => {
          this.metaDataDisplayMesh._scriptData.id = this.metadataOptions.id;
        });
      this.guiFolder
        .add(this.metadataOptions, 'class')
        .name('script class')
        .listen()
        .onChange(() => {
          this.metaDataDisplayMesh._scriptData.class = this.metadataOptions.class;
        });
    }
    if (this.metadataOptions) {
      this.metadataOptions.id = mesh._scriptData.id;
      this.metadataOptions.class = mesh._scriptData.class;
    }
  }
}
