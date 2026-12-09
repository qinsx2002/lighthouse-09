import { LinearFilter, Object3D } from 'three/webgpu';
import { GLOBAL_TEXT_SCALE } from '../config/constants.js';
import { assetLoader } from '../engine/AssetLoader.js';
import { mainScene } from '../engine/MainScene.js';
import { BMFontGeometry } from './BMFontGeometry.js';
import { MSDFMaterial } from './MSDFMaterial.js';
import { InstancedTextMesh, InstancedTextWrapper, TextMesh } from './TextMesh.js';

const FONT_CATALOG = {
  aeonikbold: {
    name: 'aeonikbold',
    json: '/bmfont/aeonikbold.json',
    tex: '/bmfont/aeonikbold.png',
  },
  avenirbold: {
    name: 'avenirbold',
    json: '/bmfont/avenirbold.json',
    tex: '/bmfont/avenirbold.png',
  },
  formadjr: {
    name: 'formadjr',
    json: '/bmfont/formadjrregular.json',
    tex: '/bmfont/formadjrregular.png',
  },
  formadjrbold: {
    name: 'formadjrbold',
    json: '/bmfont/formadjrbold.json',
    tex: '/bmfont/formadjrbold.png',
  },
};

const DEFAULT_TEXT_OPTIONS = {
  text: 'DEFAULT',
  color: [1, 1, 1],
  align: 'center',
  verticalalign: 'center',
  font: 'formadjr',
  scale: { x: 1, y: 1, z: 1 },
  light: false,
  width: 500,
  screenSized: false,
  instanced: false,
  instancedBillBoard: true,
  billboard: false,
  global_text_scale: GLOBAL_TEXT_SCALE,
};

const SUFFIX_INSTANCED = '_instanced';
const SUFFIX_BILLBOARD = '_billboard';
const SUFFIX_NORMAL_BILLBOARD = '_billboardnormal';

class TextManager {
  constructor() {
    this.instancedFontContainer = new Object3D();
    this.instancedFontContainer.matrixWorldAutoUpdate = false;
    this.instances = [];
    this.promises = {};
    this.textures = {};
    this.jsons = {};
    this.fontMaterials = new Map();
    this.instancedMeshMap = new Map();
    this.instancedMeshes = [];

    mainScene.add(this.instancedFontContainer);
  }

  async loadFont(fontName, instanced = false, billboard = false, normalBillboard = false) {
    let key = fontName;
    if (instanced) {
      key += SUFFIX_INSTANCED;
      if (billboard) key += SUFFIX_BILLBOARD;
    } else if (normalBillboard) {
      key += SUFFIX_NORMAL_BILLBOARD;
    }

    if (this.promises[key] != null) {
      return this.promises[key];
    }

    const promise = (async () => {
      const def = FONT_CATALOG[fontName];
      const [tex, fontJson] = await Promise.all([
        this.textures[fontName] ? Promise.resolve(this.textures[fontName]) : assetLoader.loadTextureAsync(def.tex),
        this.jsons[fontName] ? Promise.resolve(this.jsons[fontName]) : assetLoader.loadJson(def.json),
      ]);

      if (!this.textures[fontName]) {
        tex.generateMipmaps = false;
        tex.magFilter = LinearFilter;
        tex.minFilter = LinearFilter;
        tex.flipY = true;
        tex.needsUpdate = true;
        this.textures[fontName] = tex;
      }

      if (!this.jsons[fontName]) {
        this.jsons[fontName] = fontJson;
      }

      this.fontMaterials.set(key, {
        material: new MSDFMaterial({
          map: this.textures[fontName],
          instanced,
          billboard,
          normalBillboard,
        }),
        font: this.jsons[fontName],
        instanceBillBoard: billboard,
      });
    })();

    this.promises[key] = promise;
    return promise;
  }

  async get(options = {}) {
    const merged = { ...DEFAULT_TEXT_OPTIONS, ...options };
    const cfg = { ...merged };

    if (cfg.instanced === true) {
      let key = cfg.font + SUFFIX_INSTANCED;
      if (cfg.instancedBillBoard) key += SUFFIX_BILLBOARD;

      if (!this.fontMaterials.has(key)) {
        await this.loadFont(cfg.font, true, cfg.instancedBillBoard);
      }

      const entry = this.fontMaterials.get(key);
      cfg.font = entry.font;

      if (!this.instancedMeshMap.has(key)) {
        const mesh = new InstancedTextMesh(entry);
        this.instancedMeshMap.set(key, mesh);
        this.instancedFontContainer.add(mesh);
        this.instancedMeshes.push(mesh);
      }

      const wrapper = new InstancedTextWrapper(this.instancedMeshMap.get(key), cfg);
      this.instances.push(wrapper);
      return wrapper;
    } else {
      let key = cfg.font;
      if (cfg.billboard) key += SUFFIX_NORMAL_BILLBOARD;

      if (!this.fontMaterials.has(key)) {
        await this.loadFont(cfg.font, false, cfg.instancedBillBoard, cfg.billboard);
      }

      const entry = this.fontMaterials.get(key);
      cfg.font = entry.font;

      const geo = new BMFontGeometry(cfg);
      const mat = entry.material;
      const text = this.getTransformedText(options.text, options.textTransform);
      const mesh = new TextMesh(geo, mat, text, merged);
      this.instances.push(mesh);
      return mesh;
    }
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

  dispose() {
    for (let i = 0; i < this.instancedMeshes.length; i++) {
      this.instancedMeshes[i].dispose();
      this.instancedMeshes[i].geometry?.dispose();
      this.instancedFontContainer.remove(this.instancedMeshes[i]);
    }
    this.instancedMeshes = [];
    this.instancedMeshMap.clear();
  }
}

export const textManager = new TextManager();
