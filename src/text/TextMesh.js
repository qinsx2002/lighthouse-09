import { Mesh, Object3D, PlaneGeometry, Sphere, Vector3 } from 'three/webgpu';
import gsap from 'gsap';
import { GLOBAL_TEXT_SCALE } from '../config/constants.js';
import { renderer } from '../engine/Renderer.js';
import { CustomInstancedGeometry } from '../graphics/InstancedGeometry.js';
import { InstancedMeshWrapper } from '../graphics/InstancedMeshWrapper.js';
import { InstancedGlyphLayout } from './BMFontGeometry.js';

const ANCHOR_LEFT = 'LEFT';
const ANCHOR_RIGHT = 'RIGHT';
const ANCHOR_TOP = 'TOP';
const ANCHOR_BOTTOM = 'BOTTOM';

const DEFAULT_RENDER_MODES = {
  CENTER: true,
  BILLBOARD: false,
  FIXED_SIZE: false,
  FONT_SIZE: 10,
  BOTTOM: false,
  LEFT: false,
  TOP: false,
  STICK_UNDER: false,
};

const EMPTY_PLACEHOLDER = {
  text: 'Add text...',
  alpha: 0.5,
};

function replaceCharAt(str, idx, ch) {
  return str.slice(0, idx) + ch + str.slice(idx + 1);
}

export class TextMesh extends Object3D {
  constructor(geometry, material, text, options) {
    super();
    this.options = options;
    this.originalScale = options.scale;
    this.geometry = geometry;
    this.mesh = new Mesh(geometry, material);
    this._alpha = this.mesh._alpha = 1;
    this.mesh.rendermodes = { ...DEFAULT_RENDER_MODES };
    this.add(this.mesh);
    this.text = text;
    this.update();
  }

  dispose = () =>
    new Promise((resolve) => {
      try {
        this.mesh.destroy?.();
        this.mesh.geometry.dispose();
        this.mesh.geometry = null;
        this.mesh = null;
      } catch (err) {
        console.warn('[TextMesh] Failed to dispose text mesh cleanly:', err);
      }
      resolve();
    });

  arrayIsEqual(a, b) {
    if (a.length !== b.length) return false;
    for (let i = a.length - 1; i >= 0; i--) {
      if (a[i] !== b[i]) return false;
    }
    return true;
  }

  setAnchor(mode, enabled = true) {
    this.mesh.rendermodes[mode] = enabled;
    this.update();
  }

  setWidth(width) {
    this.geometry._opt.width = width;
  }

  setFontSize(size) {
    this.mesh.rendermodes.FONT_SIZE = size;
  }

  updateStyle(style = {}) {
    if (style.color && !this.arrayIsEqual(this.color, style.color)) {
      this.color = style.color;
    }
    if (style.scale && this.geometry._opt.scale !== style.scale) {
      this.geometry._opt.scale = style.scale;
      this.options.scale = style.scale;
    }
    if (style.width && this.geometry.layout.width !== style.width) {
      this.options.width = style.width;
      this.geometry._opt.width = style.width;
    }
    if (style.align && this.geometry._opt.align !== style.align) {
      this.options.align = style.align;
      this.geometry._opt.align = style.align;
    }
    if (style.lineHeight && this.geometry._opt.lineHeight !== style.lineHeight) {
      this.options.lineHeight = style.lineHeight;
      this.geometry._opt.lineHeight = style.lineHeight;
    }
    this.update(this.text);
  }

  update(opts = {}) {
    if (this.mesh == null) return;
    const isString = typeof opts === 'string';
    const nextText = isString ? opts : opts.text != null ? opts.text : this.text;
    const hasText = nextText !== '';
    const transformed = this.getTransformedText(nextText, isString ? undefined : opts.textTransform);

    this.mesh.geometry.update(hasText ? transformed : EMPTY_PLACEHOLDER.text);
    this.mesh._alpha = hasText ? this.alpha : EMPTY_PLACEHOLDER.alpha;

    if (this.mesh.rendermodes.CENTER) this.mesh.geometry.center();
    if (this.mesh.rendermodes.LEFT) this.stickto(ANCHOR_LEFT);
    if ((!isString && opts.verticalalign === 'top') || this.mesh.rendermodes.TOP) {
      this.stickto(ANCHOR_TOP);
    }
    if (this.mesh.rendermodes.RIGHT) this.stickto(ANCHOR_RIGHT);
    if ((!isString && opts.verticalalign === 'bottom') || this.mesh.rendermodes.BOTTOM) {
      this.stickto(ANCHOR_BOTTOM);
    }

    if (this.mesh.rendermodes.STICK_UNDER !== false) {
      const target = this.mesh.rendermodes.STICK_UNDER;
      target.geometry.computeBoundingBox();
      const h = target.geometry.boundingBox.max.y - target.geometry.boundingBox.min.y;
      this.position.y = target.position.y - h;
    }

    this.text = nextText;
    this.mesh.geometry.attributes.position.needsUpdate = true;
    this.mesh.geometry.attributes.uv.needsUpdate = true;
  }

