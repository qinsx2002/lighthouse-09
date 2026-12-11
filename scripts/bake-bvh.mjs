import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  DataTexture,
  HalfFloatType,
  Object3D,
  PlaneGeometry,
  RGBAFormat,
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { MeshBVH } from 'three-mesh-bvh';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const OUTPUT_DIR = path.join(PUBLIC_DIR, 'baked');
const GLB_PATH = path.join(PUBLIC_DIR, 'models/cyberfix.glb');
const LAYOUT_PATH = path.join(ROOT_DIR, 'src/data/cityLayout.json');

const FLOOR_SCALE_MULTIPLIER = 5;
const FLOOR_SIZE = 5000 * FLOOR_SCALE_MULTIPLIER;

function stripToPositionOnly(geometry) {
  const posAttr = geometry.attributes.position;
  if (!posAttr) return null;

  const out = new BufferGeometry();
  const posArray = posAttr.isInterleavedBufferAttribute
    ? posAttr.clone().array
    : new Float32Array(posAttr.array);
  out.setAttribute('position', new BufferAttribute(posArray, 3));

  if (geometry.index) {
    const srcIdx = geometry.index.array;
    out.setIndex(new BufferAttribute(new Uint32Array(srcIdx), 1));
  } else {
    const vertCount = posArray.length / 3;
    const seq = new Uint32Array(vertCount);
    for (let i = 0; i < vertCount; i++) seq[i] = i;
    out.setIndex(new BufferAttribute(seq, 1));
  }
  return out;
}

function createNodeGLTFLoader() {
  if (typeof globalThis.self === 'undefined') {
    globalThis.self = globalThis;
  }
  const loader = new GLTFLoader();
  loader.register(() => ({
    name: 'NodeSkipTexturePlugin',
    loadTexture: () =>
      Promise.resolve(new DataTexture(new Uint8Array(4), 1, 1, RGBAFormat, HalfFloatType)),
  }));
  return loader;
}

function extractCollisionPrototypes(kitScene) {
  const prototypes = {};
  for (let i = 0; i < kitScene.children.length; i++) {
    const group = kitScene.children[i];
    const name = group.name;
    const children = group.children.length > 0 ? group.children : [group];

    let collisionChild = null;
    for (let j = 0; j < children.length; j++) {
      if (children[j].name.includes('collision')) {
        collisionChild = children[j];
      }
    }

    let protoGeo;
    if (collisionChild?.geometry) {
      protoGeo = stripToPositionOnly(collisionChild.geometry);
    } else {
      const geos = [];
      group.traverse((child) => {
        if (child.geometry) {
          const stripped = stripToPositionOnly(child.geometry);
          if (stripped) geos.push(stripped);
        }
      });
      protoGeo = geos.length > 0 ? mergeGeometries(geos, false) : stripToPositionOnly(new BoxGeometry(1, 1, 1));
    }

    if (protoGeo) {
      prototypes[name] = protoGeo;
    }
  }
  return prototypes;
}

function packCollisionBinary(positionArray, indexArray, serializedBvh) {
  const roots = serializedBvh.roots;
  const headerBytes = 20 + roots.length * 4;
  const posBytes = positionArray.byteLength;
  const idxBytes = indexArray.byteLength;
  let rootsTotalBytes = 0;
  for (let i = 0; i < roots.length; i++) {
    rootsTotalBytes += roots[i].byteLength;
  }

  const totalBytes = headerBytes + posBytes + idxBytes + rootsTotalBytes;
  const buffer = new ArrayBuffer(totalBytes);
  const view = new DataView(buffer);
  const outBytes = new Uint8Array(buffer);

  // Magic 'BVH1' = 0x31485642
  view.setUint32(0, 0x31485642, true);
  view.setUint32(4, serializedBvh.version ?? 1, true);
  view.setUint32(8, positionArray.length, true);
  view.setUint32(12, indexArray.length, true);
  view.setUint32(16, roots.length, true);

  let headerOffset = 20;
  for (let i = 0; i < roots.length; i++) {
    view.setUint32(headerOffset, roots[i].byteLength, true);
    headerOffset += 4;
  }

  let cursor = headerBytes;
  outBytes.set(
    new Uint8Array(positionArray.buffer, positionArray.byteOffset, posBytes),
    cursor
  );
  cursor += posBytes;

  outBytes.set(
    new Uint8Array(indexArray.buffer, indexArray.byteOffset, idxBytes),
    cursor
  );
  cursor += idxBytes;

  for (let i = 0; i < roots.length; i++) {
    outBytes.set(new Uint8Array(roots[i]), cursor);
    cursor += roots[i].byteLength;
  }

  return Buffer.from(buffer);
}

