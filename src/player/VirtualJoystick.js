import gsap from 'gsap';
import { eventBus, Events } from '../config/events.js';
import { orientation, setUserActive } from '../config/env.js';

export const JOYSTICK_DIRECTIONS = Object.freeze({
  LEFT: 'left',
  TOP: 'top',
  BOTTOM: 'bottom',
  RIGHT: 'right',
  TOP_LEFT: 'top_left',
  TOP_RIGHT: 'top_right',
  BOTTOM_LEFT: 'bottom_left',
  BOTTOM_RIGHT: 'bottom_right',
});

export class VirtualJoystick {
  constructor(options = {}) {
    this.settings = {
      outerRadius: options.outerRadius || 60,
      innerRadius: options.innerRadius || 35,
      outerColor: options.outerColor || 'rgba(51, 51, 51, 0.5)',
      innerColor: options.innerColor || 'rgba(102, 102, 102, 0.8)',
      position: options.position || { x: 100, y: 100 },
      landscapePosition: options.landscapePosition || { x: 30, y: 40 },
      positionFrom: options.positionFrom || 'bottom-left',
      container: options.container || document.body,
      onChange: options.onChange || null,
      onStart: options.onStart || null,
      onEnd: options.onEnd || null,
      zIndex: options.zIndex || 1000,
      jumpButton: options.jumpButton || false,
      jumpButtonRadius: options.jumpButtonRadius || 40,
      jumpButtonPosition: options.jumpButtonPosition || { x: 80, y: 120 },
      jumpButtonPositionFrom: options.jumpButtonPositionFrom || 'bottom-right',
      landscapeJumpButtonPosition: options.landscapeJumpButtonPosition || { x: 30, y: 40 },
      jumpButtonColor: options.jumpButtonColor || 'rgba(255, 255, 255, 0.8)',
      jumpButtonBorderColor: options.jumpButtonBorderColor || 'rgba(0, 0, 0, 0.3)',
      jumpButtonText: options.jumpButtonText || '⬆',
      jumpButtonImage: options.jumpButtonImage || null,
      jumpButtonImageOpacity: options.jumpButtonImageOpacity || 0.5,
      jumpButtonImageSize: options.jumpButtonImageSize || '30%',
      onJumpStart: options.onJumpStart || null,
      onJumpEnd: options.onJumpEnd || null,
      ...options,
    };

    this.isDragging = false;
    this.innerAlphaStandby = 0.5;
    this.startPosition = { x: 0, y: 0 };
    this.activeTouchId = null;
    this.enabled = false;

    this.createJoystick();
    if (this.settings.jumpButton) {
      this.createJumpButton();
    }
  }

  getPositionStyle(pos, anchor) {
    switch (anchor) {
      case 'bottom-left':
        return `bottom: ${pos.y}px; left: ${pos.x}px;`;
      case 'bottom-right':
        return `bottom: ${pos.y}px; right: ${pos.x}px;`;
      case 'top-left':
        return `top: ${pos.y}px; left: ${pos.x}px;`;
      case 'top-right':
        return `top: ${pos.y}px; right: ${pos.x}px;`;
      default:
        return `bottom: ${pos.y}px; left: ${pos.x}px;`;
    }
  }

  activate() {
    this.enabled = true;
    this.addEventListeners();
    this.show();
    if (this.jumpButton) {
      this.jumpButton.style.display = 'flex';
    }
    this.resize();
  }

  resize() {
    if (orientation.value === 'landscape') {
      this.updatePosition(
        this.settings.landscapePosition.x,
        this.settings.landscapePosition.y,
        this.settings.positionFrom
      );
      if (this.jumpButton && this.settings.landscapeJumpButtonPosition) {
        this.updateJumpButtonPosition(
          this.settings.landscapeJumpButtonPosition.x,
          this.settings.landscapeJumpButtonPosition.y,
          this.settings.jumpButtonPositionFrom
        );
      }
    } else {
      this.updatePosition(
        this.settings.position.x,
        this.settings.position.y,
        this.settings.positionFrom
      );
      if (this.jumpButton) {
        this.updateJumpButtonPosition(
          this.settings.jumpButtonPosition.x,
          this.settings.jumpButtonPosition.y,
          this.settings.jumpButtonPositionFrom
        );
      }
    }
  }

