// Builds the shell around the desks. Every box of the same kind is one instance of one mesh,
// so a five-floor tower costs a few draw calls per floor instead of one per wall, window and mullion.

import * as THREE from 'three';

const dummy = new THREE.Object3D();

function instanced(parent, geometry, material, items, { shadow = true, cast = shadow, name } = {}) {
  if (!items.length) return null;
  const mesh = new THREE.InstancedMesh(geometry, material, items.length);
  items.forEach(([color, x, y, z, sx, sy, sz], i) => {
    dummy.position.set(x, y, z);
    dummy.scale.set(sx, sy, sz);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
    if (color) mesh.setColorAt(i, color);
  });
  mesh.name = name || '';
  mesh.castShadow = cast;
  mesh.receiveShadow = shadow;
  parent.add(mesh);
  return mesh;
}

export function createBuilding(plan, palette, { geometry, materials }) {
  const { width: w, depth: d, floorHeight: h, height: top, shape } = plan;
  const group = new THREE.Group();
  group.name = 'building';
  const floors = [];
  const solids = []; // opaque meshes: they stop a click from reaching the agent behind them

  const solid = (parent, items, name, cast = true) => {
    const mesh = instanced(parent, geometry.box, materials.solid, items, { name, cast });
    if (mesh) solids.push(mesh);
  };

  for (let k = 0; k < plan.floors; k++) {
    const floor = new THREE.Group();
    floor.position.y = k * h;

    // Back and left walls are solid, front and right are glass: the camera looks in from front-right.
    const shell = [
      [palette.wall, 0, h / 2, -d / 2, w + 0.3, h, 0.3],
      [palette.wall, -w / 2, h / 2, 0, 0.3, h, d + 0.3],
      [palette.slab, 0, 0.12, d / 2 + 0.05, w + 0.3, 0.32, 0.2],
      [palette.slab, w / 2 + 0.05, 0.12, 0, 0.2, 0.32, d + 0.3],
    ];
    const windows = [];
    const sill = shape === 'warehouse' ? h * 0.72 : h * 0.56;
    const windowHeight = shape === 'warehouse' ? 1.3 : h * 0.42;
    const step = shape === 'warehouse' ? 4.3 : 3.1;
    const across = Math.floor((w - 1.4) / step), along = Math.floor((d - 1.4) / step);
    for (let i = 0; i < across; i++) windows.push([null, (i - (across - 1) / 2) * step, sill, -d / 2, step - 0.7, windowHeight, 0.36]);
    for (let i = 0; i < along; i++) windows.push([null, -w / 2, sill, (i - (along - 1) / 2) * step, 0.36, windowHeight, step - 0.7]);

    // Glass, mullions and door are hidden when the camera is inside.
    const front = new THREE.Group();
    front.name = 'front';
    const frame = [
      [palette.frame, w / 2, h / 2, d / 2, 0.22, h, 0.22],
      [palette.frame, -w / 2, h / 2, d / 2, 0.22, h, 0.22],
      [palette.frame, w / 2, h / 2, -d / 2, 0.22, h, 0.22],
      [palette.frame, 0, h - 0.08, d / 2, w, 0.16, 0.14],
      [palette.frame, w / 2, h - 0.08, 0, 0.14, 0.16, d],
    ];
    const bay = shape === 'warehouse' ? 4.3 : w / Math.round(w / 2.4);
    for (let x = -w / 2 + bay; x < w / 2 - 0.5; x += bay) frame.push([palette.frame, x, h / 2, d / 2, 0.08, h, 0.1]);
    const sideBay = d / Math.round(d / (shape === 'warehouse' ? 4.3 : 2.4));
    for (let z = -d / 2 + sideBay; z < d / 2 - 0.5; z += sideBay) frame.push([palette.frame, w / 2, h / 2, z, 0.1, h, 0.08]);
    if (k === 0) frame.push([palette.frame, w * 0.22, 1.25, d / 2 + 0.04, 1.9, 2.3, 0.16]);
    solid(front, frame, 'mullions');
    instanced(front, geometry.box, materials.glass, [
      [null, 0, h / 2, d / 2, w, h, 0.06],
      [null, w / 2, h / 2, 0, 0.06, h, d],
    ], { shadow: false, name: 'glass' });

    const leaves = [];
    const plant = (x, z, s = 1) => {
      shell.push([palette.pot, x, 0.2 + 0.25 * s, z, 0.5 * s, 0.5 * s, 0.5 * s]);
      leaves.push([null, x, 0.2 + 0.95 * s, z, 0.48 * s, 0.68 * s, 0.48 * s]);
    };
    if (shape === 'warehouse') {
      for (let i = 0; i < 8; i++) rack(shell, palette, -w / 2 + 4.1 + i * 5, -d / 2 + 1.1, i);
    } else {
      plant(-w / 2 + 0.8, -d / 2 + 0.8, 1.15);
      plant(w / 2 - 0.8, -d / 2 + 0.8, 1);
      if (shape !== 'room') plant(-w / 2 + 0.8, d / 2 - 0.8, 1);
    }

    // Floors and roof do not cast shadows: like a model lit from above, every storey stays readable.
    solid(floor, [[palette.floor, 0, 0.1, 0, w, 0.2, d]], 'floor', false);
    solid(floor, shell, 'shell');
    instanced(floor, geometry.box, materials.window, windows, { shadow: false, name: 'windows' });
    instanced(floor, geometry.leaf, materials.foliage, leaves, { name: 'plants' });
    floor.add(front);
    group.add(floor);
    floors.push({ group: floor, front });
  }

  const roof = new THREE.Group();
  roof.name = 'roof';
  roof.position.y = top;
  const roofBoxes = [
    [palette.slab, 0, 0.12, 0, w + 0.7, 0.24, d + 0.7],
    [palette.wall, 0, 0.3, d / 2 + 0.25, w + 0.7, 0.36, 0.2], [palette.wall, 0, 0.3, -d / 2 - 0.25, w + 0.7, 0.36, 0.2],
    [palette.wall, w / 2 + 0.25, 0.3, 0, 0.2, 0.36, d + 0.7], [palette.wall, -w / 2 - 0.25, 0.3, 0, 0.2, 0.36, d + 0.7],
  ];
  const roofGlass = [];
  if (shape === 'warehouse') {
    for (let i = 0; i < 4; i++) {
      const x = (i - 1.5) * 10;
      roofBoxes.push([palette.wall, x, 0.5, 0, 4.4, 0.6, d * 0.78]);
      roofBoxes.push([palette.window, x, 0.82, 0, 4, 0.06, d * 0.74]);
    }
  } else if (shape === 'tower') {
    const pw = w * 0.52, pd = d * 0.52;
    roofBoxes.push([palette.wall, -1.5, 3.3, -1, pw + 0.6, 0.24, pd + 0.6], [palette.wall, -1.5, 1.7, -1 - pd / 2, pw, 3, 0.2],
      [palette.wall, -1.5 - pw / 2, 1.7, -1, 0.2, 3, pd], [palette.frame, -1.5, 5.4, -1, 0.12, 4, 0.12],
      [palette.wall, 7, 0.8, -5, 2.6, 1.2, 1.8], [palette.wall, 7, 0.8, -2, 2.6, 1.2, 1.8]);
    roofGlass.push([null, -1.5, 1.7, -1 + pd / 2, pw, 3, 0.08], [null, -1.5 + pw / 2, 1.7, -1, 0.08, 3, pd]);
  } else {
    const s = shape === 'room' ? 0.7 : 1;
    roofBoxes.push([palette.wall, -w * 0.28, 0.7 * s, -d * 0.2, 2.6 * s, 1 * s, 1.8 * s], [palette.wall, w * 0.12, 0.5, 0, w * 0.42, 0.55, d * 0.46],
      [palette.window, w * 0.12, 0.8, 0, w * 0.4, 0.06, d * 0.42]);
  }
  solid(roof, roofBoxes, 'roof', false);
  instanced(roof, geometry.box, materials.glass, roofGlass, { shadow: false, name: 'skylights' });
  group.add(roof);

  // Paving and trees give the building a sense of scale.
  const px = w + 9, pz = d + 9;
  solid(group, [[palette.paving, 0, -0.1, 0, px, 0.2, pz]], 'paving');
  const trees = [];
  const trunks = [];
  const tree = (x, z, s) => {
    trunks.push([palette.desk, x, 0.6 * s, z, 0.16, 1.2 * s, 0.16]);
    trees.push([null, x, 2 * s, z, 0.95 * s, 1.25 * s, 0.95 * s]);
  };
  const row = Math.max(2, Math.round(px / 9));
  for (let i = 0; i < row; i++) tree(-px / 2 + 2 + (i * (px - 4)) / (row - 1), -pz / 2 + 1.6, 1 + (i % 3) * 0.22);
  for (let i = 0; i < 2; i++) tree(-px / 2 + 1.6, -pz / 6 + (i * pz) / 3, 1.15 - i * 0.2);
  tree(px / 2 - 1.6, pz / 2 - 1.7, 0.95);
  solid(group, trunks, 'trunks');
  instanced(group, geometry.leaf, materials.foliage, trees, { name: 'trees' });

  return {
    group,
    solids,
    /** `floor` null shows the whole building, a number opens it up at that floor. */
    showFloor(floor) {
      floors.forEach((f, k) => {
        f.group.visible = floor == null || k <= floor;
        f.front.visible = floor == null || k < floor;
      });
      roof.visible = floor == null;
    },
    dispose() {
      group.removeFromParent();
      group.traverse((o) => { if (o.isInstancedMesh) o.dispose(); });
    },
  };
}

function rack(boxes, palette, x, z, seed) {
  for (const side of [-2, 2]) boxes.push([palette.frame, x + side, 1.7, z, 0.1, 3, 1]);
  for (let level = 0; level < 3; level++) {
    const y = 0.5 + level * 1.05;
    boxes.push([palette.frame, x, y, z, 4, 0.08, 1]);
    for (let i = 0; i < 4; i++) {
      if ((seed * 7 + level * 3 + i * 5) % 4 === 0) continue;
      const s = 0.55 + ((seed + level + i * 2) % 3) * 0.1;
      boxes.push([(seed + level + i) % 3 ? palette.carton : palette.pot, x - 1.45 + i * 0.95, y + 0.04 + s / 2, z, 0.75, s, 0.75]);
    }
  }
}