  stickto(anchor = ANCHOR_TOP) {
    this.mesh.geometry.computeBoundingBox();
    const box = this.mesh.geometry.boundingBox;
    if (anchor === ANCHOR_TOP) this.mesh.geometry.translate(0, box.min.y, 0);
    if (anchor === ANCHOR_BOTTOM) this.mesh.geometry.translate(0, -box.min.y, 0);
    if (anchor === ANCHOR_LEFT) this.mesh.geometry.translate(-box.min.x, 0, 0);
    if (anchor === ANCHOR_RIGHT) this.mesh.geometry.translate(box.min.x, 0, 0);
  }

  show() {
    return Promise.resolve();
  }

  hide() {
    return Promise.resolve();
  }

  get lineHeight() {
    return this.options.lineHeight;
  }

  get truescale() {
    return this.options.scale * GLOBAL_TEXT_SCALE;
  }

  get color() {
    return this.geometry._opt.color;
  }
  set color(val) {
    this.geometry._opt.color = val;
  }

  set alpha(val) {
    this._alpha = val;
  }
  get alpha() {
    return this._alpha;
  }

  glitch(nextText = null) {
    if (nextText != null) this.text = nextText;
    this._upGlitch = true;
    this._originGlitchText = this.text;
    this._glitchCountLimit = this.text.length;
    this._whiteSpaceIndexes = this.getWhiteSpaceIndexes(this.text);
    this._glitchCount = 0;
    this.renderGlitch();
  }

  renderGlitch() {
    if (this._upGlitch) {
      const len = Math.min(this._glitchCount, this._originGlitchText.length);
      const rand = this.randomString(len);
      this.update(this.replaceWhiteSpaceIndexes(this._whiteSpaceIndexes, rand));
      this._glitchCount++;
      if (this._glitchCount > len + 2) {
        this._glitchCount = 0;
        this._upGlitch = false;
      }
      this.glitchTimer = gsap.delayedCall(0.015, this.renderGlitch.bind(this));
    } else if (this._glitchCount < this._originGlitchText.length + 1) {
      const idx = this._glitchCount;
      const rand = this.randomString(this._originGlitchText.length);
      const str = this._originGlitchText.slice(0, idx) + rand.slice(idx);
      this.update(this.replaceWhiteSpaceIndexes(this._whiteSpaceIndexes, str));
      this.glitchTimer = gsap.delayedCall(0.015, this.renderGlitch.bind(this));
      this._glitchCount++;
    } else {
      this.update(this._originGlitchText);
    }
  }

  replaceWhiteSpaceIndexes(indexes, str) {
    let out = str;
    for (let i = 0; i < indexes.length; i++) {
      if (indexes[i] < out.length) {
        out = replaceCharAt(out, indexes[i], ' ');
      }
    }
    return out;
  }

  getWhiteSpaceIndexes(str) {
    const out = [];
    let pos = 0;
    while ((pos = str.indexOf(' ', pos + 1)) > 0) {
      out.push(pos);
    }
    return out;
  }

  randomString(len) {
    let out = '';
    const chunks = Math.ceil(Math.max(len, 1) / 13);
    for (let i = 0; i < chunks; i++) {
      out += Math.random().toString(36).slice(2, 15);
    }
    return out.slice(0, len).toUpperCase();
  }

  getTransformedText(text, transform) {
    if (!text) return text;
    if (transform === 'uppercase') return text.toUpperCase();
    if (transform === 'lowercase') return text.toLowerCase();
    if (transform === 'capitalize') return text.replace(/\b\w/g, (c) => c.toUpperCase());
    if (transform === 'togglecase') {
      return text
        .split('')
        .map((c) => (c.toUpperCase() === c ? c.toLowerCase() : c.toUpperCase()))
        .join('');
    }
    return text;
  }
}

const instancedFontPlugin = {
  attributes: {
    font_uv: { name: 'font_uv', array: [], length: 4, defaultValue: [0, 0, 0, 0] },
    char_offset_scale: { name: 'char_offset_scale', array: [], length: 4, defaultValue: [0, 0, 1, 1] },
  },
};

export class InstancedTextMesh extends InstancedMeshWrapper {
  constructor(fontEntry) {
    const quad = new PlaneGeometry(2, 2);
    quad.deleteAttribute('normal');
    super(
      new CustomInstancedGeometry(quad, {
        scale: true,
        opacity: true,
        color: true,
        rotation: !fontEntry.instanceBillBoard,
        boundingSphere: quad.boundingSphere,
        transparencySorting: true,
        name: 'font_instance_geometry',
        plugins: [instancedFontPlugin],
      }),
      fontEntry.material,
      {
        visibleOnOcclusion: false,
        visibleOnMirror: false,
        type: 'FONT_INSTANCED',
      }
    );
  }
}

