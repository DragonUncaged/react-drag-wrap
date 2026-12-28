import {
  Children,
  cloneElement,
  createElement,
  isValidElement,
  useEffect,
  useReducer,
  useRef,
  useState,
} from 'react';
import type {
  CSSProperties,
  PointerEvent as ReactPointerEvent,
  ReactElement,
  ReactNode,
  RefObject,
} from 'react';

export type DraggableEvent = ReactPointerEvent<Element> | PointerEvent;

export interface DraggableData {
  node: HTMLElement;
  // lastX + deltaX === x
  x: number;
  y: number;
  deltaX: number;
  deltaY: number;
  lastX: number;
  lastY: number;
}

export type DraggableEventHandler = (e: DraggableEvent, data: DraggableData) => void | false;

export interface ControlPosition {
  x: number;
  y: number;
}

export interface PositionOffsetControlPosition {
  x: number | string;
  y: number | string;
}

export interface DraggableBounds {
  left?: number;
  right?: number;
  top?: number;
  bottom?: number;
}

export interface DraggableCoreProps {
  /** Drag with any mouse button. By default only the primary button drags. */
  allowAnyClick?: boolean;
  /** Leave `touch-action` alone, so a touch on the element can still scroll the page. */
  allowMobileScroll?: boolean;
  /** Selector for areas that never start a drag. */
  cancel?: string;
  /** What to drag: a DOM element, your own component, or any other content. */
  children?: ReactNode;
  /** Extra class for the dragged element. */
  className?: string;
  /** Stop dragging. `onMouseDown` still fires. */
  disabled?: boolean;
  /** Block text selection while dragging. Defaults to true. */
  enableUserSelectHack?: boolean;
  /** Snap movement to steps of [x, y]. */
  grid?: [number, number];
  /** Selector for the only areas that start a drag. */
  handle?: string;
  /** The element to drag, when it is not the one that receives `onPointerDown`. */
  nodeRef?: RefObject<HTMLElement | null>;
  /** Element that positions are measured from. Defaults to the node's offsetParent. */
  offsetParent?: HTMLElement;
  /** Called on every pointer press, whatever `handle`, `cancel` or `disabled` say. */
  onMouseDown?: (e: ReactPointerEvent<Element>) => void;
  /** Return false to cancel the drag. */
  onStart?: DraggableEventHandler;
  /** Return false to end the drag. */
  onDrag?: DraggableEventHandler;
  onStop?: DraggableEventHandler;
  /** Scale of the surface the element sits on, if a parent is zoomed. */
  scale?: number;
  /** Extra style for the dragged element. */
  style?: CSSProperties;
  /**
   * Whether to put the children in an element of their own and drag that. By default a single
   * DOM element is dragged as it is and anything else is wrapped in a `<div>`. `true` or a tag
   * name always wraps. `false` never wraps: the child must then be one element that passes
   * `className`, `style` and `onPointerDown` on to the DOM.
   */
  wrap?: boolean | keyof HTMLElementTagNameMap | keyof SVGElementTagNameMap;
}

export interface DraggableProps extends DraggableCoreProps {
  /** Axis the element moves on. Callbacks still report both. Defaults to 'both'. */
  axis?: 'both' | 'x' | 'y' | 'none';
  /** Limits of movement: 'parent', a selector, or offsets in px. */
  bounds?: DraggableBounds | string | false;
  defaultClassName?: string;
  defaultClassNameDragging?: string;
  defaultClassNameDragged?: string;
  /** Starting position of an uncontrolled element. */
  defaultPosition?: ControlPosition;
  /** Controlled position. Update it from `onDrag` or `onStop`. */
  position?: ControlPosition | null;
  /** Fixed offset added before the drag position. Accepts strings such as '50%'. */
  positionOffset?: PositionOffsetControlPosition;
}

interface Drag {
  node: HTMLElement;
  id: number;
  x: number;
  y: number;
  // Where the pointer went down, and whether it has since gone far enough to be a drag and not
  // a click made with an unsteady hand.
  downX: number;
  downY: number;
  far: boolean;
}

