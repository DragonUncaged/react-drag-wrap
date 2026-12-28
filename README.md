# react-drag-wrap

Wrap any React component in `<Draggable>` to make it draggable.

![Demo page: cards wrapped in Draggable, one of them in the middle of a drag](docs/screenshot.png)

```jsx
import Draggable from 'react-drag-wrap';

<Draggable>
  <AnyComponent />
</Draggable>
```

## Why use it

- **It works on any component.** You do not forward a ref, spread props or pass a `nodeRef`.
  Components from a UI kit, components you cannot edit, plain text and several children all
  work, because `<Draggable>` gives them an element of its own when they need one.
- **It is small.** About 2.3 KB minified and gzipped, in one source file with no dependencies.
- **One wrapper covers mouse, touch and pen**, through Pointer Events.
- **What is inside keeps working.** Buttons and links still click, and a drag never ends by
  clicking the thing it started on. An image, a link or selected text inside the component does
  not take the drag over. See [Clicks, images and links](#clicks-images-and-links).
- **It has the controls real interfaces need:** bounds, a grid, a drag handle, areas that never
  drag, a single axis, a controlled position, and zoomed surfaces.
- **The props are the ones react-draggable uses**, so code and CSS written for it carry over.
- **TypeScript types are included**, and it runs on React 16.8 or newer (built and tested on
  React 19).
- **It loads with `import` and with `require`**, so it also works under Jest.
- **It is tested with real mouse input** in Chromium, Firefox and WebKit, the engine Safari
  uses. See [Browsers](#browsers).

## Use cases

- **Floating panels, tool palettes and movable dialogs.** Drag by the title bar with `handle`,
  and keep the panel on screen with `bounds`.
- **Sticky notes and cards on a board or canvas.** Snap them with `grid`, and pass `scale` when
  the canvas is zoomed.
- **Dashboards people arrange themselves.** Read the position in `onStop` and save it, then
  restore it with `defaultPosition` or `position`.
- **Small floating things:** a picture-in-picture video, a chat bubble, a help button.
- **Sliders, splitters and knobs.** Lock movement with `axis` and limit it with `bounds`.
- **Markers and overlays in an image or diagram editor,** including SVG nodes with `wrap="g"`.
- **Your own drag behaviour,** such as resize handles, built on `<DraggableCore>`.

A floating panel that drags by its title bar and stays inside its parent:

```jsx
<Draggable handle=".panel-title" bounds="parent" style={{position: 'absolute', top: 16, left: 16}}>
  <SettingsPanel />
</Draggable>
```

A note that snaps to a grid and remembers where it was left:

```jsx
<Draggable grid={[20, 20]} defaultPosition={saved} onStop={(e, {x, y}) => save({x, y})}>
  <Note text={text} />
</Draggable>
```

This is a slimmed-down rewrite of [react-draggable](https://github.com/react-grid-layout/react-draggable)
4.5.0 by Matt Zabriskie and Samuel Reed. It takes the same props and adds the wrapper.
[What changed](#what-changed-from-react-draggable-4) lists the differences in behaviour, and
[Alternatives](#alternatives) compares it with other libraries.

## Install

The package lives in a private GitHub repository, not on npm. With access to the repository:

```bash
npm install github:DragonUncaged/react-drag-wrap
```

npm builds the package as it installs it. It ships as an ES module and as CommonJS:

```js
import Draggable, {DraggableCore} from 'react-drag-wrap';
import {Draggable} from 'react-drag-wrap'; // the same component, by name

const {Draggable, DraggableCore} = require('react-drag-wrap');
```

## `<Draggable>`

`<Draggable>` moves what is inside it with a CSS transform. What it moves depends on the children:

- **A DOM element**, such as `<div>` or `<img>`, is moved as it is. No element is added.
- **Anything else** is put in a `<div>`, and the `<div>` is moved. This covers your own
  components, text, and several children. The component does not have to accept any props.

```jsx
// Moved directly
<Draggable>
  <div className="note">Drag me</div>
</Draggable>

// Wrapped in a <div>, which is what moves
<Draggable handle=".title" bounds="parent" grid={[20, 20]} onStop={(e, data) => save(data.x, data.y)}>
  <Chart data={data} />
</Draggable>
```

### The wrapper

The wrapper `<div>` has `width: fit-content`, so it is the size of what it holds. `className` and
`style` on `<Draggable>` go on the element that moves, which is how you position or size it:

```jsx
<Draggable className="floating" style={{position: 'absolute', top: 20, left: 20}}>
  <Chart data={data} />
</Draggable>
```

The `wrap` prop changes the default:

| `wrap` | Result |
| --- | --- |
| not set | A DOM element is moved as it is. Anything else is wrapped in a `<div>`. |
| `true` | Always wrap in a `<div>`. |
| a tag name, such as `'li'` or `'span'` | Always wrap in that element. |
| `false` | Never wrap. The child must be one element that passes `className`, `style` and `onPointerDown` on to a DOM element. |

Things to know about the wrapper:

- **It is a real element in your layout.** In a flex or grid container the wrapper is the item,
  not your component. If your component positions itself, for example with `position: absolute`,
  put that on `<Draggable>` with `style` or `className`.
- **Inline elements do not move.** A transform has no effect on an inline element such as
  `<span>`, so add `style={{display: 'inline-block'}}` when you wrap in one.
- **Inside `<svg>`, use `wrap="g"`** for your own components. SVG elements such as `<rect>` are
  moved as they are.
- **To skip the wrapper for a component**, set `wrap={false}` and spread the props:
  `const Card = props => <div {...props}>…</div>`.
- **A moved element can land behind its neighbours**, where the next press does not reach it.
  Raise it with CSS: `.react-draggable-dragged { position: relative; z-index: 1; }`.

A transform already set on the element that moves is replaced.

### Props

| Prop | Type | Default | What it does |
| --- | --- | --- | --- |
| `wrap` | `boolean` or a tag name | not set | Whether to wrap the children in an element. See [The wrapper](#the-wrapper). |
| `className` | `string` | none | Extra class for the element that moves. |
| `style` | style object | none | Extra style for the element that moves. |
| `axis` | `'both' \| 'x' \| 'y' \| 'none'` | `'both'` | Axis the element can move on. Callbacks still report both. |
| `bounds` | `'parent'`, a selector, or `{left, top, right, bottom}` | none | Limits of movement. The object form is in px relative to the starting position. |
| `handle` | selector | none | Only these areas start a drag. |
| `cancel` | selector | none | These areas never start a drag. |
| `grid` | `[number, number]` | none | Snap movement to steps of x and y. |
| `scale` | `number` | `1` | Scale of the surface the element sits on, when a parent is zoomed with a transform. |
| `defaultPosition` | `{x, y}` | `{x: 0, y: 0}` | Starting position. |
| `position` | `{x, y}` | none | Controlled position. See [Controlled position](#controlled-position). |
| `positionOffset` | `{x, y}`, numbers or strings like `'50%'` | none | Fixed offset applied before the drag position. Not included in callback data. |
| `disabled` | `boolean` | `false` | Turns dragging off. |
| `allowAnyClick` | `boolean` | `false` | Drag with any mouse button, not only the primary one. Ctrl+click on a Mac counts as a secondary button, because it opens the context menu. |
| `allowMobileScroll` | `boolean` | `false` | Do not set `touch-action: none` on the element. See [Touch](#touch). |
| `enableUserSelectHack` | `boolean` | `true` | Block text selection while dragging. |
| `offsetParent` | `HTMLElement` | the element's offset parent | Element that pointer positions are measured from. |
| `nodeRef` | ref object | none | The element to drag, if it is not the one that receives `onPointerDown`. |
| `defaultClassName` | `string` | `'react-draggable'` | Class always on the element. |
| `defaultClassNameDragging` | `string` | `'react-draggable-dragging'` | Class on the element during a drag. |
| `defaultClassNameDragged` | `string` | `'react-draggable-dragged'` | Class on the element once it has been dragged. |
| `onStart` | `(e, data) => void \| false` | none | A drag is starting. Return `false` to cancel it. |
| `onDrag` | `(e, data) => void \| false` | none | The element is moving. Return `false` to end the drag. |
| `onStop` | `(e, data) => void` | none | The drag ended. |
| `onMouseDown` | `(e) => void` | none | Any pointer press on the element, even when `disabled` or outside `handle`. |

Callbacks receive the pointer event and this data:

```ts
type DraggableData = {
  node: HTMLElement;              // the element that moves
  x: number; y: number;           // position
  deltaX: number; deltaY: number; // change since the last event
  lastX: number; lastY: number;   // lastX + deltaX === x
};
```

### Controlled position

With `position` set, the element sits where the prop says. The user can still drag it, so update
`position` from `onDrag` or `onStop`. If you don't, it returns to `position` when the drag ends.

```jsx
const [position, setPosition] = useState({x: 0, y: 0});

<Draggable position={position} onDrag={(e, {x, y}) => setPosition({x, y})}>
  <Chart data={data} />
</Draggable>
```

### Clicks, images and links

A press and a drag are told apart by distance. If the pointer moves 3px or less, releasing it is
a normal click: buttons, links and your own `onClick` handlers inside the component run. If it
moves further, the release is the end of a drag and the click that the browser sends with it is
dropped, so dragging a card by its button does not press the button.

Browsers have their own drag and drop for images, links and selected text. `<Draggable>` cancels
it while a drag is in progress, so a card can be dragged by its picture.

To keep part of the component out of dragging altogether, such as a text field or a slider, name
it in `cancel`.

### Touch

A touch drag only works if the browser does not start scrolling, so `<Draggable>` sets
`touch-action: none` on the element that moves. Taps on buttons and links inside it still work.

The style covers the whole element. With a `handle`, a swipe on the rest of the element neither
drags nor scrolls the page. To let it scroll, set `allowMobileScroll` and put the style on the
handle yourself:

```css
.title { touch-action: none; }
```

## `<DraggableCore>`

`<DraggableCore>` reports drags without moving anything and keeps no position. Use it to build
your own behaviour, such as resizing.

```jsx
import {DraggableCore} from 'react-drag-wrap';

<DraggableCore onDrag={(e, data) => resize(data.deltaX, data.deltaY)}>
  <div className="resize-handle" />
</DraggableCore>
```

It wraps its children by the same rules as `<Draggable>`. It takes `wrap`, `className`, `style`,
`allowAnyClick`, `allowMobileScroll`, `cancel`, `disabled`, `enableUserSelectHack`, `grid`,
`handle`, `nodeRef`, `offsetParent`, `scale`, `onStart`, `onDrag`, `onStop` and `onMouseDown`.
Its `x` and `y` are the pointer position relative to the offset parent.

## Browsers

The package needs Pointer Events, which every current browser has.

The browser tests in `browser-tests/` drag with real mouse input in Chromium, Firefox and WebKit,
the engine Safari uses. They cover wrapped components, bounds, handles, SVG, a scrolled page,
images, links, selected text and the click after a drag. A real touch drag is tested in Chromium
only, because the other two cannot be sent one. Safari itself and physical phones have not been
tested.

## Alternatives

Other open-source libraries drag things in React. Pick by what you need:

| Library | Size | Wraps any component | Good to know |
| --- | --- | --- | --- |
| react-drag-wrap 1.0.0 | 2.3 KB | Yes, by itself | This package. |
| [react-draggable](https://github.com/react-grid-layout/react-draggable) 5.0.0 | 4.7 KB | No. The component must forward a ref and its props. | The most used. Has no dependencies since 5.0.0. Ships CommonJS and ES modules. |
| [@neodrag/react](https://github.com/PuruVJ/neodrag) 2.3.1 | 2.6 KB | No. A hook that needs a ref on a DOM element. | Use it if you prefer a hook to a wrapper. |
| [react-rnd](https://github.com/bokuweb/react-rnd) 10.5.6 | 14.2 KB | Yes | Also resizes. |
| [drag-react](https://github.com/haikelfazzani/drag-react) 1.1.1 | 0.8 KB | Yes | No bounds, grid, handle or axis. Last released in 2022. |

Sizes are minified and gzipped with React left out, measured with esbuild on 29 December 2026.

react-draggable 5.0.0 went through the same browser checks on React 19, in Playwright's Chromium
161, Firefox 162 and WebKit 27.2. It needed a `nodeRef` to drag at all. A drag that started on a
button ended by clicking it in Chromium and WebKit, and a drag by an image stopped after 25px in
Firefox.

For dragging items between lists, sorting, or dropping onto targets, use a drag-and-drop
library such as [dnd-kit](https://github.com/clauderic/dnd-kit). This package only moves an
element around.

## What changed from react-draggable 4

- **Any children can be dragged.** A component that does not pass its props on, text, and
  several children are wrapped in an element. react-draggable needed a single child that passed
  `className`, `style` and its event handlers to the DOM.
- **`className` and `style` on `<Draggable>` are applied to the element that moves.**
  react-draggable threw an error for them.
- **ES module and CommonJS builds, no UMD.** `Draggable` is the default export and also a named
  one. `require('react-drag-wrap')` returns `{Draggable, DraggableCore, default}`, not the
  component itself.
- **The click that comes with the end of a drag is dropped**, once the pointer has moved more
  than 3px. react-draggable let it through.
- **The browser's own drag and drop is cancelled during a drag**, so an image, a link or selected
  text inside the element does not take over.
- **An uncontrolled drag does not render.** The transform is written to the element as each
  pointer event arrives, and React renders again when the drag starts and ends. A drag with
  `position` set renders every step, because the parent decides where the element goes.
- **Ctrl+click on an Apple system does not start a drag**, unless `allowAnyClick` is set.
- **Pointer Events replace mouse and touch events.** Callbacks receive a `PointerEvent`. The
  element gets one `onPointerDown` handler in place of `onMouseDown`, `onMouseUp` and
  `onTouchEnd`, and its own `onPointerDown` still runs.
- **Touch scrolling is blocked with `touch-action: none`**, not by cancelling `touchstart`. See
  [Touch](#touch). `allowMobileScroll` now means "do not set that style".
- **No `findDOMNode`.** The dragged node is the element that receives `onPointerDown`. `nodeRef`
  is optional.
- **Text selection is blocked by cancelling `selectstart` during a drag.** Nothing is added to
  `<body>` or `<head>`, and an existing selection is left alone.
- **SVG elements are moved with the CSS `transform` style**, like HTML elements, not with the
  `transform` attribute.
- **No prop-types.** Props are checked by TypeScript only.
- **`onStop` cannot keep a drag alive.** Its return value is ignored.
- **When `onDrag` returns `false`, `onStop` reports the last accepted position.**
- **No support for Internet Explorer** or for browsers that need vendor prefixes.

The class names are still `react-draggable`, `react-draggable-dragging` and
`react-draggable-dragged`, so CSS written for react-draggable keeps working.

## Development

Development uses Node 26, pinned in `.nvmrc`. Node 22.22.2 or newer and Node 24.15 or newer also
work. This only applies to building and testing; the package itself runs in the browser.

```bash
nvm use         # switches to Node 26
npm install
npm run build   # compiles src/index.ts to dist/ (ES module) and dist/cjs/ (CommonJS)
npm test        # builds, then runs the tests in test/
```

The browser tests have their own dependencies, so that installing the package never downloads a
browser:

```bash
cd browser-tests
npm install
npx playwright install chromium firefox webkit
cd ..
npm run test:browsers
```

GitHub Actions runs both sets of tests on every push.

For the demo in the screenshot, build, serve this folder with any static file server and open
`example/index.html`.

## License

MIT. See [LICENSE](LICENSE).