  desactivate() {
    this.enabled = false;
    this.removeEventListeners();
    this.hide();
    if (this.jumpButton) {
      this.jumpButton.style.display = 'none';
    }
    if (this.isDragging) {
      this.onPointerUp({ preventDefault: () => {}, changedTouches: [] });
    }
  }

  deactivate() {
    this.desactivate();
  }

  createJoystick() {
    this.outerCircle = document.createElement('div');
    const posCss = this.getPositionStyle(this.settings.position, this.settings.positionFrom);
    this.outerCircle.style.cssText = `
      position: fixed;
      ${posCss}
      width: ${this.settings.outerRadius * 2}px;
      height: ${this.settings.outerRadius * 2}px;
      border-radius: 50%;
      background-color: ${this.settings.outerColor};
      z-index: ${this.settings.zIndex};
      pointer-events: auto;
      user-select: none;
      touch-action: none;
    `;

    this.innerCircle = document.createElement('div');
    this.innerCircle.style.cssText = `
      position: absolute;
      top: 50%;
      left: 50%;
      width: ${this.settings.innerRadius * 2}px;
      height: ${this.settings.innerRadius * 2}px;
      border-radius: 50%;
      background-color: ${this.settings.innerColor};
      transform: translate(-50%, -50%);
      transition: opacity 0.1s ease;
      opacity: ${this.innerAlphaStandby};
      pointer-events: none;
    `;

    this.outerCircle.appendChild(this.innerCircle);
    this.settings.container.appendChild(this.outerCircle);
    this.outerCircle.style.display = 'none';
    this.centerOffset = { x: 0, y: 0 };
  }

  createJumpButton() {
    this.jumpButton = document.createElement('div');
    const posCss = this.getPositionStyle(
      this.settings.jumpButtonPosition,
      this.settings.jumpButtonPositionFrom
    );
    this.jumpButton.style.cssText = `
      position: fixed;
      ${posCss}
      width: ${this.settings.jumpButtonRadius * 2}px;
      height: ${this.settings.jumpButtonRadius * 2}px;
      border-radius: 50%;
      background-color: ${this.settings.jumpButtonColor};
      z-index: ${this.settings.zIndex + 1};
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: ${this.settings.jumpButtonRadius * 0.6}px;
      font-weight: bold;
      color: rgba(255, 255, 255, 0.5);
      user-select: none;
      touch-action: none;
      cursor: pointer;
      transition: all 0.1s ease;
    `;

    if (this.settings.jumpButtonImage) {
      const img = document.createElement('img');
      img.src = this.settings.jumpButtonImage;
      img.style.cssText = `
        width: ${this.settings.jumpButtonImageSize};
        height: ${this.settings.jumpButtonImageSize};
        opacity: ${this.settings.jumpButtonImageOpacity};
        object-fit: contain;
        pointer-events: none;
        user-select: none;
      `;
      img.onerror = () => {
        img.remove();
        this.jumpButton.textContent = this.settings.jumpButtonText;
      };
      this.jumpButton.appendChild(img);
    } else {
      this.jumpButton.textContent = this.settings.jumpButtonText;
    }

    this.onJumpButtonDown = this.onJumpButtonDown.bind(this);
    this.onJumpButtonUp = this.onJumpButtonUp.bind(this);
    this.jumpButton.addEventListener('touchstart', this.onJumpButtonDown);
    this.jumpButton.addEventListener('touchend', this.onJumpButtonUp);
    this.jumpButton.addEventListener('mousedown', this.onJumpButtonDown);
    this.jumpButton.addEventListener('mouseup', this.onJumpButtonUp);
    this.settings.container.appendChild(this.jumpButton);
    this.jumpButton.style.display = 'none';
  }

  addEventListeners() {
    this.onPointerDown = this.onPointerDown.bind(this);
    this.onPointerMove = this.onPointerMove.bind(this);
    this.onPointerUp = this.onPointerUp.bind(this);
    this.outerCircle.addEventListener('mousedown', this.onPointerDown);
    document.addEventListener('mousemove', this.onPointerMove);
    document.addEventListener('mouseup', this.onPointerUp);
    this.outerCircle.addEventListener('touchstart', this.onPointerDown);
    document.addEventListener('touchmove', this.onPointerMove);
    document.addEventListener('touchend', this.onPointerUp);
    document.addEventListener('touchcancel', this.onPointerUp);
  }