const preventDefault = (e: Event) => e.preventDefault();

// Drops a click that the browser made itself. One that a script or a test dispatches is left alone.
const swallow = (e: Event) => {
  if (e.isTrusted) {
    e.preventDefault();
    e.stopPropagation();
  }
};

const isNum = (value: unknown): value is number => typeof value === 'number' && !isNaN(value);

const px = (value: string) => parseInt(value, 10);

const cssLength = (value: number | string) => (typeof value === 'number' ? value + 'px' : value);

// The pointer tracking behind <DraggableCore>, kept outside React so it reads props when an
// event arrives and never needs to be rebuilt.
function createCore(props: {current: DraggableCoreProps}) {
  let drag: Drag | undefined;
  let mounted = false;

  // Pointer position relative to the offset parent, so that scrolling it mid-drag still counts.
  const locate = (e: {clientX: number; clientY: number}, node: HTMLElement) => {
    const {offsetParent, scale = 1} = props.current;
    const {body} = node.ownerDocument;
    const parent = offsetParent || (node.offsetParent as HTMLElement | null) || body;
    const rect = parent === body ? {left: 0, top: 0} : parent.getBoundingClientRect();
    return {
      x: (e.clientX + parent.scrollLeft - rect.left) / scale,
      y: (e.clientY + parent.scrollTop - rect.top) / scale,
    };
  };

  const snap = (d: Drag, e: PointerEvent) => {
    let {x, y} = locate(e, d.node);
    const {grid} = props.current;
    if (grid) {
      x = d.x + Math.round((x - d.x) / grid[0]) * grid[0];
      y = d.y + Math.round((y - d.y) / grid[1]) * grid[1];
    }
    return {x, y};
  };

  const report = (d: Drag, x: number, y: number): DraggableData => ({
    node: d.node,
    x,
    y,
    deltaX: x - d.x,
    deltaY: y - d.y,
    lastX: d.x,
    lastY: d.y,
  });

  const end = () => {
    if (!drag) return;
    const doc = drag.node.ownerDocument;
    doc.removeEventListener('pointermove', move, true);
    doc.removeEventListener('pointerup', stop, true);
    doc.removeEventListener('pointercancel', stop, true);
    doc.removeEventListener('dragstart', preventDefault, true);
    doc.removeEventListener('selectstart', preventDefault, true);
    drag = undefined;
  };

  const start = (e: ReactPointerEvent<Element>) => {
    const p = props.current;
    p.onMouseDown?.(e);
    // On Apple systems Ctrl+click opens the context menu, and the release never arrives.
    const secondary = e.button !== 0 || (e.ctrlKey && /Mac/.test(navigator.userAgent));
    if (p.disabled || (!p.allowAnyClick && secondary)) return;

    const node = p.nodeRef?.current || (e.currentTarget as HTMLElement);
    const target = e.target as Element;
    if (p.handle && !node.contains(target.closest(p.handle))) return;
    if (p.cancel && node.contains(target.closest(p.cancel))) return;

    const d: Drag = {
      node,
      id: e.pointerId,
      ...locate(e, node),
      downX: e.clientX,
      downY: e.clientY,
      far: false,
    };
    if (p.onStart?.(e, report(d, d.x, d.y)) === false || !mounted) return;

    end();
    drag = d;
    // Listen on the document, so the drag survives the pointer leaving the element.
    const doc = node.ownerDocument;
    doc.addEventListener('pointermove', move, true);
    doc.addEventListener('pointerup', stop, true);
    doc.addEventListener('pointercancel', stop, true);
    // A press on an image, a link or selected text starts the browser's own drag and drop, which
    // would cancel this drag after a few pixels.
    doc.addEventListener('dragstart', preventDefault, true);
    if (p.enableUserSelectHack !== false) doc.addEventListener('selectstart', preventDefault, true);
  };

  const move = (e: PointerEvent) => {
    const d = drag;
    if (!d || e.pointerId !== d.id) return;
    d.far ||= Math.hypot(e.clientX - d.downX, e.clientY - d.downY) > 3;
    const {x, y} = snap(d, e);
    if (props.current.grid && x === d.x && y === d.y) return;
    if (props.current.onDrag?.(e, report(d, x, y)) === false) return stop(e);
    d.x = x;
    d.y = y;
  };

  const stop = (e: PointerEvent) => {
    const d = drag;
    if (!d || e.pointerId !== d.id) return;
    // Only a release has a position worth reporting. A cancelled drag, or one that onDrag ended,
    // stops where it last was.
    const up = e.type === 'pointerup';
    const {x, y} = up ? snap(d, e) : d;
    end();
    if (up && d.far) {
      // Letting go of the button is also a click on whatever the drag started on. Without this
      // a drag by a link would follow it and a drag by a button would press it. The click comes
      // straight after this event, so the listener is gone again before anyone can click again.
      const doc = d.node.ownerDocument;
      doc.addEventListener('click', swallow, true);
      setTimeout(() => doc.removeEventListener('click', swallow, true));
    }
    props.current.onStop?.(e, report(d, x, y));
  };

  const mount = () => {
    mounted = true;
    return () => {
      mounted = false;
      end();
    };
  };

  return {start, mount};
}

