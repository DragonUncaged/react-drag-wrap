// Drags the built library with real input in Chromium, Firefox and WebKit.
import assert from 'node:assert/strict';
import {after, before, describe, test} from 'node:test';
import {build} from 'esbuild';
import {chromium, firefox, webkit} from 'playwright';

const html = `<!doctype html>
<style>
  body { margin: 20px; font: 16px sans-serif; }
  .card { margin: 0; padding: 12px; width: 140px; background: #dbeafe; }
  .card img, .card a { display: block; }
  .area { position: relative; width: 400px; height: 200px; padding: 10px; background: #f1f5f9; }
  /* Keeps a dropped element above whatever it lands on, so the next press reaches it. */
  .react-draggable { position: relative; z-index: 1; }
  .tall { height: 2000px; }
</style>
<div id="root"></div>`;

const app = `
  import {createElement as h, useState} from 'react';
  import {createRoot} from 'react-dom/client';
  import Draggable from '../dist/index.js';

  // Passes nothing on to the DOM, so it is draggable only because it gets wrapped.
  const Card = ({label}) => h('p', {className: 'card'}, label);
  const Dot = () => h('circle', {cx: 30, cy: 30, r: 20});

  // The kind of content a browser likes to drag by itself, and a button that counts its clicks.
  const picture = 'data:image/svg+xml,' + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="60"><rect width="120" height="60" fill="teal"/></svg>');
  function Media() {
    const [clicks, setClicks] = useState(0);
    return h('div', {className: 'card'},
      h('img', {src: picture, width: 120, height: 60, alt: ''}),
      h('a', {href: '#followed'}, 'A link'),
      h('button', {onClick: () => setClicks(clicks + 1)}, 'Clicks: ' + clicks));
  }

  createRoot(document.getElementById('root')).render(
    h('div', null,
      h(Draggable, {className: 'free'}, h(Card, {label: 'Any component'})),
      h('p', {className: 'text'}, 'Some text that a careless drag could select.'),
      h('div', {className: 'area'},
        h(Draggable, {className: 'bounded', bounds: 'parent'}, h(Card, {label: 'Bounded'}))),
      h(Draggable, {className: 'handled', handle: '.grip'},
        h('div', {className: 'card'}, h('b', {className: 'grip'}, 'Grip'), h('span', null, ' body'))),
      h(Draggable, {className: 'media'}, h(Media)),
      h('svg', {width: 300, height: 120}, h(Draggable, {className: 'vector', wrap: 'g'}, h(Dot))),
      h('div', {className: 'tall'}),
      h(Draggable, {className: 'low'}, h(Card, {label: 'Far down the page'})),
    ),
  );
`;

const bundle = await build({
  stdin: {contents: app, resolveDir: import.meta.dirname},
  bundle: true,
  write: false,
  define: {'process.env.NODE_ENV': '"development"'},
});
const script = bundle.outputFiles[0].text;

async function open(browser, options) {
  const context = await browser.newContext({viewport: {width: 900, height: 700}, ...options});
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error));
  await page.setContent(html);
  await page.addScriptTag({content: script});
  await page.waitForFunction(() => document.querySelector('.low') && document.querySelector('img').complete);
  return {context, page, errors};
}

const box = (page, selector) =>
  page.$eval(selector, node => {
    const {left, top, right, bottom} = node.getBoundingClientRect();
    return {left, top, right, bottom, className: node.getAttribute('class')};
  });

const near = (actual, expected) =>
  assert.ok(Math.abs(actual - expected) < 0.01, `expected ${expected}, got ${actual}`);

// Presses at (dx, dy) inside the element and moves the mouse by (byX, byY), without releasing.
async function pull(page, selector, byX, byY, dx = 10, dy = 10) {
  const from = await box(page, selector);
  await page.mouse.move(from.left + dx, from.top + dy);
  await page.mouse.down();
  await page.mouse.move(from.left + dx + byX, from.top + dy + byY, {steps: 8});
  return from;
}