async function main() {
  const startedAt = performance.now();
  const [glbBuf, layoutText] = await Promise.all([
    fs.readFile(GLB_PATH),
    fs.readFile(LAYOUT_PATH, 'utf8'),
  ]);

  const fingerprint = crypto
    .createHash('sha256')
    .update(glbBuf)
    .update(layoutText)
    .digest('hex')
    .slice(0, 16);

  const cityLayout = JSON.parse(layoutText);
  const loader = createNodeGLTFLoader();
  const arrayBuffer = glbBuf.buffer.slice(glbBuf.byteOffset, glbBuf.byteOffset + glbBuf.byteLength);
  const gltf = await loader.parseAsync(arrayBuffer, '');
  const prototypes = extractCollisionPrototypes(gltf.scene);

  const tempTransform = new Object3D();
  const geometries = [];

  for (const cat of Object.keys(cityLayout)) {
    const proto = prototypes[cat];
    if (!proto) continue;
    const entries = cityLayout[cat];
    for (let j = 0; j < entries.length; j++) {
      const entry = entries[j];
      if (entry.scriptData != null && entry.scriptData.id === 'about') {
        continue;
      }
      const pos = entry.position || { x: 0, y: 0, z: 0 };
      const rot = entry.rotation || { x: 0, y: 0, z: 0 };
      const scl = entry.scale || { x: 1, y: 1, z: 1 };
      tempTransform.position.set(pos.x, pos.y, pos.z);
      tempTransform.rotation.set(rot.x, rot.y, rot.z);
      tempTransform.scale.set(scl.x, scl.y, scl.z);
      tempTransform.updateMatrixWorld();
      tempTransform.updateMatrix();

      const instGeo = proto.clone();
      instGeo.applyMatrix4(tempTransform.matrixWorld);
      geometries.push(instGeo);
    }
  }

  const floorGeo = stripToPositionOnly(new PlaneGeometry(FLOOR_SIZE, FLOOR_SIZE, 1, 1));
  floorGeo.rotateX(-Math.PI / 2);
  geometries.push(floorGeo);

  const merged = mergeGeometries(geometries, false);
  const bvh = new MeshBVH(merged);
  const serialized = MeshBVH.serialize(bvh);

  // MeshBVH 会原地重排 geometry.index，确保写入的是重排后的 Uint32Array
  const posArr = new Float32Array(merged.attributes.position.array);
  const idxArr = new Uint32Array(serialized.index);

  await fs.mkdir(OUTPUT_DIR, { recursive: true });
  const binPath = path.join(OUTPUT_DIR, 'world-collision.bvh.bin');
  const metaPath = path.join(OUTPUT_DIR, 'world-collision.bvh.json');
  const packed = packCollisionBinary(posArr, idxArr, serialized);
  await fs.writeFile(binPath, packed);

  const meta = {
    version: 1,
    fingerprint,
    binUrl: '/baked/world-collision.bvh.bin',
    geometryCount: geometries.length,
    vertexCount: posArr.length / 3,
    triangleCount: idxArr.length / 3,
    rootCount: serialized.roots.length,
    bytes: packed.byteLength,
  };
  await fs.writeFile(metaPath, JSON.stringify(meta, null, 2));

  const elapsedMs = (performance.now() - startedAt).toFixed(1);
  console.log(
    `[bake:bvh] ${geometries.length} meshes, ${meta.triangleCount} tris -> ${(packed.byteLength / 1024).toFixed(1)} KB in ${elapsedMs}ms (fp=${fingerprint})`
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error('[bake:bvh] Failed:', err);
    process.exit(1);
  });
}
