import test from 'node:test';
import assert from 'node:assert/strict';
import { HEADER, RESIZE_GRIP, TAB_SIZE_LIMITS, edgePath, fitCamera, resizeTab, screenBox, zoomAt } from '../src/geometry.mjs';

const source = { x: 10, y: 20, width: 420, height: 300 };
const child = { x: 510, y: 20, width: 420, height: 300 };

test('canvas zoom keeps its anchor point fixed', () => {
  const camera = { x: 18, y: -25, zoom: 1 };
  const point = [source.x + camera.x, source.y + camera.y];
  const box = screenBox(source, zoomAt(camera, .5, ...point));
  assert.deepEqual([box.x, box.y, box.width, box.height], [...point, 210, 150 + HEADER + RESIZE_GRIP]);
});
test('the opener remains the path start when its child crosses to the left', () => {
  const camera = { x: 0, y: 0, zoom: 1 };
  assert.match(edgePath(screenBox(source, camera), screenBox(child, camera)), /^M 432 /);
  assert.match(edgePath(screenBox(source, camera), screenBox({ ...child, x: -510 }, camera)), /^M 8 /);
});
test('fit keeps two nearby tabs inside the board', () => {
  const camera = fitCamera([source, child], 700, 550);
  for (const tab of [source, child]) {
    const r = screenBox(tab, camera);
    assert.ok(r.x > 0 && r.y > 0 && r.x + r.width < 700 && r.y + r.height < 550);
  }
});

test('resize converts pointer movement to canvas units and clamps viewport size', () => {
  assert.deepEqual(resizeTab(source, 40, -20, .5), { width: 500, height: 260 });
  assert.deepEqual(resizeTab(source, -500, 3000, 1), { width: TAB_SIZE_LIMITS.minWidth, height: TAB_SIZE_LIMITS.maxHeight });
});