export class InstancedTextWrapper {
  constructor(mesh, args) {
    this.sphere = new Sphere();
    this.args = args;
    this.mesh = mesh;
    this.name = 'instance_font_wrapper';
    this.wrappers = [];
    this._opacity = 1;
    this._position = new Vector3();
    this._rotation = new Vector3(0, 0, 0);
    this._visible = true;
    this._scale = new Vector3(1, 1, 1);
    this._size = {
      center: new Vector3(),
      x: { min: 0, max: 0 },
      y: { min: 0, max: 0 },
      width: 0,
      height: 0,
    };
    this.frame = renderer?.info.render.manualFrame ?? 0;
    this.frustumTested = false;
    this.source = null;
    this.color = args.color || [1, 1, 1];
    this.update(args);
  }

  update(input) {
    const opts = typeof input === 'string' ? { ...this.args, text: input } : { ...this.args, ...input };
    if (opts.text == null) return;

    this.data = new InstancedGlyphLayout(opts);
    this.dispose();

    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    const customFrustumTest = this.customFrustumTest.bind(this);

    for (let i = 0; i < this.data.sizes.length; i++) {
      const sz = this.data.sizes[i];
      const uvRect = this.data.uvs[i];
      const glyphInst = this.mesh.add({ customFrustumTest });
      glyphInst.font_uv = uvRect;
      glyphInst.char_offset_scale = [sz.offset.x, sz.offset.y, sz.size.x, sz.size.y];
      glyphInst.color = opts.color;
      glyphInst.position = this.position;
      glyphInst.setRotation(this.rotation);
      this.wrappers.push(glyphInst);

      minX = Math.min(minX, sz.offset.x - sz.size.x);
      maxX = Math.max(maxX, sz.offset.x + sz.size.x);
      minY = Math.min(minY, sz.offset.y - sz.size.y);
      maxY = Math.max(maxY, sz.offset.y + sz.size.y);
    }

    const center = new Vector3((minX + maxX) / 2, (minY + maxY) / 2, 0);
    this.size = {
      center,
      x: { min: minX, max: maxX },
      y: { min: minY, max: maxY },
      width: maxX - minX,
      height: maxY - minY,
    };
  }

  customFrustumTest(frustum) {
    const curFrame = renderer?.info.render.manualFrame ?? 0;
    if (this.frame !== curFrame) {
      if (this.source) {
        this.sphere.radius =
          Math.max(this.size.width, this.size.height) *
          Math.max(this.source.scale.x, this.source.scale.y, this.source.scale.z);
        this.sphere.center.copy(this.source.position);
      } else {
        this.sphere.radius = Math.max(this.size.width, this.size.height);
        this.sphere.center.copy(this.position);
      }
      this.frustumTested = frustum.intersectsSphere(this.sphere);
      this.frame = curFrame;
    }
    return this.frustumTested;
  }

  set rotation(r) {
    this._rotation.copy(r);
    for (let i = 0; i < this.wrappers.length; i++) {
      this.wrappers[i].setRotation(r);
    }
  }
  get rotation() {
    return this._rotation;
  }

  set position(p) {
    this._position.copy(p);
    for (let i = 0; i < this.wrappers.length; i++) {
      this.wrappers[i].position = p;
    }
  }
  get position() {
    return this._position;
  }

  attachTo(source) {
    this.source = source;
    for (let i = 0; i < this.wrappers.length; i++) {
      this.wrappers[i].attachTo?.(source);
    }
  }

  set opacity(val) {
    this._opacity = val;
    for (let i = 0; i < this.wrappers.length; i++) {
      this.wrappers[i].opacity = val;
    }
  }
  get opacity() {
    return this._opacity;
  }

  set alpha(val) {
    this.opacity = val;
  }
  get alpha() {
    return this.opacity;
  }

  set scale(s) {
    this._scale = s;
    for (let i = 0; i < this.wrappers.length; i++) {
      this.wrappers[i].scale = s;
    }
  }
  get scale() {
    return this._scale;
  }

  set color(c) {
    for (let i = 0; i < this.wrappers.length; i++) {
      this.wrappers[i].color = [c[0], c[1], c[2]];
    }
  }

  set visible(v) {
    this._visible = v;
    for (let i = 0; i < this.wrappers.length; i++) {
      this.wrappers[i].visible = v;
    }
  }
  get visible() {
    return this._visible;
  }

  dispose() {
    for (let i = 0; i < this.wrappers.length; i++) {
      this.mesh.remove(this.wrappers[i]);
    }
    this.wrappers = [];
  }

  get size() {
    return this._size;
  }
  set size(val) {
    this._size = val;
  }
}