for (const engine of [chromium, firefox, webkit]) {
  describe(engine.name(), () => {
    let browser, context, page, errors;

    before(async () => {
      browser = await engine.launch();
      ({context, page, errors} = await open(browser));
    });
    after(() => browser?.close());

    test('a wrapped component follows the mouse and stays where it is dropped', async () => {
      const from = await pull(page, '.free', 120, 80);
      const held = await box(page, '.free');
      near(held.left - from.left, 120);
      near(held.top - from.top, 80);
      assert.equal(held.className, 'free react-draggable react-draggable-dragging react-draggable-dragged');

      await page.mouse.up();
      const dropped = await box(page, '.free');
      near(dropped.left - from.left, 120);
      near(dropped.top - from.top, 80);
      assert.equal(dropped.className, 'free react-draggable react-draggable-dragged');

      // A second drag starts from where the first one ended.
      await pull(page, '.free', -120, -80);
      await page.mouse.up();
      const back = await box(page, '.free');
      near(back.left, from.left);
      near(back.top, from.top);
    });

    test('a drag across text selects nothing', async () => {
      await pull(page, '.free', 300, 60, 40, 20);
      const selected = await page.evaluate(() => String(getSelection()));
      await page.mouse.up();
      await pull(page, '.free', -300, -60, 40, 20);
      await page.mouse.up();
      assert.equal(selected, '');
    });

    test('bounds="parent" stops at the padding of the parent', async () => {
      // The pointer goes well past each edge, but stays inside the window.
      const area = await box(page, '.area');
      await pull(page, '.bounded', 600, 400);
      const far = await box(page, '.bounded');
      near(far.right, area.right - 10);
      near(far.bottom, area.bottom - 10);

      await page.mouse.move(5, 5, {steps: 8});
      await page.mouse.up();
      const home = await box(page, '.bounded');
      near(home.left, area.left + 10);
      near(home.top, area.top + 10);
    });

    test('a handle is the only place a drag starts', async () => {
      const card = await box(page, '.handled');
      await pull(page, '.handled span', 50, 30, 5, 5);
      await page.mouse.up();
      near((await box(page, '.handled')).left, card.left);

      await pull(page, '.grip', 50, 30, 5, 5);
      await page.mouse.up();
      const moved = await box(page, '.handled');
      near(moved.left - card.left, 50);
      near(moved.top - card.top, 30);
    });

    test('an image, a link or selected text inside does not take the drag over', async () => {
      for (const part of ['.media img', '.media a']) {
        const from = await pull(page, part, 200, 40);
        const held = await box(page, part);
        await page.mouse.up();
        near(held.left - from.left, 200);
        near(held.top - from.top, 40);
        await pull(page, part, -200, -40);
        await page.mouse.up();
      }

      await page.evaluate(() => getSelection().selectAllChildren(document.querySelector('.free')));
      const from = await pull(page, '.free', 200, 40, 30, 20);
      const held = await box(page, '.free');
      await page.mouse.up();
      await page.evaluate(() => getSelection().removeAllRanges());
      near(held.left - from.left, 200);
      near(held.top - from.top, 40);
      await pull(page, '.free', -200, -40, 30, 20);
      await page.mouse.up();
    });

    test('the release that ends a drag is not a click, a press that stays put is', async () => {
      const label = () => page.textContent('.media button');
      const hash = () => page.evaluate(() => location.hash);

      await pull(page, '.media button', 60, 30, 8, 8);
      await page.mouse.up();
      assert.equal(await label(), 'Clicks: 0');
      await pull(page, '.media a', -60, -30, 8, 8);
      await page.mouse.up();
      assert.equal(await hash(), '');

      // The very next click counts again, and so does a press that barely moves.
      await page.click('.media button');
      assert.equal(await label(), 'Clicks: 1');
      await pull(page, '.media button', 2, 1, 8, 8);
      await page.mouse.up();
      assert.equal(await label(), 'Clicks: 2');
      await page.click('.media a');
      assert.equal(await hash(), '#followed');
    });

    test('wrap="g" drags a shape inside an svg', async () => {
      const from = await pull(page, '.vector circle', 90, 40, 20, 20);
      await page.mouse.up();
      const moved = await box(page, '.vector circle');
      near(moved.left - from.left, 90);
      near(moved.top - from.top, 40);
      assert.equal(await page.$eval('.vector', node => node.namespaceURI), 'http://www.w3.org/2000/svg');
    });

    test('a drag on a scrolled page moves by the same distance', async () => {
      await page.$eval('.low', node => node.scrollIntoView({block: 'center'}));
      const from = await pull(page, '.low', 150, -60);
      await page.mouse.up();
      const moved = await box(page, '.low');
      near(moved.left - from.left, 150);
      near(moved.top - from.top, -60);
      await page.evaluate(() => scrollTo(0, 0));
    });

    // Only Chromium lets a test send a real touch that moves. The others offer a tap and no more.
    test('a touch drags the element instead of scrolling the page', {skip: engine !== chromium}, async () => {
      const touch = await open(browser, {hasTouch: true});
      const cdp = await touch.context.newCDPSession(touch.page);
      const send = (type, points) => cdp.send('Input.dispatchTouchEvent', {type, touchPoints: points});
      const from = await box(touch.page, '.free');
      const x = from.left + 20;
      const y = from.top + 20;

      await send('touchStart', [{x, y}]);
      for (let step = 1; step <= 8; step++) await send('touchMove', [{x: x + step * 10, y: y + step * 30}]);
      await send('touchEnd', []);

      const moved = await box(touch.page, '.free');
      near(moved.left - from.left, 80);
      near(moved.top - from.top, 240);
      assert.equal(moved.className, 'free react-draggable react-draggable-dragged');
      assert.equal(await touch.page.evaluate(() => scrollY), 0);
      assert.deepEqual(touch.errors, []);
      await touch.context.close();
    });

    test('the page reported no errors', () => {
      assert.deepEqual(errors, []);
    });
  });
}
