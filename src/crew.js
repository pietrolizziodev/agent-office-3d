// Desks and agents. Everything is instanced: 80 agents cost the same number of draw calls as 3.
// Body colour says what an agent is, cap colour says how it is doing, posture says the same without colour:
// working sits and types, waiting stands beside the desk, error stands under smoke, stopped slumps in the dark.

import * as THREE from 'three';

const BOXES_PER_DESK = 8;
const WALK_SPEED = 2.1; // units per second
const GROUND = 0.2; // top of the floor slab

const dummy = new THREE.Object3D();
dummy.rotation.order = 'YXZ';

const ease = (dt, rate) => 1 - Math.exp((-dt * rate) / 1000);

export function createCrew(world, palette, { geometry, materials, compact, still }) {
  const smokePuffs = compact ? 3 : 5;
  let colors = palette;
  let agents = [], plan = null, poses = [], meshes = null, capacity = 0;
  let floorShown = null; // null: whole building
  const pinOwner = [];

  function allocate(n) {
    disposeMeshes();
    capacity = Math.max(8, n);
    const make = (name, geo, material, count, shadow) => {
      const mesh = new THREE.InstancedMesh(geo, material, count);
      mesh.name = name;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.frustumCulled = false; // instances move every frame, their bounds would be stale
      mesh.castShadow = mesh.receiveShadow = !!shadow;
      world.add(mesh);
      return mesh;
    };
    meshes = {
      furniture: make('furniture', geometry.box, materials.solid, capacity * BOXES_PER_DESK, true),
      screens: make('screens', geometry.box, materials.flat, capacity),
      bodies: make('bodies', geometry.body, materials.figure, capacity),
      heads: make('heads', geometry.head, materials.head, capacity),
      caps: make('caps', geometry.cap, materials.figure, capacity),
      arms: make('arms', geometry.arm, materials.figure, capacity * 2),
      contacts: make('contacts', geometry.disc, materials.contact, capacity),
      smoke: make('smoke', geometry.puff, materials.smoke, capacity * smokePuffs),
      masts: make('masts', geometry.mast, materials.attention, capacity),
      pins: make('pins', geometry.pin, materials.attention, capacity),
    };
  }

  function disposeMeshes() {
    if (meshes) Object.values(meshes).forEach((m) => { m.removeFromParent(); m.dispose(); });
    meshes = null;
  }

  const floorY = (k) => k * plan.floorHeight + GROUND;
  const isShown = (i) => floorShown == null || plan.desks[i].floor === floorShown;

  function put(mesh, index, x, y, z, sx, sy, sz) {
    dummy.position.set(x, y, z);
    dummy.scale.set(sx, sy, sz);
    dummy.updateMatrix();
    mesh.setMatrixAt(index, dummy.matrix);
  }

  function placeFurniture() {
    const { furniture, screens } = meshes;
    dummy.rotation.set(0, 0, 0);
    agents.forEach((_, i) => {
      const { x, z, floor } = plan.desks[i];
      const y = floorY(floor), s = isShown(i) ? 1 : 0;
      const boxes = [
        [colors.desk, x, y + 0.76, z, 1.9, 0.07, 0.95],
        [colors.frame, x - 0.88, y + 0.37, z, 0.06, 0.74, 0.8],
        [colors.frame, x + 0.88, y + 0.37, z, 0.06, 0.74, 0.8],
        [colors.device, x, y + 1.24, z - 0.24, 1, 0.62, 0.06],
        [colors.device, x, y + 0.86, z - 0.24, 0.1, 0.2, 0.1],
        [colors.pot, x + 0.04, y + 0.805, z + 0.16, 0.6, 0.03, 0.2],
        [colors.chair, x, y + 0.42, z + 0.95, 0.62, 0.1, 0.6],
        [colors.chair, x, y + 0.2, z + 0.95, 0.12, 0.4, 0.12],
      ];
      boxes.forEach(([color, bx, by, bz, sx, sy, sz], b) => {
        put(furniture, i * BOXES_PER_DESK + b, bx, by, bz, sx * s, sy * s, sz * s);
        furniture.setColorAt(i * BOXES_PER_DESK + b, color);
      });
      put(screens, i, x, y + 1.24, z - 0.2, 0.92 * s, 0.54 * s, 0.02 * s);
    });
    furniture.count = agents.length * BOXES_PER_DESK;
    screens.count = agents.length;
    for (const m of [furniture, screens]) m.instanceMatrix.needsUpdate = true;
    if (furniture.instanceColor) furniture.instanceColor.needsUpdate = true;
  }

  function paint() {
    const { screens, bodies, caps, arms } = meshes;
    agents.forEach((a, i) => {
      const body = colors[a.type];
      screens.setColorAt(i, colors[`screen-${a.status}`]);
      bodies.setColorAt(i, body);
      arms.setColorAt(i * 2, body);
      arms.setColorAt(i * 2 + 1, body);
      caps.setColorAt(i, colors[a.status]);
    });
    for (const m of [screens, bodies, caps, arms]) if (m.instanceColor) m.instanceColor.needsUpdate = true;
  }

  // ---------- where each agent wants to be ----------

  // The supervisor walks a loop around the desks of its floor.
  function patrol(time, offset) {
    const x = plan.width / 2 - (plan.shape === 'room' ? 0.95 : 1.5), back = -plan.depth / 2 + (plan.shape === 'warehouse' ? 2.6 : 1.5), front = plan.depth / 2 - 0.9;
    const sides = [[2 * x, 0], [0, front - back], [-2 * x, 0], [0, back - front]];
    const length = 2 * (2 * x + front - back);
    let left = ((time / 1000) * 1.3 + offset) % length;
    let px = -x, pz = back;
    for (const [dx, dz] of sides) {
      const side = Math.abs(dx + dz);
      if (left <= side) return { x: px + Math.sign(dx) * left, z: pz + Math.sign(dz) * left, yaw: Math.atan2(dx, dz) };
      left -= side; px += dx; pz += dz;
    }
    return { x: px, z: pz, yaw: 0 };
  }

  function target(a, i, time, broken) {
    const desk = plan.desks[i];
    const seat = { x: desk.x, z: desk.z + 0.92, yaw: Math.PI, sit: 1, lean: 0, busy: 0 };
    if (a.type === 'supervisor' && a.status === 'working') return { ...patrol(time, 5 + i * 9), sit: 0, lean: 0, busy: 0, walk: true };
    if (a.type === 'technician' && a.status === 'working') {
      const job = broken.find((j) => plan.desks[j].floor === desk.floor);
      if (job == null) return { ...seat, route: true };
      const at = plan.desks[job];
      return { x: at.x - 1.4, z: at.z + 0.55, yaw: Math.PI * 0.72, sit: 0, lean: 0.12, busy: 1, route: true };
    }
    if (a.status === 'working') return { ...seat, busy: 1 };
    if (a.status === 'stopped') return { ...seat, lean: -0.5 };
    if (a.status === 'error') return { x: desk.x + 1.35, z: desk.z + 0.75, yaw: Math.PI * 1.2, sit: 0, lean: 0, busy: 0 };
    return { x: desk.x + 1.35, z: desk.z + 0.8, yaw: Math.PI * 0.12 + Math.sin(time * 0.0008 + i * 1.7) * 0.45, sit: 0, lean: 0, busy: 0 };
  }

  // The technician walks along the aisles: out to the aisle, across, then up to the desk.
  function follow(pose, goal, dt) {
    const aisle = plan.desks.reduce((best, k) => (Math.abs(k.z + 1.95 - pose.z) < Math.abs(best - pose.z) ? k.z + 1.95 : best), Infinity);
    const aligned = Math.abs(pose.x - goal.x) < 0.05;
    const next = aligned ? goal : Math.abs(pose.z - aisle) > 0.05 ? { x: pose.x, z: aisle } : { x: goal.x, z: pose.z };
    const dx = next.x - pose.x, dz = next.z - pose.z, distance = Math.hypot(dx, dz);
    const step = (WALK_SPEED * dt) / 1000;
    if (distance <= step) { pose.x = next.x; pose.z = next.z; } else { pose.x += (dx / distance) * step; pose.z += (dz / distance) * step; }
    return aligned && distance < 0.05 ? null : Math.atan2(dx, dz);
  }

  function turn(from, to, k) {
    const delta = Math.atan2(Math.sin(to - from), Math.cos(to - from));
    return from + delta * k;
  }

  /** Moves everyone. `dt` Infinity puts them straight where they belong. */
  function update(time, dt) {
    if (!meshes) return;
    const broken = [];
    agents.forEach((a, i) => { if (a.status === 'error') broken.push(i); });
    let puffs = 0, pins = 0;
    agents.forEach((a, i) => {
      const goal = target(a, i, time, broken);
      const pose = poses[i];
      const snap = dt === Infinity || !pose.ready;
      let walking = !!goal.walk;
      if (snap) Object.assign(pose, goal, { ready: true });
      else {
        const k = ease(dt, 7);
        let yaw = goal.yaw;
        if (goal.route) {
          const heading = follow(pose, goal, dt);
          walking = heading != null;
          if (walking) yaw = heading;
        } else if (walking && Math.hypot(goal.x - pose.x, goal.z - pose.z) < 0.6) {
          pose.x = goal.x; pose.z = goal.z;
        } else { pose.x += (goal.x - pose.x) * k; pose.z += (goal.z - pose.z) * k; }
        pose.yaw = turn(pose.yaw, yaw, k);
        pose.sit += ((walking ? 0 : goal.sit) - pose.sit) * k;
        pose.lean += (goal.lean - pose.lean) * k;
        pose.busy += ((walking ? 0 : goal.busy) - pose.busy) * k;
      }

      const s = isShown(i) ? 1 : 0;
      const { x, z, yaw, sit, lean, busy } = pose;
      const base = floorY(plan.desks[i].floor);
      const bob = still ? 0 : walking ? Math.abs(Math.sin(time * 0.009)) * 0.07 : Math.sin(time * 0.0028 + i * 1.7) * 0.012;
      const y = base + sit * 0.46 + bob;
      const size = 1 - sit * 0.18;
      const sin = Math.sin(yaw), cos = Math.cos(yaw);
      const local = (right, up, forward) => {
        // forward is where the agent looks; leaning tips the figure around its feet
        const f = forward * Math.cos(lean) - up * Math.sin(lean), u = up * Math.cos(lean) + forward * Math.sin(lean);
        return [x + cos * right + sin * f, y + u, z - sin * right + cos * f];
      };

      dummy.rotation.set(-lean, yaw, 0);
      put(meshes.bodies, i, x, y, z, s, size * s, s);
      const neck = 0.98 * size;
      put(meshes.heads, i, ...local(0, neck + 0.2, 0), s, s, s);
      put(meshes.caps, i, ...local(0, neck + 0.215, 0), s, s, s);
      for (const side of [0, 1]) {
        const swing = still ? 0 : walking ? Math.sin(time * 0.009 + side * Math.PI) * 0.5 : busy * Math.sin(time * 0.02 + side * 2 + i) * 0.13;
        dummy.rotation.set(-lean - busy * 1.05 + swing, yaw, 0);
        put(meshes.arms, i * 2 + side, ...local(side ? 0.31 : -0.31, 0.78 * size, 0.02), s, s, s);
      }
      dummy.rotation.set(-Math.PI / 2, 0, 0);
      put(meshes.contacts, i, x, base + 0.012, z, s, s, s);
      dummy.rotation.set(0, 0, 0);

      const desk = plan.desks[i];
      if (a.status === 'error' && s) {
        for (let p = 0; p < smokePuffs; p++) {
          const u = (time * 0.0003 + p / smokePuffs + i * 0.13) % 1;
          const r = (0.07 + u * 0.24) * Math.min(1, (1 - u) * 4);
          put(meshes.smoke, puffs++, desk.x + Math.sin(p * 2.1 + time * 0.0009) * 0.25 * u, base + 1.5 + u * 1.9, desk.z - 0.24 + u * 0.1, r, r, r);
        }
      }
      if (a.needsAttention && s) {
        // Desks sit above each other in a tower: seen from outside, each floor gets its own place and height.
        const level = floorShown == null ? desk.floor : 0;
        const px = desk.x + 0.75 + (floorShown == null ? (level - (plan.floors - 1) / 2) * 0.9 : 0), pz = desk.z - 0.3;
        const roof = floorShown == null ? plan.height + (plan.shape === 'tower' ? 5 + level * 0.45 : 2.4) : base + 3.1;
        const foot = base + 0.8;
        put(meshes.masts, pins, px, (foot + roof) / 2, pz, 1, roof - foot, 1);
        const beat = still ? 1 : 1 + Math.sin(time * 0.004) * 0.07;
        const head = (floorShown == null ? 0.62 : 0.34) * beat;
        put(meshes.pins, pins, px, roof, pz, head, head, head);
        pinOwner[pins++] = i;
      }
    });
    const n = agents.length;
    meshes.bodies.count = meshes.heads.count = meshes.caps.count = meshes.contacts.count = n;
    meshes.arms.count = n * 2;
    meshes.smoke.count = puffs;
    meshes.masts.count = meshes.pins.count = pins;
    for (const name of ['bodies', 'heads', 'caps', 'arms', 'contacts', 'smoke', 'masts', 'pins']) meshes[name].instanceMatrix.needsUpdate = true;
  }

  return {
    update,
    setAgents(list, nextPlan) {
      const moved = !plan || plan.shape !== nextPlan.shape;
      const before = new Map(agents.map((a, i) => [a.id, poses[i]]));
      agents = list;
      plan = nextPlan;
      poses = agents.map((a) => (!moved && before.get(a.id)) || {});
      if (!meshes || agents.length > capacity) allocate(agents.length);
      placeFurniture();
      paint();
    },
    showFloor(floor) { floorShown = floor; if (meshes) placeFurniture(); },
    setPalette(next) { colors = next; if (meshes) { placeFurniture(); paint(); } },
    /** Meshes that can be clicked, with bounds that match where the instances are now. */
    pickable() {
      if (!meshes) return [];
      const list = [meshes.pins, meshes.heads, meshes.bodies, meshes.furniture];
      // Three.js caches an InstancedMesh's bounding sphere at the first render and never refreshes it.
      list.forEach((m) => { m.boundingSphere = null; });
      return list;
    },
    indexOf(hit) {
      if (hit.object === meshes.furniture) return Math.floor(hit.instanceId / BOXES_PER_DESK);
      if (hit.object === meshes.pins) return pinOwner[hit.instanceId];
      return hit.instanceId;
    },
    isShown,
    /** World position above the head of agent `i`. */
    anchor(i, out) {
      const pose = poses[i];
      return out.set(pose.x, floorY(plan.desks[i].floor) + 1.75 - pose.sit * 0.1, pose.z);
    },
    foot(i, out) {
      const pose = poses[i];
      return out.set(pose.x, floorY(plan.desks[i].floor) + 0.03, pose.z);
    },
    dispose: disposeMeshes,
  };
}
