import { BufferAttribute, BufferGeometry } from 'three/webgpu';

export function createRoundedRectGeometry(width, height, radius, smoothness) {
  const wi = width / 2 - radius;
  const hi = height / 2 - radius;
  const w2 = width / 2;
  const h2 = height / 2;
  const ul = radius / width;
  const ur = (width - radius) / width;
  const vl = radius / height;
  const vh = (height - radius) / height;

  const positions = [
    -wi, -h2, 0, wi, -h2, 0, wi, h2, 0,
    -wi, -h2, 0, wi, h2, 0, -wi, h2, 0,
    -w2, -hi, 0, -wi, -hi, 0, -wi, hi, 0,
    -w2, -hi, 0, -wi, hi, 0, -w2, hi, 0,
    wi, -hi, 0, w2, -hi, 0, w2, hi, 0,
    wi, -hi, 0, w2, hi, 0, wi, hi, 0,
  ];

  const uvs = [
    ul, 0, ur, 0, ur, 1,
    ul, 0, ur, 1, ul, 1,
    0, vl, ul, vl, ul, vh,
    0, vl, ul, vh, 0, vh,
    ur, vl, 1, vl, 1, vh,
    ur, vl, 1, vh, ur, vh,
  ];

  let phi = 0;
  for (let i = 0; i < smoothness * 4; i++) {
    const nextPhi = (Math.PI * 2 * (i + 1)) / (4 * smoothness);
    const cos0 = Math.cos(phi);
    const sin0 = Math.sin(phi);
    const cos1 = Math.cos(nextPhi);
    const sin1 = Math.sin(nextPhi);

    const xc = i < smoothness || i >= 3 * smoothness ? wi : -wi;
    const yc = i < 2 * smoothness ? hi : -hi;
    positions.push(xc, yc, 0, xc + radius * cos0, yc + radius * sin0, 0, xc + radius * cos1, yc + radius * sin1, 0);

    const uc = i < smoothness || i >= 3 * smoothness ? ur : ul;
    const vc = i < 2 * smoothness ? vh : vl;
    uvs.push(uc, vc, uc + ul * cos0, vc + vl * sin0, uc + ul * cos1, vc + vl * sin1);

    phi = nextPhi;
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geometry.setAttribute('uv', new BufferAttribute(new Float32Array(uvs), 2));
  return geometry;
}
