import { DataTexture, HalfFloatType, NearestFilter, RGBAFormat } from 'three/webgpu';

const MANIFEST_URL = '/baked/vrm-manifest.json';

function normalizeBaseUrl(url) {
  if (!url) return '';
  const queryIdx = url.indexOf('?');
  return queryIdx === -1 ? url : url.slice(0, queryIdx);
}

function buildMetaCompat(floatArray, count) {
  return {
    w: count,
    h: 1,
    image: {
      source: {
        data: {
          data: floatArray,
          width: count,
          height: 1,
        },
      },
    },
  };
}

export function hydrateBakedAtlasPayload(meta, rawArrayBuffer) {
  const expectedBytes = meta.width * meta.height * 4 * 2;
  if (rawArrayBuffer.byteLength !== expectedBytes) {
    throw new Error(
      `[BakedAtlasLoader] Size mismatch for ${meta.id}: got ${rawArrayBuffer.byteLength} bytes, expected ${expectedBytes}`
    );
  }

  const atlasUint16 = new Uint16Array(rawArrayBuffer);
  const texture = new DataTexture(
    atlasUint16,
    meta.width,
    meta.height,
    RGBAFormat,
    HalfFloatType
  );
  texture.minFilter = NearestFilter;
  texture.magFilter = NearestFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;

  const boneMap = new Map();
  for (let i = 0; i < meta.boneNames.length; i++) {
    boneMap.set(meta.boneNames[i], i);
  }

  const clipCount = meta.ids.length;
  const metaDataArray = new Float32Array(meta.metaDataArray);
  const additionalArray = new Float32Array(meta.additionalArray);

  return {
    format: meta.format || 'affine3x4-f16',
    texelsPerBone: meta.texelsPerBone || 3,
    fps: meta.fps || 30,
    boneMap,
    texture,
    metadata: buildMetaCompat(metaDataArray, clipCount),
    additionalMeta: buildMetaCompat(additionalArray, clipCount),
    metaDataArray,
    ids: meta.ids,
    extras: meta.extras || {},
  };
}

class BakedAtlasLoader {
  constructor() {
    this._manifestPromise = null;
    this._atlasPromises = new Map();
  }

  async getManifest() {
    if (this._manifestPromise == null) {
      this._manifestPromise = fetch(MANIFEST_URL).then((res) => {
        if (!res.ok) {
          throw new Error(`Failed to fetch baked VRM manifest (${res.status})`);
        }
        return res.json();
      });
    }
    return this._manifestPromise;
  }

  async tryLoad(url) {
    const baseUrl = normalizeBaseUrl(url);
    if (this._atlasPromises.has(baseUrl)) {
      return this._atlasPromises.get(baseUrl);
    }

    const task = (async () => {
      const manifest = await this.getManifest();
      const entry = manifest?.entries?.[baseUrl];
      if (!entry) return null;

      const [metaRes, binRes] = await Promise.all([fetch(entry.metaUrl), fetch(entry.binUrl)]);
      if (!metaRes.ok || !binRes.ok) {
        throw new Error(
          `[BakedAtlasLoader] Failed to fetch baked atlas for ${baseUrl} (meta=${metaRes.status}, bin=${binRes.status})`
        );
      }

      const [meta, rawBuffer] = await Promise.all([metaRes.json(), binRes.arrayBuffer()]);
      return hydrateBakedAtlasPayload(meta, rawBuffer);
    })();

    this._atlasPromises.set(baseUrl, task);
    try {
      const loaded = await task;
      if (!loaded) {
        this._atlasPromises.delete(baseUrl);
      }
      return loaded;
    } catch (err) {
      this._atlasPromises.delete(baseUrl);
      throw err;
    }
  }
}

export const bakedAtlasLoader = new BakedAtlasLoader();
export { normalizeBaseUrl };
