import assert from 'node:assert/strict';
import {afterEach, test} from 'node:test';
import {JSDOM} from 'jsdom';

// react-dom looks for a DOM when it loads, so the globals have to exist before the imports.
const {window} = new JSDOM('<!doctype html><body></body>');
globalThis.window = window;
globalThis.document = window.document;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const {act, createElement: h, Profiler, useState} = await import('react');
const {createRoot} = await import('react-dom/client');
const {default: Draggable, DraggableCore, ...named} = await import('../dist/index.js');

let root;

async function render(element) {
  if (!root) {
    const container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  }
  await act(() => root.render(element));
  return document.body.firstElementChild.firstElementChild;
}

afterEach(async () => {
  await act(() => root?.unmount());
  root = undefined;
  document.body.replaceChildren();
});

// jsdom rewrites the style it is given ("translate(5px,0px)" reads back as "translate(5px)"), so
// compare the numbers of the last translate() instead of the string.
function offset(node) {
  const [x, y = '0'] = node.style.transform.match(/translate\(([^)]*)\)$/)[1].split(',');
  return [parseFloat(x), parseFloat(y)];
}

function pointer(type, target, init) {
  const event = new window.PointerEvent(type, {bubbles: true, cancelable: true, pointerId: 1, ...init});
  return act(() => target.dispatchEvent(event)).then(() => event);
}

const press = (node, x = 0, y = 0, init) => pointer('pointerdown', node, {clientX: x, clientY: y, ...init});
const moveTo = (x, y, init) => pointer('pointermove', document, {clientX: x, clientY: y, ...init});
const release = (x, y, init) => pointer('pointerup', document, {clientX: x, clientY: y, ...init});

async function drag(node, fromX, fromY, toX, toY) {
  await press(node, fromX, fromY);
  await moveTo(toX, toY);
  await release(toX, toY);
}

// Records every callback as [name, data].
function recorder(calls = []) {
  const on = name => (e, data) => void calls.push([name, data]);
  return {calls, onStart: on('start'), onDrag: on('drag'), onStop: on('stop')};
}

// A component that passes nothing on to the DOM, so it cannot be dragged by itself.
const Sealed = () => h('p', {className: 'sealed'}, 'sealed');

test('Draggable is both the default export and a named one', () => {
  assert.equal(named.Draggable, Draggable);
  assert.deepEqual(Object.keys(named), ['Draggable']);
});

test('adds its class and transform to the child, keeping the child\'s own', async () => {
  const node = await render(
    h(Draggable, null, h('div', {className: 'box', style: {color: 'black'}})),
  );
  assert.equal(node.className, 'box react-draggable');
  assert.equal(node.style.color, 'black');
  assert.deepEqual(offset(node), [0, 0]);
  assert.equal(node.style.touchAction, 'none');
});

test('moves with the pointer and reports each step', async () => {
  const {calls, ...handlers} = recorder();
  const node = await render(h(Draggable, handlers, h('div')));

  await press(node, 10, 10);
  assert.equal(node.className, 'react-draggable react-draggable-dragging react-draggable-dragged');
  await moveTo(110, 60);
  assert.deepEqual(offset(node), [100, 50]);
  await moveTo(120, 60);
  await release(120, 60);

  assert.equal(node.className, 'react-draggable react-draggable-dragged');
  assert.deepEqual(offset(node), [110, 50]);
  assert.deepEqual(calls, [
    ['start', {node, x: 0, y: 0, deltaX: 0, deltaY: 0, lastX: 0, lastY: 0}],
    ['drag', {node, x: 100, y: 50, deltaX: 100, deltaY: 50, lastX: 0, lastY: 0}],
    ['drag', {node, x: 110, y: 50, deltaX: 10, deltaY: 0, lastX: 100, lastY: 50}],
    ['stop', {node, x: 110, y: 50, deltaX: 0, deltaY: 0, lastX: 110, lastY: 50}],
  ]);
});

test('keeps its position between drags', async () => {
  const node = await render(h(Draggable, {defaultPosition: {x: 5, y: 5}}, h('div')));
  assert.deepEqual(offset(node), [5, 5]);
  await drag(node, 0, 0, 20, 30);
  await drag(node, 50, 50, 60, 60);
  assert.deepEqual(offset(node), [35, 45]);
});

test('uses custom class names', async () => {
  const node = await render(
    h(
      Draggable,
      {defaultClassName: 'foo', defaultClassNameDragging: 'bar', defaultClassNameDragged: 'baz'},
      h('div'),
    ),
  );
  assert.equal(node.className, 'foo');
  await press(node);
  assert.equal(node.className, 'foo bar baz');
  await release(0, 0);
  assert.equal(node.className, 'foo baz');
});