/**
 * Reports drags of its children without moving them. Positions are relative to the offset parent.
 */
export function DraggableCore(props: DraggableCoreProps): ReactElement {
  const {children, wrap} = props;
  // A DOM element takes the props below as they are. A component is free to ignore them, so it
  // gets an element of its own, sized to fit it.
  const direct = wrap == null ? isValidElement(children) && typeof children.type === 'string' : !wrap;
  const child: ReactElement<any> = direct
    ? (Children.only(children) as ReactElement<any>)
    : createElement(wrap && wrap !== true ? wrap : 'div', {style: {width: 'fit-content'}}, children);
  const latest = useRef(props);
  latest.current = props;
  const [core] = useState(() => createCore(latest));
  useEffect(core.mount, [core]);

  const {className, style, onPointerDown} = child.props;
  return cloneElement(child, {
    className: [className, props.className].filter(Boolean).join(' ') || undefined,
    style: {
      // Without this a touch scrolls the page and the browser cancels the drag.
      ...(!props.disabled && !props.allowMobileScroll && {touchAction: 'none'}),
      ...style,
      ...props.style,
    },
    onPointerDown(e: ReactPointerEvent<Element>) {
      onPointerDown?.(e);
      core.start(e);
    },
  });
}

function clamp(node: HTMLElement, bounds: DraggableBounds | string, x: number, y: number) {
  let limits: DraggableBounds;
  if (typeof bounds === 'string') {
    const view = node.ownerDocument.defaultView!;
    const box = bounds === 'parent' ? node.parentNode : (node.getRootNode() as ParentNode).querySelector(bounds);
    if (!(box instanceof view.HTMLElement)) {
      throw new Error('Bounds selector "' + bounds + '" could not find an element.');
    }
    // Keep the node's margin box inside the content box of the bounding element.
    const nodeStyle = view.getComputedStyle(node);
    const boxStyle = view.getComputedStyle(box);
    const left = px(boxStyle.paddingLeft);
    const top = px(boxStyle.paddingTop);
    limits = {
      left: left - node.offsetLeft + px(nodeStyle.marginLeft),
      top: top - node.offsetTop + px(nodeStyle.marginTop),
      right: box.clientWidth - left - node.offsetWidth - node.offsetLeft - px(nodeStyle.marginRight),
      bottom: box.clientHeight - top - node.offsetHeight - node.offsetTop - px(nodeStyle.marginBottom),
    };
  } else {
    limits = bounds;
  }
  if (isNum(limits.right)) x = Math.min(x, limits.right);
  if (isNum(limits.bottom)) y = Math.min(y, limits.bottom);
  if (isNum(limits.left)) x = Math.max(x, limits.left);
  if (isNum(limits.top)) y = Math.max(y, limits.top);
  return {x, y};
}

/**
 * Makes its children draggable by moving them with a CSS transform.
 */