  getPointerPosition(e) {
    if (e.touches && this.activeTouchId !== null) {
      for (let i = 0; i < e.touches.length; i++) {
        if (e.touches[i].identifier === this.activeTouchId) {
          return { x: e.touches[i].clientX, y: e.touches[i].clientY };
        }
      }
      return null;
    }
    if (e.touches && e.touches[0]) {
      return { x: e.touches[0].clientX, y: e.touches[0].clientY };
    }
    return { x: e.clientX, y: e.clientY };
  }

  getJoystickCenter() {
    const rect = this.outerCircle.getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  }

  onPointerDown(e) {
    if (!this.enabled) return;
    e.preventDefault();
    const pos = this.getPointerPosition(e);
    if (!pos) return;
    const center = this.getJoystickCenter();
    this.startPosition = { x: pos.x - center.x, y: pos.y - center.y };
    this.isDragging = true;
    this.activeTouchId = e.touches && e.touches[0] ? e.touches[0].identifier : null;
    this.innerCircle.style.opacity = '1';
    if (this.settings.onStart) this.settings.onStart();
  }

  onPointerMove(e) {
    if (!this.enabled || !this.isDragging) return;
    setUserActive(true);
    e.preventDefault();
    const pos = this.getPointerPosition(e);
    if (!pos) return;
    const center = this.getJoystickCenter();
    let dx = pos.x - center.x;
    let dy = pos.y - center.y;
    const dist = Math.sqrt(dx * dx + dy * dy);
    if (dist > this.settings.outerRadius) {
      dx = (dx / dist) * this.settings.outerRadius;
      dy = (dy / dist) * this.settings.outerRadius;
    }
    this.centerOffset.x = dx;
    this.centerOffset.y = dy;
    this.innerCircle.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;

    const power = Math.min(1, Math.sqrt(dx * dx + dy * dy) / this.settings.outerRadius);
    const angle = this.getAngle({ x: dx, y: dy });
    const direction = this.getDirection({ x: dx, y: dy });
    if (this.settings.onChange) {
      this.settings.onChange({ angle, direction, power });
    }
    eventBus.emit(Events.JOYSTICK_MOVE);
  }

  onPointerUp(e) {
    if (!this.enabled || !this.isDragging) return;
    if (e.changedTouches && this.activeTouchId !== null) {
      let matched = false;
      for (let i = 0; i < e.changedTouches.length; i++) {
        if (e.changedTouches[i].identifier === this.activeTouchId) {
          matched = true;
          break;
        }
      }
      if (!matched) return;
    }
    e.preventDefault();
    this.isDragging = false;
    this.activeTouchId = null;
    this.centerOffset = { x: 0, y: 0 };
    this.innerCircle.style.transform = 'translate(-50%, -50%)';
    this.innerCircle.style.opacity = String(this.innerAlphaStandby);
    if (this.settings.onEnd) this.settings.onEnd();
  }

  onJumpButtonDown(e) {
    setUserActive(true);
    e.preventDefault();
    this.jumpButton.style.backgroundColor = this.settings.jumpButtonColor.replace('0.8', '1');
    this.jumpButton.style.transform = 'scale(0.9)';
    if (this.settings.onJumpStart) this.settings.onJumpStart();
    eventBus.emit(Events.BUTTON_PRESSED);
  }

  onJumpButtonUp(e) {
    e.preventDefault();
    this.jumpButton.style.backgroundColor = this.settings.jumpButtonColor;
    this.jumpButton.style.transform = 'scale(1)';
    if (this.settings.onJumpEnd) this.settings.onJumpEnd();
  }

  getAngle(vec) {
    let deg = (Math.atan2(-vec.y, vec.x) * 180) / Math.PI;
    if (deg < 0) deg += 360;
    return deg;
  }

