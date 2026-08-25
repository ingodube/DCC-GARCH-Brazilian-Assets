export type AxisKind = "number" | "date" | "category";
export type InteractionMode = "none" | "time-series";

export interface NumericRange {
  min: number;
  max: number;
}

export interface ZoomBounds {
  x: NumericRange;
  y: NumericRange;
  xMinSpan: number;
  yMinSpan: number;
}

export interface ScreenPoint {
  x: number;
  y: number;
}

export interface HoverPointDescriptor {
  curveNumber: number;
  pointNumber: number;
}

export interface XSeries {
  x?: readonly unknown[] | null;
}

export interface PlotArea {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface PinchFrame {
  first: ScreenPoint;
  second: ScreenPoint;
}

export interface PinchZoomOptions {
  container: HTMLElement;
  plotArea: () => PlotArea;
  getRanges: () => Pick<ZoomBounds, "x" | "y">;
  bounds: ZoomBounds;
  applyRanges: (ranges: Pick<ZoomBounds, "x" | "y">) => void;
  setDragMode: (enabled: boolean) => void;
  interactionMode?: InteractionMode;
  inspectAt?: (point: ScreenPoint) => void;
  clearInspection?: () => void;
}

export interface PlotlyRangeUpdate {
  "xaxis.range[0]": number | string;
  "xaxis.range[1]": number | string;
  "xaxis.autorange": false;
  "yaxis.range[0]": number;
  "yaxis.range[1]": number;
  "yaxis.autorange": false;
}

const MAX_ZOOM = 100;
export const TAP_MOVEMENT_THRESHOLD = 8;

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

function distance(frame: PinchFrame): number {
  return Math.hypot(frame.second.x - frame.first.x, frame.second.y - frame.first.y);
}

function center(frame: PinchFrame): ScreenPoint {
  return { x: (frame.first.x + frame.second.x) / 2, y: (frame.first.y + frame.second.y) / 2 };
}

function pointInsideArea(point: ScreenPoint, area: PlotArea): boolean {
  return point.x >= area.left
    && point.x <= area.left + area.width
    && point.y >= area.top
    && point.y <= area.top + area.height;
}

function constrainedRange(min: number, span: number, full: NumericRange): NumericRange {
  const fullSpan = full.max - full.min;
  if (span >= fullSpan) return { ...full };
  let nextMin = min;
  let nextMax = min + span;
  if (nextMin < full.min) {
    nextMax += full.min - nextMin;
    nextMin = full.min;
  }
  if (nextMax > full.max) {
    nextMin -= nextMax - full.max;
    nextMax = full.max;
  }
  return { min: nextMin, max: nextMax };
}

export function calculatePinchRanges(
  startFrame: PinchFrame,
  currentFrame: PinchFrame,
  startRanges: Pick<ZoomBounds, "x" | "y">,
  bounds: ZoomBounds,
  area: PlotArea,
): Pick<ZoomBounds, "x" | "y"> {
  const startDistance = Math.max(distance(startFrame), 1);
  const scale = Math.max(distance(currentFrame) / startDistance, 0.01);
  const startCenter = center(startFrame);
  const currentCenter = center(currentFrame);
  const startXFraction = clamp((startCenter.x - area.left) / Math.max(area.width, 1), 0, 1);
  const currentXFraction = clamp((currentCenter.x - area.left) / Math.max(area.width, 1), 0, 1);
  const startYFraction = clamp(1 - (startCenter.y - area.top) / Math.max(area.height, 1), 0, 1);
  const currentYFraction = clamp(1 - (currentCenter.y - area.top) / Math.max(area.height, 1), 0, 1);
  const xStartSpan = startRanges.x.max - startRanges.x.min;
  const yStartSpan = startRanges.y.max - startRanges.y.min;
  const xFullSpan = bounds.x.max - bounds.x.min;
  const yFullSpan = bounds.y.max - bounds.y.min;
  const xSpan = clamp(xStartSpan / scale, Math.max(bounds.xMinSpan, xFullSpan / MAX_ZOOM), xFullSpan);
  const ySpan = clamp(yStartSpan / scale, Math.max(bounds.yMinSpan, yFullSpan / MAX_ZOOM), yFullSpan);
  const xFocus = startRanges.x.min + startXFraction * xStartSpan;
  const yFocus = startRanges.y.min + startYFraction * yStartSpan;
  return {
    x: constrainedRange(xFocus - currentXFraction * xSpan, xSpan, bounds.x),
    y: constrainedRange(yFocus - currentYFraction * ySpan, ySpan, bounds.y),
  };
}

export function calculateHorizontalPanRanges(
  startPoint: ScreenPoint,
  currentPoint: ScreenPoint,
  startRanges: Pick<ZoomBounds, "x" | "y">,
  bounds: ZoomBounds,
  area: PlotArea,
): Pick<ZoomBounds, "x" | "y"> {
  const span = startRanges.x.max - startRanges.x.min;
  const shift = -((currentPoint.x - startPoint.x) / Math.max(area.width, 1)) * span;
  return {
    x: constrainedRange(startRanges.x.min + shift, span, bounds.x),
    y: { ...startRanges.y },
  };
}

function xNumericValue(value: unknown, kind: AxisKind): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value !== "string") return null;
  const parsed = kind === "date" ? Date.parse(value) : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function xValueAtScreenPoint(
  point: ScreenPoint,
  range: NumericRange,
  area: PlotArea,
): number {
  const fraction = clamp((point.x - area.left) / Math.max(area.width, 1), 0, 1);
  return range.min + fraction * (range.max - range.min);
}

