import test from 'node:test';
import assert from 'node:assert/strict';
import { planOffice, DESKS_PER_TOWER_FLOOR } from '../src/layout.js';

test('the number of agents decides the shape of the building', () => {
  const expected = [[0, 'room', 1], [3, 'room', 1], [6, 'room', 1], [7, 'open-plan', 1], [20, 'open-plan', 1],
    [21, 'warehouse', 1], [50, 'warehouse', 1], [51, 'tower', 4], [64, 'tower', 4], [65, 'tower', 5], [80, 'tower', 5]];
  for (const [count, shape, floors] of expected) {
    const plan = planOffice(count);
    assert.deepEqual([plan.shape, plan.floors], [shape, floors], `${count} agents`);
  }
});

test('every agent gets a desk inside the walls, away from the others', () => {
  for (let count = 1; count <= 120; count++) {
    const plan = planOffice(count);
    assert.equal(plan.desks.length, count);
    const perFloor = new Map();
    for (const { x, z, floor } of plan.desks) {
      assert.ok(Math.abs(x) + 1.7 < plan.width / 2 + 0.01 && Math.abs(z) + 1.4 < plan.depth / 2, `${count} agents: desk at ${x}, ${z}`);
      assert.ok(floor >= 0 && floor < plan.floors);
      const floorDesks = perFloor.get(floor) || [];
      for (const other of floorDesks) assert.ok(Math.hypot(other.x - x, other.z - z) >= 3, `${count} agents: desks overlap`);
      floorDesks.push({ x, z });
      perFloor.set(floor, floorDesks);
    }
    if (plan.shape === 'tower') for (const desks of perFloor.values()) assert.ok(desks.length <= DESKS_PER_TOWER_FLOOR);
  }
});

test('bad counts fall back to an empty room', () => {
  for (const bad of [-4, NaN, undefined, 'many']) assert.equal(planOffice(bad).desks.length, 0);
});