  getDirection(vec) {
    if (vec.x === 0 && vec.y === 0) return JOYSTICK_DIRECTIONS.RIGHT;
    const rad = Math.atan2(-vec.y, vec.x);
    if ((rad >= -Math.PI / 8 && rad < 0) || (rad >= 0 && rad < Math.PI / 8)) {
      return JOYSTICK_DIRECTIONS.RIGHT;
    }
    if (rad >= Math.PI / 8 && rad < (3 * Math.PI) / 8) return JOYSTICK_DIRECTIONS.TOP_RIGHT;
    if (rad >= (3 * Math.PI) / 8 && rad < (5 * Math.PI) / 8) return JOYSTICK_DIRECTIONS.TOP;
    if (rad >= (5 * Math.PI) / 8 && rad < (7 * Math.PI) / 8) return JOYSTICK_DIRECTIONS.TOP_LEFT;
    if ((rad >= (7 * Math.PI) / 8 && rad < Math.PI) || (rad >= -Math.PI && rad < (-7 * Math.PI) / 8)) {
      return JOYSTICK_DIRECTIONS.LEFT;
    }
    if (rad >= (-7 * Math.PI) / 8 && rad < (-5 * Math.PI) / 8) return JOYSTICK_DIRECTIONS.BOTTOM_LEFT;
    if (rad >= (-5 * Math.PI) / 8 && rad < (-3 * Math.PI) / 8) return JOYSTICK_DIRECTIONS.BOTTOM;
    return JOYSTICK_DIRECTIONS.BOTTOM_RIGHT;
  }

  updatePosition(x, y, anchor = null) {
    this.settings.position.x = x;
    this.settings.position.y = y;
    if (anchor) this.settings.positionFrom = anchor;
    const css = this.getPositionStyle(this.settings.position, this.settings.positionFrom);
    this.outerCircle.style.top = '';
    this.outerCircle.style.bottom = '';
    this.outerCircle.style.left = '';
    this.outerCircle.style.right = '';
    css
      .split(';')
      .filter((s) => s.trim())
      .forEach((rule) => {
        const [prop, val] = rule.split(':').map((s) => s.trim());
        if (prop && val) this.outerCircle.style[prop] = val;
      });
  }

  updateJumpButtonPosition(x, y, anchor = null) {
    if (!this.jumpButton) return;
    this.settings.jumpButtonPosition.x = x;
    this.settings.jumpButtonPosition.y = y;
    if (anchor) this.settings.jumpButtonPositionFrom = anchor;
    const css = this.getPositionStyle(
      this.settings.jumpButtonPosition,
      this.settings.jumpButtonPositionFrom
    );
    this.jumpButton.style.top = '';
    this.jumpButton.style.bottom = '';
    this.jumpButton.style.left = '';
    this.jumpButton.style.right = '';
    css
      .split(';')
      .filter((s) => s.trim())
      .forEach((rule) => {
        const [prop, val] = rule.split(':').map((s) => s.trim());
        if (prop && val) this.jumpButton.style[prop] = val;
      });
  }

  removeEventListeners() {
    this.outerCircle.removeEventListener('mousedown', this.onPointerDown);
    document.removeEventListener('mousemove', this.onPointerMove);
    document.removeEventListener('mouseup', this.onPointerUp);
    this.outerCircle.removeEventListener('touchstart', this.onPointerDown);
    document.removeEventListener('touchmove', this.onPointerMove);
    document.removeEventListener('touchend', this.onPointerUp);
    document.removeEventListener('touchcancel', this.onPointerUp);
  }

  show() {
    gsap.killTweensOf(this.outerCircle);
    gsap.killTweensOf(this.jumpButton);
    this.outerCircle.style.display = 'block';
    if (this.jumpButton) this.jumpButton.style.display = 'block';
    this.outerCircle.style.opacity = '0';
    if (this.jumpButton) this.jumpButton.style.opacity = '0';
    gsap.to([this.outerCircle, this.jumpButton].filter(Boolean), {
      duration: 0.3,
      opacity: 1,
      delay: 1,
      ease: 'power2.out',
    });
  }

  hide() {
    this.outerCircle.style.display = 'none';
    if (this.isDragging) {
      this.onPointerUp({ preventDefault: () => {}, changedTouches: [] });
    }
  }

  setOpacity(value) {
    this.outerCircle.style.opacity = value;
    if (this.jumpButton) this.jumpButton.style.opacity = value;
  }

  dispose() {
    this.desactivate();
    if (this.outerCircle.parentNode) this.outerCircle.parentNode.removeChild(this.outerCircle);
    if (this.jumpButton && this.jumpButton.parentNode) {
      this.jumpButton.parentNode.removeChild(this.jumpButton);
    }
  }
}
