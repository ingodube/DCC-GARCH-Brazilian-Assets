export type AxisKind = "number" | "date" | "category";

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

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

function distance(frame: PinchFrame): number {
  return Math.hypot(frame.second.x - frame.first.x, frame.second.y - frame.first.y);
}

function center(frame: PinchFrame): ScreenPoint {
  return { x: (frame.first.x + frame.second.x) / 2, y: (frame.first.y + frame.second.y) / 2 };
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

export function rangesEqual(
  ranges: Pick<ZoomBounds, "x" | "y">,
  bounds: ZoomBounds,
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

export function attachPinchZoom(options: PinchZoomOptions): () => void {
  const activePointers = new Map<number, ScreenPoint>();
  let startFrame: PinchFrame | null = null;
  let startRanges: Pick<ZoomBounds, "x" | "y"> | null = null;
  let animationFrame = 0;
  let pendingFrame: PinchFrame | null = null;
  let dragEnabled = true;

  const setDragMode = (enabled: boolean) => {
    if (dragEnabled === enabled) return;
    dragEnabled = enabled;
    options.setDragMode(enabled);
  };
  const begin = (points: ScreenPoint[]) => {
    startFrame = frameFromPointers(points.slice(0, 2));
    startRanges = options.getRanges();
  };
  const schedule = (frame: PinchFrame) => {
    pendingFrame = frame;
    if (animationFrame) return;
    animationFrame = window.requestAnimationFrame(() => {
      animationFrame = 0;
      if (!startFrame || !startRanges || !pendingFrame) return;
      options.applyRanges(calculatePinchRanges(startFrame, pendingFrame, startRanges, options.bounds, options.plotArea()));
      pendingFrame = null;
    });
  };
  const pointerDown = (event: PointerEvent) => {
    if (event.pointerType === "mouse") {
      setDragMode(true);
      return;
    }
    if (event.pointerType !== "touch") return;
    setDragMode(false);
    activePointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (activePointers.size === 2) begin([...activePointers.values()]);
  };
  const pointerMove = (event: PointerEvent) => {
    if (!activePointers.has(event.pointerId)) return;
    activePointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (activePointers.size >= 2 && startFrame) {
      event.preventDefault();
      schedule(frameFromPointers([...activePointers.values()].slice(0, 2)));
    }
  };
  const pointerEnd = (event: PointerEvent) => {
    activePointers.delete(event.pointerId);
    if (activePointers.size < 2) {
      startFrame = null;
      startRanges = null;
      pendingFrame = null;
    }
  };

  const touchPoints = (event: TouchEvent): ScreenPoint[] => [...event.touches].map((touch) => ({ x: touch.clientX, y: touch.clientY }));
  const touchStart = (event: TouchEvent) => {
    event.stopPropagation();
    if (event.touches.length < 2) return;
    event.preventDefault();
    setDragMode(false);
    if (!("PointerEvent" in window)) {
      startFrame = frameFromPointers(touchPoints(event).slice(0, 2));
      startRanges = options.getRanges();
    }
  };
  const touchMove = (event: TouchEvent) => {
    if (event.touches.length < 2) return;
    event.stopPropagation();
    event.preventDefault();
    if (!("PointerEvent" in window) && startFrame && startRanges) {
      schedule(frameFromPointers(touchPoints(event).slice(0, 2)));
    }
  };
  const touchEnd = (event: TouchEvent) => {
    if (event.touches.length < 2) {
      startFrame = null;
      startRanges = null;
      pendingFrame = null;
    }
  };

  options.container.addEventListener("pointerdown", pointerDown, { capture: true });
  options.container.addEventListener("pointermove", pointerMove, { capture: true, passive: false });
  options.container.addEventListener("pointerup", pointerEnd, { capture: true });
  options.container.addEventListener("pointercancel", pointerEnd, { capture: true });
  options.container.addEventListener("touchstart", touchStart, { capture: true, passive: false });
  options.container.addEventListener("touchmove", touchMove, { capture: true, passive: false });
  options.container.addEventListener("touchend", touchEnd, { capture: true });
  options.container.addEventListener("touchcancel", touchEnd, { capture: true });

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
  };
}