for (const [axis, expected] of [
  ['x', [100, 0]],
  ['y', [0, 100]],
  ['none', [0, 0]],
]) {
  test(`axis "${axis}" limits movement but not the reported data`, async () => {
    const {calls, ...handlers} = recorder();
    const node = await render(h(Draggable, {axis, ...handlers}, h('div')));
    await drag(node, 0, 0, 100, 100);
    assert.deepEqual(offset(node), expected);
    assert.equal(calls[1][1].x, 100);
    assert.equal(calls[1][1].y, 100);
  });
}

test('handle limits where a drag can start', async () => {
  const {calls, ...handlers} = recorder();
  const node = await render(
    h(
      Draggable,
      {handle: '.handle', ...handlers},
      h('div', null, h('div', {className: 'handle'}, h('span')), h('div', {className: 'content'})),
    ),
  );
  await press(node.querySelector('.content'));
  await release(0, 0);
  assert.equal(calls.length, 0);
  await press(node.querySelector('.handle span'));
  assert.equal(calls.length, 1);
});

test('a handle outside the draggable does not count', async () => {
  const {calls, ...handlers} = recorder();
  const outer = await render(
    h('section', {className: 'handle'}, h(Draggable, {handle: '.handle', ...handlers}, h('div'))),
  );
  await press(outer.firstElementChild);
  assert.equal(calls.length, 0);
});

test('cancel blocks a drag from starting', async () => {
  const {calls, ...handlers} = recorder();
  const node = await render(
    h(
      Draggable,
      {cancel: '.cancel', ...handlers},
      h('div', null, h('div', {className: 'cancel'}, h('span')), h('div', {className: 'content'})),
    ),
  );
  await press(node.querySelector('.cancel span'));
  await release(0, 0);
  assert.equal(calls.length, 0);
  await press(node.querySelector('.content'));
  assert.equal(calls.length, 1);
});

test('disabled stops dragging but still reports the press', async () => {
  const {calls, ...handlers} = recorder();
  let pressed = 0;
  const node = await render(
    h(Draggable, {disabled: true, onMouseDown: () => pressed++, ...handlers}, h('div')),
  );
  await drag(node, 0, 0, 100, 100);
  assert.equal(calls.length, 0);
  assert.equal(pressed, 1);
  assert.deepEqual(offset(node), [0, 0]);
  assert.equal(node.style.touchAction, '');
});

test('allowMobileScroll leaves touch-action alone', async () => {
  const node = await render(h(Draggable, {allowMobileScroll: true}, h('div')));
  assert.equal(node.style.touchAction, '');
});

test('only the primary button drags unless allowAnyClick is set', async () => {
  const {calls, ...handlers} = recorder();
  const node = await render(h(Draggable, handlers, h('div')));
  await press(node, 0, 0, {button: 2});
  assert.equal(calls.length, 0);

  await render(h(Draggable, {allowAnyClick: true, ...handlers}, h('div')));
  await press(node, 0, 0, {button: 2});
  assert.equal(calls.length, 1);
});

test('Ctrl+click is a secondary click on Apple systems only', async () => {
  const {calls, ...handlers} = recorder();
  const node = await render(h(Draggable, handlers, h('div')));
  const real = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const as = userAgent => Object.defineProperty(globalThis, 'navigator', {value: {userAgent}, configurable: true});
  try {
    as('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15');
    await press(node, 0, 0, {ctrlKey: true});
    assert.equal(calls.length, 0);

    as('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36');
    await press(node, 0, 0, {ctrlKey: true});
    assert.equal(calls.length, 1);
    await release(0, 0);

    as('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15');
    await render(h(Draggable, {allowAnyClick: true, ...handlers}, h('div')));
    await press(node, 0, 0, {ctrlKey: true});
    assert.equal(calls.length, 3);
  } finally {
    Object.defineProperty(globalThis, 'navigator', real);
  }
});

test('the child keeps its own onPointerDown', async () => {
  let own = 0;
  const {calls, ...handlers} = recorder();
  const node = await render(h(Draggable, handlers, h('div', {onPointerDown: () => own++})));
  await press(node);
  assert.equal(own, 1);
  assert.equal(calls.length, 1);
});

