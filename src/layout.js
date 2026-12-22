// Floor plan for a given number of agents. Pure functions, no Three.js:
// this is the part that decides the shape of the building, so it is tested on its own.

export const DESKS_PER_TOWER_FLOOR = 16;

export const SHAPES = [
  { shape: 'room', label: 'Room', min: 1, max: 6 },
  { shape: 'open-plan', label: 'Open plan', min: 7, max: 20 },
  { shape: 'warehouse', label: 'Warehouse', min: 21, max: 50 },
  { shape: 'tower', label: 'Tower', min: 51, max: Infinity },
];

// width, depth and floorHeight are in scene units (roughly metres).
// x0/z0 is the first desk, dx/dz the distance between desks.
const FLOOR_PLANS = {
  room: { width: 12, depth: 9, floorHeight: 3.2, columns: 3, x0: -3.6, dx: 3.6, z0: -1.9, dz: 3.4 },
  'open-plan': { width: 23, depth: 16, floorHeight: 3.4, columns: 5, x0: -8, dx: 4, z0: -5.4, dz: 3.5 },
  warehouse: { width: 43, depth: 27, floorHeight: 6.5, columns: 10, x0: -18, dx: 4, z0: -8.2, dz: 4.4 },
  tower: { width: 19, depth: 16, floorHeight: 4, columns: 4, x0: -6, dx: 4, z0: -5.4, dz: 3.5 },
};

export function shapeFor(count) {
  return SHAPES.find((s) => count <= s.max);
}

/**
 * @param {number} count number of agents
 * @returns {{shape: string, label: string, floors: number, width: number, depth: number,
 *   floorHeight: number, height: number, desks: {x: number, z: number, floor: number}[]}}
 */
export function planOffice(count) {
  const n = Math.max(0, Math.floor(Number(count) || 0));
  const { shape, label } = shapeFor(n);
  const f = FLOOR_PLANS[shape];
  const perFloor = shape === 'tower' ? DESKS_PER_TOWER_FLOOR : Infinity;
  const desks = Array.from({ length: n }, (_, i) => {
    const slot = shape === 'tower' ? i % perFloor : i;
    return {
      x: f.x0 + (slot % f.columns) * f.dx,
      z: f.z0 + Math.floor(slot / f.columns) * f.dz,
      floor: shape === 'tower' ? Math.floor(i / perFloor) : 0,
    };
  });
  const floors = shape === 'tower' ? Math.ceil(n / perFloor) : 1;
  return {
    shape, label, floors, desks,
    width: f.width, depth: f.depth, floorHeight: f.floorHeight, height: floors * f.floorHeight,
  };
}