export function nearestSeriesXValue(series: XSeries | undefined, target: number, kind: AxisKind): number | null {
  let nearest: number | null = null;
  let distanceToNearest = Number.POSITIVE_INFINITY;
  for (const value of series?.x ?? []) {
    const numeric = xNumericValue(value, kind);
    if (numeric === null) continue;
    const distance = Math.abs(numeric - target);
    if (distance < distanceToNearest) {
      nearest = numeric;
      distanceToNearest = distance;
    }
  }
  return nearest;
}

export function hoverPointsAtX(series: readonly XSeries[], target: number, kind: AxisKind): HoverPointDescriptor[] {
  return series.flatMap((trace, curveNumber) => {
    let pointNumber = -1;
    let distanceToNearest = Number.POSITIVE_INFINITY;
    (trace.x ?? []).forEach((value, index) => {
      const numeric = xNumericValue(value, kind);
      if (numeric === null) return;
      const distance = Math.abs(numeric - target);
      if (distance < distanceToNearest) {
        pointNumber = index;
        distanceToNearest = distance;
      }
    });
    return pointNumber >= 0 ? [{ curveNumber, pointNumber }] : [];
  });
}

export function rangesEqual(
  ranges: Pick<ZoomBounds, "x" | "y">,
  bounds: Pick<ZoomBounds, "x" | "y">,
  tolerance = 1e-7,
): boolean {
  const xSpan = Math.max(bounds.x.max - bounds.x.min, 1);
  const ySpan = Math.max(bounds.y.max - bounds.y.min, 1);
  return Math.abs(ranges.x.min - bounds.x.min) <= xSpan * tolerance
    && Math.abs(ranges.x.max - bounds.x.max) <= xSpan * tolerance
    && Math.abs(ranges.y.min - bounds.y.min) <= ySpan * tolerance
    && Math.abs(ranges.y.max - bounds.y.max) <= ySpan * tolerance;
}

export function numericBounds(
  values: number[],
  options: { padding?: number; includeZero?: boolean; minimumSpan?: number } = {},
): NumericRange {
  const finite = values.filter(Number.isFinite);
  const includeZero = options.includeZero ?? false;
  let minimum = finite.length ? Math.min(...finite) : 0;
  let maximum = finite.length ? Math.max(...finite) : 1;
  if (includeZero) {
    minimum = Math.min(minimum, 0);
    maximum = Math.max(maximum, 0);
  }
  const minimumSpan = options.minimumSpan ?? 1e-6;
  const rawSpan = maximum - minimum;
  const span = Math.max(rawSpan, minimumSpan);
  if (rawSpan < minimumSpan) {
    const midpoint = (minimum + maximum) / 2;
    minimum = midpoint - span / 2;
    maximum = midpoint + span / 2;
  }
  const padding = span * (options.padding ?? 0.06);
  return { min: minimum - padding, max: maximum + padding };
}

