import * as THREE from 'three';

const corner = new THREE.Vector3(), right = new THREE.Vector3(), up = new THREE.Vector3();
const WORLD_UP = new THREE.Vector3(0, 1, 0);

/**
 * Finds the camera position that fits `box` in the frame when looking along `direction`
 * (from the target towards the camera). Works for any aspect ratio, so phones need no special case.
 */
export function fitBox(camera, box, direction, margin = 1.06) {
  const toCamera = direction.clone().normalize();
  right.crossVectors(WORLD_UP, toCamera).normalize();
  up.crossVectors(toCamera, right);
  const tanV = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) / margin, tanH = tanV * camera.aspect;
  const target = box.getCenter(new THREE.Vector3());
  let distance = 0;
  // Perspective makes the near side larger, so recentre on what is actually seen and fit again.
  for (let pass = 0; pass < 4; pass++) {
    distance = 0;
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    const points = [];
    for (let i = 0; i < 8; i++) {
      corner.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).sub(target);
      const p = { x: corner.dot(right), y: corner.dot(up), z: corner.dot(toCamera) };
      points.push(p);
      distance = Math.max(distance, p.z + Math.abs(p.x) / tanH, p.z + Math.abs(p.y) / tanV);
    }
    for (const p of points) {
      const depth = distance - p.z;
      minX = Math.min(minX, p.x / depth); maxX = Math.max(maxX, p.x / depth);
      minY = Math.min(minY, p.y / depth); maxY = Math.max(maxY, p.y / depth);
    }
    if (pass < 3) target.addScaledVector(right, ((minX + maxX) / 2) * distance).addScaledVector(up, ((minY + maxY) / 2) * distance);
  }
  return { position: target.clone().addScaledVector(toCamera, distance), target };
}

export const smooth = (u) => (u < 0.5 ? 4 * u ** 3 : 1 - (-2 * u + 2) ** 3 / 2);