test('onStart returning false cancels the drag', async () => {
  const stops = [];
  const node = await render(
    h(Draggable, {onStart: () => false, onStop: () => stops.push(1)}, h('div')),
  );
  await drag(node, 0, 0, 100, 100);
  assert.equal(node.className, 'react-draggable');
  assert.deepEqual(offset(node), [0, 0]);
  assert.equal(stops.length, 0);
});

test('onDrag returning false ends the drag where it was', async () => {
  const stops = [];
  const node = await render(
    h(Draggable, {onDrag: () => false, onStop: (e, data) => stops.push(data)}, h('div')),
  );
  await press(node);
  assert.equal(stops.length, 0);
  await moveTo(10, 10);
  assert.equal(stops.length, 1);
  assert.equal(stops[0].x, 0);
  assert.equal(stops[0].y, 0);
  assert.deepEqual(offset(node), [0, 0]);
  assert.equal(node.className, 'react-draggable react-draggable-dragged');

  await moveTo(50, 50);
  await release(50, 50);
  assert.equal(stops.length, 1);
});

test('scale divides the reported movement', async () => {
  const {calls, ...handlers} = recorder();
  const node = await render(h(Draggable, {scale: 2, ...handlers}, h('div')));
  await drag(node, 0, 0, 100, 100);
  assert.deepEqual(calls[1][1], {node, x: 50, y: 50, deltaX: 50, deltaY: 50, lastX: 0, lastY: 0});
  assert.deepEqual(offset(node), [50, 50]);
});

test('grid snaps movement', async () => {
  const {calls, ...handlers} = recorder();
  const node = await render(h(Draggable, {grid: [25, 25], ...handlers}, h('div')));
  await press(node);
  await moveTo(10, 10);
  assert.equal(calls.length, 1, 'a move smaller than half a step is skipped');
  await moveTo(40, 60);
  assert.deepEqual(offset(node), [50, 50]);
  await release(40, 60);
  assert.deepEqual(offset(node), [50, 50]);
});

test('bounds clip the position and absorb the overshoot', async () => {
  const {calls, ...handlers} = recorder();
  const node = await render(
    h(Draggable, {bounds: {left: -10, top: -10, right: 100, bottom: 100}, ...handlers}, h('div')),
  );
  await press(node);
  await moveTo(150, 50);
  assert.deepEqual(offset(node), [100, 50]);
  assert.equal(calls[1][1].x, 100);
  assert.equal(calls[1][1].deltaX, 100);

  // The pointer is 50px past the right bound, so the first 50px back do nothing.
  await moveTo(120, 50);
  assert.deepEqual(offset(node), [100, 50]);
  await moveTo(90, 50);
  assert.deepEqual(offset(node), [90, 50]);
  await moveTo(-500, -500);
  assert.deepEqual(offset(node), [-10, -10]);
});

test('bounds given as a selector must match an element', async () => {
  const node = await render(h(Draggable, {bounds: '.missing'}, h('div')));
  await press(node);
  const event = new window.PointerEvent('pointermove', {bubbles: true, pointerId: 1, clientX: 5, clientY: 5});
  // jsdom reports the error an event listener throws on the window instead of rethrowing it.
  let thrown;
  window.addEventListener('error', e => { e.preventDefault(); thrown = e.error; }, {once: true});
  document.dispatchEvent(event);
  assert.match(String(thrown), /Bounds selector "\.missing" could not find an element/);
});