export function dateBounds(values: string[]): NumericRange {
  const timestamps = values.map((value) => Date.parse(value)).filter(Number.isFinite);
  return numericBounds(timestamps, { padding: 0.015, minimumSpan: 24 * 60 * 60 * 1000 });
}

export function categoryBounds(count: number): NumericRange {
  return { min: -0.5, max: Math.max(count - 0.5, 0.5) };
}

export function plotlyRangeUpdate(
  ranges: Pick<ZoomBounds, "x" | "y">,
  xKind: AxisKind,
): PlotlyRangeUpdate {
  const xRange: [number | string, number | string] = xKind === "date"
    ? [new Date(ranges.x.min).toISOString(), new Date(ranges.x.max).toISOString()]
    : [ranges.x.min, ranges.x.max];
  return {
    "xaxis.range[0]": xRange[0],
    "xaxis.range[1]": xRange[1],
    "xaxis.autorange": false,
    "yaxis.range[0]": ranges.y.min,
    "yaxis.range[1]": ranges.y.max,
    "yaxis.autorange": false,
  };
}

function frameFromPointers(points: ScreenPoint[]): PinchFrame {
  return { first: points[0], second: points[1] };
}

export function attachTouchInteractions(options: PinchZoomOptions): () => void {
  const supportsPointerEvents = typeof window.PointerEvent === "function";
  const activePointers = new Map<number, ScreenPoint>();
  let startFrame: PinchFrame | null = null;
  let startRanges: Pick<ZoomBounds, "x" | "y"> | null = null;
  let animationFrame = 0;
  let pendingFrame: PinchFrame | null = null;
  let pendingPanPoint: ScreenPoint | null = null;
  let dragEnabled = true;
  let singlePointerId: number | null = null;
  let singleStartPoint: ScreenPoint | null = null;
  let singleStartRanges: Pick<ZoomBounds, "x" | "y"> | null = null;
  let singleDirection: "pending" | "horizontal" | "vertical" | null = null;
  let gestureHadMultiplePointers = false;
  let touchPinchActive = false;
  const interactionMode = options.interactionMode ?? "none";

  const setDragMode = (enabled: boolean) => {
    if (dragEnabled === enabled) return;
    dragEnabled = enabled;
    options.setDragMode(enabled);
  };
  const begin = (points: ScreenPoint[]) => {
    startFrame = frameFromPointers(points.slice(0, 2));
    startRanges = options.getRanges();
  };
  const resetSingle = () => {
    singlePointerId = null;
    singleStartPoint = null;
    singleStartRanges = null;
    singleDirection = null;
    pendingPanPoint = null;
  };
  const flush = () => {
    animationFrame = 0;
    if (startFrame && startRanges && pendingFrame) {
      options.applyRanges(calculatePinchRanges(startFrame, pendingFrame, startRanges, options.bounds, options.plotArea()));
      pendingFrame = null;
      return;
    }
    if (singleStartPoint && singleStartRanges && pendingPanPoint) {
      options.applyRanges(calculateHorizontalPanRanges(
        singleStartPoint,
        pendingPanPoint,
        singleStartRanges,
        options.bounds,
        options.plotArea(),
      ));
      pendingPanPoint = null;
    }
  };
  const schedulePinch = (frame: PinchFrame) => {
    pendingFrame = frame;
    if (animationFrame) return;
    animationFrame = window.requestAnimationFrame(flush);
  };
  const schedulePan = (point: ScreenPoint) => {
    pendingPanPoint = point;
    if (animationFrame) return;
    animationFrame = window.requestAnimationFrame(flush);
  };
  const beginSingle = (pointerId: number, point: ScreenPoint) => {
    singlePointerId = pointerId;
    singleStartPoint = point;
    singleStartRanges = options.getRanges();
    singleDirection = "pending";
  };
  const moveSingle = (event: Event, point: ScreenPoint) => {
    if (!singleStartPoint || !singleStartRanges) return;
    const dx = point.x - singleStartPoint.x;
    const dy = point.y - singleStartPoint.y;
    if (singleDirection === "pending") {
      if (Math.hypot(dx, dy) <= TAP_MOVEMENT_THRESHOLD) return;
      singleDirection = Math.abs(dx) > Math.abs(dy) ? "horizontal" : "vertical";
    }
    if (singleDirection === "horizontal") {
      event.preventDefault();
      schedulePan(point);
    }
  };
  const finishSingle = (point: ScreenPoint) => {
    if (!gestureHadMultiplePointers && singleDirection === "pending" && singleStartPoint
      && Math.hypot(point.x - singleStartPoint.x, point.y - singleStartPoint.y) <= TAP_MOVEMENT_THRESHOLD) {
      window.requestAnimationFrame(() => options.inspectAt?.(point));
    }
    resetSingle();
  };
  const pointerDown = (event: PointerEvent) => {
    if (event.pointerType === "mouse") {
      setDragMode(true);
      return;
    }
    if (event.pointerType !== "touch") return;
    setDragMode(false);
    const point = { x: event.clientX, y: event.clientY };
    activePointers.set(event.pointerId, point);
    if (activePointers.size === 1 && interactionMode === "time-series" && pointInsideArea(point, options.plotArea())) {
      beginSingle(event.pointerId, point);
    }
    if (activePointers.size === 2) {
      gestureHadMultiplePointers = true;
      resetSingle();
    }
  };
  const pointerMove = (event: PointerEvent) => {
    if (!activePointers.has(event.pointerId)) return;
    activePointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (activePointers.size < 2 && interactionMode === "time-series" && event.pointerId === singlePointerId) {
      moveSingle(event, { x: event.clientX, y: event.clientY });
    }
  };
  const pointerEnd = (event: PointerEvent) => {
    if (event.pointerId === singlePointerId) finishSingle({ x: event.clientX, y: event.clientY });
    activePointers.delete(event.pointerId);
    if (!touchPinchActive && activePointers.size < 2) {
      startFrame = null;
      startRanges = null;
      pendingFrame = null;
    }
    if (activePointers.size === 0) gestureHadMultiplePointers = false;
  };

  let fallbackSingleStart: ScreenPoint | null = null;
  let fallbackSingleRanges: Pick<ZoomBounds, "x" | "y"> | null = null;
  let fallbackSingleDirection: "pending" | "horizontal" | "vertical" | null = null;
  const touchPoints = (event: TouchEvent): ScreenPoint[] => [...event.touches].map((touch) => ({ x: touch.clientX, y: touch.clientY }));
  const touchStart = (event: TouchEvent) => {
    setDragMode(false);
    const points = touchPoints(event);
    if (interactionMode === "time-series" && points.length >= 2
      && points.slice(0, 2).every((point) => pointInsideArea(point, options.plotArea()))) {
      event.stopPropagation();
      event.preventDefault();
      touchPinchActive = true;
      gestureHadMultiplePointers = true;
      resetSingle();
      fallbackSingleStart = null;
      fallbackSingleRanges = null;
      fallbackSingleDirection = null;
      begin(points);
      return;
    }
    if (!supportsPointerEvents && points.length === 1 && interactionMode === "time-series"
      && pointInsideArea(points[0], options.plotArea())) {
      fallbackSingleStart = points[0];
      fallbackSingleRanges = options.getRanges();
      fallbackSingleDirection = "pending";
    }
  };
  const touchMove = (event: TouchEvent) => {
    if (touchPinchActive && event.touches.length >= 2 && startFrame && startRanges) {
      event.stopPropagation();
      event.preventDefault();
      schedulePinch(frameFromPointers(touchPoints(event).slice(0, 2)));
      return;
    }
    if (!supportsPointerEvents && event.touches.length === 1 && fallbackSingleStart && fallbackSingleRanges) {
      const point = touchPoints(event)[0];
      const dx = point.x - fallbackSingleStart.x;
      const dy = point.y - fallbackSingleStart.y;
      if (fallbackSingleDirection === "pending" && Math.hypot(dx, dy) > TAP_MOVEMENT_THRESHOLD) {
        fallbackSingleDirection = Math.abs(dx) > Math.abs(dy) ? "horizontal" : "vertical";
      }
      if (fallbackSingleDirection === "horizontal") {
        event.preventDefault();
        pendingPanPoint = point;
        singleStartPoint = fallbackSingleStart;
        singleStartRanges = fallbackSingleRanges;
        if (!animationFrame) animationFrame = window.requestAnimationFrame(flush);
      }
    }
  };
  const touchEnd = (event: TouchEvent) => {
    if (touchPinchActive && event.touches.length < 2) {
      touchPinchActive = false;
      startFrame = null;
      startRanges = null;
      pendingFrame = null;
      fallbackSingleStart = null;
      fallbackSingleRanges = null;
      fallbackSingleDirection = null;
      resetSingle();
      if (event.touches.length === 0) gestureHadMultiplePointers = false;
      return;
    }
    if (!supportsPointerEvents && event.touches.length === 0 && fallbackSingleStart) {
      const touch = event.changedTouches[0];
      const point = touch ? { x: touch.clientX, y: touch.clientY } : fallbackSingleStart;
      if (fallbackSingleDirection === "pending"
        && Math.hypot(point.x - fallbackSingleStart.x, point.y - fallbackSingleStart.y) <= TAP_MOVEMENT_THRESHOLD) {
        window.requestAnimationFrame(() => options.inspectAt?.(point));
      }
      fallbackSingleStart = null;
      fallbackSingleRanges = null;
      fallbackSingleDirection = null;
      resetSingle();
    }
    if (event.touches.length < 2) {
      startFrame = null;
      startRanges = null;
      pendingFrame = null;
    }
  };

  const outsidePointerDown = (event: PointerEvent) => {
    if (interactionMode === "time-series" && event.pointerType === "touch"
      && event.target instanceof Node && !options.container.contains(event.target)) options.clearInspection?.();
  };

  options.container.addEventListener("pointerdown", pointerDown, { capture: true });
  options.container.addEventListener("pointermove", pointerMove, { capture: true, passive: false });
  options.container.addEventListener("pointerup", pointerEnd, { capture: true });
  options.container.addEventListener("pointercancel", pointerEnd, { capture: true });
  options.container.addEventListener("touchstart", touchStart, { capture: true, passive: false });
  options.container.addEventListener("touchmove", touchMove, { capture: true, passive: false });
  options.container.addEventListener("touchend", touchEnd, { capture: true });
  options.container.addEventListener("touchcancel", touchEnd, { capture: true });
  document.addEventListener("pointerdown", outsidePointerDown, { capture: true });

  return () => {
    if (animationFrame) window.cancelAnimationFrame(animationFrame);
    options.container.removeEventListener("pointerdown", pointerDown, { capture: true });
    options.container.removeEventListener("pointermove", pointerMove, { capture: true });
    options.container.removeEventListener("pointerup", pointerEnd, { capture: true });
    options.container.removeEventListener("pointercancel", pointerEnd, { capture: true });
    options.container.removeEventListener("touchstart", touchStart, { capture: true });
    options.container.removeEventListener("touchmove", touchMove, { capture: true });
    options.container.removeEventListener("touchend", touchEnd, { capture: true });
    options.container.removeEventListener("touchcancel", touchEnd, { capture: true });
    document.removeEventListener("pointerdown", outsidePointerDown, { capture: true });
  };
}

export const attachPinchZoom = attachTouchInteractions;