export function Draggable(props: DraggableProps): ReactElement {
  const {
    axis = 'both',
    bounds,
    className,
    defaultClassName = 'react-draggable',
    defaultClassNameDragging = 'react-draggable-dragging',
    defaultClassNameDragged = 'react-draggable-dragged',
    defaultPosition,
    position,
    positionOffset,
    scale = 1,
    style,
    onStart,
    onDrag,
    onStop,
    ...coreProps
  } = props;

  // Drag events can arrive faster than React renders, so the position lives in an object the
  // handlers read and write directly. `redraw` puts it on screen.
  const [s] = useState(() => {
    const {x = 0, y = 0} = position || defaultPosition || {};
    return {
      x,
      y,
      slackX: 0,
      slackY: 0,
      dragging: false,
      dragged: false,
      propX: position?.x,
      propY: position?.y,
      // The transform React last rendered, while a drag is writing its own. See onStart.
      held: '',
    };
  });
  const [, redraw] = useReducer((n: number) => n + 1, 0);

  // A new controlled position moves the element, even in the middle of a drag.
  if (position && (position.x !== s.propX || position.y !== s.propY)) {
    s.x = s.propX = position.x;
    s.y = s.propY = position.y;
  }

  const toData = (core: DraggableData): DraggableData => {
    const deltaX = core.deltaX / scale;
    const deltaY = core.deltaY / scale;
    return {node: core.node, x: s.x + deltaX, y: s.y + deltaY, deltaX, deltaY, lastX: s.x, lastY: s.y};
  };

  const transform = () => {
    // A controlled element follows its `position`, except while it is being dragged.
    const free = !position || s.dragging;
    const rest = position || defaultPosition;
    const x = free && (axis === 'both' || axis === 'x') ? s.x : rest?.x || 0;
    const y = free && (axis === 'both' || axis === 'y') ? s.y : rest?.y || 0;
    const offset = positionOffset
      ? `translate(${cssLength(positionOffset.x)}, ${cssLength(positionOffset.y)})`
      : '';
    return offset + `translate(${x}px,${y}px)`;
  };

  return createElement(DraggableCore, {
    ...coreProps,
    className: [
      className,
      defaultClassName,
      s.dragging && defaultClassNameDragging,
      s.dragged && defaultClassNameDragged,
    ]
      .filter(Boolean)
      .join(' '),
    style: {...style, transform: s.held || transform()},
    onStart(e, core) {
      if (onStart?.(e, toData(core)) === false) return false;
      s.dragging = s.dragged = true;
      // An uncontrolled drag writes the transform to the element itself, so the element is in
      // place before the pointer event is over and React has nothing to render. Until the drag
      // ends React is handed the value it rendered last, which stops it from writing an older
      // position over a newer one. A controlled element renders instead, because its parent
      // decides where it goes, and so does a node that never received this style.
      s.held = position || !core.node.style.transform ? '' : transform();
      redraw();
    },
    onDrag(e, core) {
      const data = toData(core);
      let slackX = 0;
      let slackY = 0;
      if (bounds) {
        // Slack is how far the pointer has gone past the bounds. The element stays put until
        // the pointer has come all the way back.
        const bound = clamp(core.node, bounds, data.x + s.slackX, data.y + s.slackY);
        slackX = s.slackX + data.x - bound.x;
        slackY = s.slackY + data.y - bound.y;
        data.x = bound.x;
        data.y = bound.y;
        data.deltaX = bound.x - s.x;
        data.deltaY = bound.y - s.y;
      }
      const next = {x: data.x, y: data.y, slackX, slackY};
      if (onDrag?.(e, data) === false) return false;
      Object.assign(s, next);
      if (s.held) core.node.style.transform = transform();
      else redraw();
    },
    onStop(e, core) {
      const data = toData(core);
      s.dragging = false;
      s.held = '';
      s.slackX = s.slackY = 0;
      // A controlled element goes back to its `position` unless the parent has moved it.
      if (position) {
        s.x = position.x;
        s.y = position.y;
      }
      redraw();
      onStop?.(e, data);
    },
  });
}

export default Draggable;