test('positionOffset comes before the drag position', async () => {
  const node = await render(h(Draggable, {positionOffset: {x: '10%', y: 20}}, h('div')));
  assert.match(node.style.transform, /^translate\(10%, 20px\) ?translate\(/);
  assert.deepEqual(offset(node), [0, 0]);
  await drag(node, 0, 0, 100, 100);
  assert.match(node.style.transform, /^translate\(10%, 20px\) ?translate\(/);
  assert.deepEqual(offset(node), [100, 100]);
});

test('a controlled position returns to its prop when the parent does not move it', async () => {
  const stops = [];
  const node = await render(
    h(Draggable, {position: {x: 10, y: 10}, onStop: (e, data) => stops.push(data)}, h('div')),
  );
  assert.deepEqual(offset(node), [10, 10]);
  await press(node);
  await moveTo(100, 100);
  assert.deepEqual(offset(node), [110, 110]);
  await release(100, 100);
  assert.deepEqual(offset(node), [10, 10]);
  assert.equal(stops[0].x, 110);

  await render(h(Draggable, {position: {x: 30, y: 40}}, h('div')));
  assert.deepEqual(offset(node), [30, 40]);
});

test('a controlled position follows a parent that updates it while dragging', async () => {
  function App() {
    const [position, setPosition] = useState({x: 0, y: 0});
    // The parent keeps x at 60 or less.
    const onDrag = (e, data) => setPosition({x: Math.min(data.x, 60), y: data.y});
    return h(Draggable, {position, onDrag}, h('div'));
  }
  const node = await render(h(App));
  await press(node);
  await moveTo(100, 20);
  assert.deepEqual(offset(node), [60, 20]);
  await moveTo(110, 30);
  assert.deepEqual(offset(node), [60, 30]);
  await release(110, 30);
  assert.deepEqual(offset(node), [60, 30]);
});

// Counts the times React commits anything inside it.
function counted(element) {
  const count = {commits: 0};
  return [count, h(Profiler, {id: 'count', onRender: () => count.commits++}, element)];
}

test('an uncontrolled drag moves the element without rendering', async () => {
  const [count, element] = counted(h(Draggable, {bounds: {right: 80}}, h(Sealed)));
  const node = await render(element);
  await press(node);
  const before = count.commits;

  // No act() here: the element has to be in place by the time the event has been dispatched.
  for (const x of [10, 50, 200]) {
    document.dispatchEvent(new window.PointerEvent('pointermove', {pointerId: 1, clientX: x, clientY: x}));
  }
  assert.deepEqual(offset(node), [80, 200]);
  assert.equal(count.commits, before);

  await release(200, 200);
  assert.deepEqual(offset(node), [80, 200]);
  assert.equal(node.className, 'react-draggable react-draggable-dragged');

  // The position React knows about and the one on the element still agree.
  await drag(node, 0, 0, -80, -200);
  assert.deepEqual(offset(node), [0, 0]);
});

test('a render in the middle of a drag leaves the element under the pointer', async () => {
  let setLabel;
  function App() {
    const [label, set] = useState('a');
    setLabel = set;
    return h(Draggable, {className: label}, h('div'));
  }
  const node = await render(h(App));
  await press(node);
  await moveTo(40, 30);
  await act(() => setLabel('b'));
  assert.equal(node.className, 'b react-draggable react-draggable-dragging react-draggable-dragged');
  assert.deepEqual(offset(node), [40, 30]);
  await moveTo(50, 30);
  await release(50, 30);
  assert.deepEqual(offset(node), [50, 30]);
  await act(() => setLabel('c'));
  assert.deepEqual(offset(node), [50, 30]);
});

test('a controlled drag renders each step', async () => {
  const [count, element] = counted(h(Draggable, {position: {x: 0, y: 0}}, h('div')));
  const node = await render(element);
  await press(node);
  const before = count.commits;
  await moveTo(10, 10);
  await moveTo(20, 20);
  assert.equal(count.commits, before + 2);
  assert.deepEqual(offset(node), [20, 20]);
});

test('renders each step when the dragged node does not carry the style', async () => {
  // The style lands on the outer div, but the press is reported from the button.
  const Split = ({className, style, onPointerDown}) =>
    h('div', {className, style}, h('button', {onPointerDown}));
  const node = await render(h(Draggable, {wrap: false}, h(Split)));
  await press(node.firstElementChild);
  await moveTo(30, 20);
  assert.deepEqual(offset(node), [30, 20]);
  assert.equal(node.firstElementChild.style.transform, '');
});

test('ignores other pointers and ends on pointercancel', async () => {
  const {calls, ...handlers} = recorder();
  const node = await render(h(Draggable, handlers, h('div')));
  await press(node);
  await moveTo(50, 50, {pointerId: 2});
  await release(50, 50, {pointerId: 2});
  assert.equal(calls.length, 1);

  await moveTo(20, 20);
  await pointer('pointercancel', document);
  assert.deepEqual(calls.map(c => c[0]), ['start', 'drag', 'stop']);
  assert.equal(calls[2][1].x, 20, 'a cancelled drag stops at its last position');
  assert.equal(node.className, 'react-draggable react-draggable-dragged');

  await moveTo(90, 90);
  assert.equal(calls.length, 3);
});

test('blocks text selection only while dragging', async () => {
  const select = () => !document.dispatchEvent(new window.Event('selectstart', {cancelable: true}));
  const node = await render(h(Draggable, null, h('div')));
  assert.equal(select(), false);
  await press(node);
  assert.equal(select(), true);
  await release(0, 0);
  assert.equal(select(), false);

  await render(h(Draggable, {enableUserSelectHack: false}, h('div')));
  await press(node);
  assert.equal(select(), false);
});

test('stops the browser\'s own drag and drop only while dragging', async () => {
  // An image, a link and selected text all start one when they are pressed and moved.
  const native = () => !document.dispatchEvent(new window.Event('dragstart', {cancelable: true}));
  const node = await render(h(Draggable, {enableUserSelectHack: false}, h('div')));
  assert.equal(native(), false);
  await press(node);
  assert.equal(native(), true);
  await release(0, 0);
  assert.equal(native(), false);
});

test('the release that ends a drag does not click, a press that stays put does', async t => {
  // jsdom cannot make the trusted click a browser sends after a release, so this watches for the
  // listener that drops it. The browser tests check the click itself.
  const added = [];
  const removed = [];
  const watch = (name, list) => {
    const original = document[name];
    t.mock.method(document, name, function (type, listener, ...rest) {
      if (type === 'click') list.push(listener);
      return original.call(this, type, listener, ...rest);
    });
  };
  watch('addEventListener', added);
  watch('removeEventListener', removed);
  const tick = () => new Promise(resolve => setTimeout(resolve));
  const node = await render(h(Draggable, null, h('a', {href: '#there'})));

  // A hand is never perfectly still, so a few pixels of movement are still a click.
  await drag(node, 0, 0, 3, 0);
  assert.equal(added.length, 0);

  // Going far and coming back is a drag.
  await press(node);
  await moveTo(4, 0);
  await moveTo(0, 0);
  await release(0, 0);
  assert.equal(added.length, 1);

  const sent = trusted => {
    const calls = [];
    added[0]({isTrusted: trusted, preventDefault: () => calls.push('default'), stopPropagation: () => calls.push('spread')});
    return calls;
  };
  assert.deepEqual(sent(true), ['default', 'spread']);
  assert.deepEqual(sent(false), [], 'a click that a script dispatches goes through');

  // Only the click that comes with the release is dropped.
  assert.equal(removed.length, 0);
  await tick();
  assert.deepEqual(removed, added);

  // A cancelled drag has no release, so no click follows it.
  await press(node);
  await moveTo(50, 0);
  await pointer('pointercancel', document);
  assert.equal(added.length, 1);
});

test('stops listening when unmounted in the middle of a drag', async () => {
  const {calls, ...handlers} = recorder();
  const node = await render(h(Draggable, handlers, h('div')));
  await press(node);
  await act(() => root.render(null));
  await moveTo(50, 50);
  await release(50, 50);
  assert.deepEqual(calls.map(c => c[0]), ['start']);
});

test('can be unmounted from its own onStop', async () => {
  function App() {
    const [visible, setVisible] = useState(true);
    return h('div', null, visible && h(Draggable, {onStop: () => setVisible(false)}, h('p')));
  }
  const outer = await render(h(App));
  await drag(outer.firstElementChild, 0, 0, 100, 100);
  assert.equal(outer.childElementCount, 0);
});

test('nodeRef names the node when the handler is on another element', async () => {
  const {calls, ...handlers} = recorder();
  const nodeRef = {current: null};
  // The pointer handler lands on the inner button, but the outer div is what should be reported.
  const Card = ({onPointerDown, ...rest}) =>
    h('div', {...rest, ref: nodeRef}, h('button', {onPointerDown}));
  const node = await render(h(Draggable, {nodeRef, wrap: false, ...handlers}, h(Card)));
  await press(node.querySelector('button'));
  assert.equal(calls[0][1].node, node);
});

test('wraps a component in a div and drags that', async () => {
  const {calls, ...handlers} = recorder();
  const node = await render(h(Draggable, handlers, h(Sealed)));
  assert.equal(node.tagName, 'DIV');
  assert.equal(node.className, 'react-draggable');
  assert.equal(node.style.width, 'fit-content');
  assert.equal(node.style.touchAction, 'none');
  assert.equal(node.firstElementChild.className, 'sealed');

  await drag(node.firstElementChild, 0, 0, 40, 30);
  assert.deepEqual(offset(node), [40, 30]);
  assert.equal(node.firstElementChild.style.transform, '');
  assert.equal(calls[0][1].node, node);
});

test('wraps text and several children', async () => {
  const text = await render(h(Draggable, null, 'just text'));
  assert.equal(text.tagName, 'DIV');
  assert.equal(text.textContent, 'just text');
  await drag(text, 0, 0, 10, 10);
  assert.deepEqual(offset(text), [10, 10]);

  const many = await render(h(Draggable, {key: 'many'}, h('b'), h('i')));
  assert.equal(many.tagName, 'DIV');
  assert.equal(many.childElementCount, 2);
});

test('wrap chooses the wrapper, or turns it off', async () => {
  const span = await render(h(Draggable, {key: 1, wrap: 'span'}, h(Sealed)));
  assert.equal(span.tagName, 'SPAN');

  const forced = await render(h(Draggable, {key: 2, wrap: true}, h('p')));
  assert.equal(forced.tagName, 'DIV');
  assert.equal(forced.firstElementChild.tagName, 'P');
  assert.equal(forced.firstElementChild.className, '');

  // With the wrapper off, a component that passes its props on is dragged directly.
  const Open = props => h('section', props);
  const open = await render(h(Draggable, {key: 3, wrap: false}, h(Open)));
  assert.equal(open.tagName, 'SECTION');
  await drag(open, 0, 0, 5, 5);
  assert.deepEqual(offset(open), [5, 5]);
});

test('className and style go on the dragged element', async () => {
  const props = {className: 'mine', style: {position: 'absolute', transform: 'none'}};
  const wrapper = await render(h(Draggable, {key: 1, ...props}, h(Sealed)));
  assert.equal(wrapper.className, 'mine react-draggable');
  assert.equal(wrapper.style.position, 'absolute');
  assert.deepEqual(offset(wrapper), [0, 0]);

  const direct = await render(
    h(Draggable, {key: 2, ...props}, h('div', {className: 'box', style: {color: 'black', position: 'fixed'}})),
  );
  assert.equal(direct.className, 'box mine react-draggable');
  assert.equal(direct.style.color, 'black');
  assert.equal(direct.style.position, 'absolute');
  assert.deepEqual(offset(direct), [0, 0]);
});

test('a style of the wrapper can replace its default width', async () => {
  const node = await render(h(Draggable, {style: {width: '100%'}}, h(Sealed)));
  assert.equal(node.style.width, '100%');
});

test('DraggableCore reports positions without moving the child', async () => {
  const {calls, ...handlers} = recorder();
  const node = await render(h(DraggableCore, handlers, h('div')));
  await drag(node, 10, 20, 110, 70);
  assert.equal(node.getAttribute('class'), null);
  assert.equal(node.style.transform, '');
  assert.deepEqual(calls, [
    ['start', {node, x: 10, y: 20, deltaX: 0, deltaY: 0, lastX: 10, lastY: 20}],
    ['drag', {node, x: 110, y: 70, deltaX: 100, deltaY: 50, lastX: 10, lastY: 20}],
    ['stop', {node, x: 110, y: 70, deltaX: 0, deltaY: 0, lastX: 110, lastY: 70}],
  ]);
});

test('DraggableCore snaps to its grid and applies its scale', async () => {
  const {calls, ...handlers} = recorder();
  const node = await render(h(DraggableCore, {grid: [9, 16], ...handlers}, h('div')));
  await drag(node, 0, 0, 100, 100);
  assert.deepEqual(calls[1][1], {node, x: 99, y: 96, deltaX: 99, deltaY: 96, lastX: 0, lastY: 0});
  assert.deepEqual(calls[2][1], {node, x: 99, y: 96, deltaX: 0, deltaY: 0, lastX: 99, lastY: 96});

  calls.length = 0;
  await render(h(DraggableCore, {scale: 0.5, ...handlers}, h('div')));
  await drag(node, 0, 0, 100, 100);
  assert.equal(calls[1][1].x, 200);
  assert.equal(calls[1][1].deltaY, 200);
});

test('DraggableCore wraps a component too, without moving it', async () => {
  const {calls, ...handlers} = recorder();
  const node = await render(h(DraggableCore, {className: 'grip', ...handlers}, h(Sealed)));
  assert.equal(node.tagName, 'DIV');
  assert.equal(node.className, 'grip');
  await drag(node.firstElementChild, 0, 0, 30, 30);
  assert.equal(node.style.transform, '');
  assert.deepEqual(calls.map(c => c[0]), ['start', 'drag', 'stop']);
  assert.equal(calls[1][1].node, node);
});

test('without a wrapper it needs exactly one child', async () => {
  const errors = [];
  const original = console.error;
  console.error = (...args) => errors.push(args);
  try {
    await assert.rejects(render(h(Draggable, {wrap: false}, h('div'), h('div'))));
    root = undefined;
    await assert.rejects(render(h(Draggable, {wrap: false})));
    root = undefined;
  } finally {
    console.error = original;
  }
});
