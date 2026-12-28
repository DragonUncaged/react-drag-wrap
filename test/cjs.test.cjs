const assert = require('node:assert/strict');
const {test} = require('node:test');

// Asking for the package by its own name goes through the "exports" map, as it does for a user.
test('require() loads the CommonJS build', () => {
  const pkg = require('react-drag-wrap');
  assert.equal(require.resolve('react-drag-wrap'), require.resolve('../dist/cjs/index.js'));
  assert.deepEqual(Object.keys(pkg).sort(), ['Draggable', 'DraggableCore', 'default']);
  assert.equal(pkg.default, pkg.Draggable);
  assert.equal(typeof pkg.DraggableCore, 'function');
});

test('import loads the ES module build', async () => {
  const pkg = await import('react-drag-wrap');
  assert.equal(pkg.default, pkg.Draggable);
  // A separate copy from the one require() gave, which is safe because neither keeps any state.
  assert.notEqual(pkg.Draggable, require('react-drag-wrap').Draggable);
});
