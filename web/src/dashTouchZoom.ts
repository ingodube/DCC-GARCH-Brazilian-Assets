import {
  attachTouchInteractions,
  hoverPointsAtX,
  nearestSeriesXValue,
  plotlyRangeUpdate,
  rangesEqual,
  xValueAtScreenPoint,
  type AxisKind,
  type InteractionMode,
  type ScreenPoint,
  type XSeries,
  type ZoomBounds,
} from "./touchZoom";

interface DashPlotElement extends HTMLElement {
  on: (event: string, handler: (payload: Record<string, unknown>) => void) => void;
  data?: XSeries[];
  _fullLayout?: {
    _hoverlayer?: unknown;
    xaxis?: { range?: unknown[] };
    yaxis?: { range?: unknown[] };
  };
}

interface PlotlyApi {
  relayout: (graph: HTMLElement, update: Record<string, unknown>) => Promise<unknown>;
  Fx: {
    hover: (graph: HTMLElement, points: Array<{ curveNumber: number; pointNumber: number }>) => void;
    unhover?: (graph: HTMLElement) => void;
  };
}

declare global {
  interface Window { Plotly: PlotlyApi }
}

interface StoredView {
  initialView: Pick<ZoomBounds, "x" | "y">;
  ranges: Pick<ZoomBounds, "x" | "y">;
  zoomed: boolean;
  selectedX: number | null;
}

const registry = new Map<string, StoredView>();
const attached = new WeakSet<HTMLElement>();
const detachByWrapper = new Map<HTMLElement, () => void>();

function cloneRanges(bounds: ZoomBounds): Pick<ZoomBounds, "x" | "y"> {
  return { x: { ...bounds.x }, y: { ...bounds.y } };
}

function apply(graph: HTMLElement, ranges: Pick<ZoomBounds, "x" | "y">, xKind: AxisKind): Promise<unknown> {
  return window.Plotly.relayout(graph, plotlyRangeUpdate(ranges, xKind));
}

function value(input: unknown, kind: AxisKind): number | null {
  if (typeof input === "number" && Number.isFinite(input)) return input;
  if (typeof input !== "string") return null;
  const parsed = kind === "date" ? Date.parse(input) : Number(input);
  return Number.isFinite(parsed) ? parsed : null;
}

function renderedRanges(
  graph: DashPlotElement,
  xKind: AxisKind,
  fallback: Pick<ZoomBounds, "x" | "y">,
): Pick<ZoomBounds, "x" | "y"> {
  const xMin = value(graph._fullLayout?.xaxis?.range?.[0], xKind);
  const xMax = value(graph._fullLayout?.xaxis?.range?.[1], xKind);
  const yMin = value(graph._fullLayout?.yaxis?.range?.[0], "number");
  const yMax = value(graph._fullLayout?.yaxis?.range?.[1], "number");
  return {
    x: xMin !== null && xMax !== null ? { min: xMin, max: xMax } : { ...fallback.x },
    y: yMin !== null && yMax !== null ? { min: yMin, max: yMax } : { ...fallback.y },
  };
}

function attach(wrapper: HTMLElement): void {
  if (attached.has(wrapper)) return;
  const graph = wrapper.querySelector<DashPlotElement>(".js-plotly-plot");
  const button = wrapper.querySelector<HTMLButtonElement>(".zoom-reset");
  const chartId = wrapper.dataset.chartId;
  const revision = wrapper.dataset.zoomRevision;
  const rawBounds = wrapper.dataset.zoomBounds;
  const interactionMode = (wrapper.dataset.touchMode ?? "none") as InteractionMode;
  if (!graph || !button || !chartId || !revision || !rawBounds || !window.Plotly) return;
  attached.add(wrapper);
  const bounds = JSON.parse(rawBounds) as ZoomBounds & { xKind: AxisKind };
  const xKind = bounds.xKind;
  const key = `${chartId}:${revision}`;
  for (const existing of [...registry.keys()]) if (existing.startsWith(`${chartId}:`) && existing !== key) registry.delete(existing);
  const stored = registry.get(key);
  const initialView = stored?.initialView ?? renderedRanges(graph, xKind, bounds);
  const interactionBounds: ZoomBounds = { ...bounds, ...cloneRanges({ ...bounds, ...initialView }) };
  let current = stored?.ranges ?? cloneRanges({ ...bounds, ...initialView });
  let selectedX = stored?.selectedX ?? null;
  const plotArea = () => {
    const area = graph.querySelector<SVGElement>(".nsewdrag")?.getBoundingClientRect() ?? graph.getBoundingClientRect();
    return { left: area.left, top: area.top, width: area.width, height: area.height };
  };
  const hideInspection = () => {
    if (!graph._fullLayout?._hoverlayer) return;
    if (window.Plotly.Fx.unhover) window.Plotly.Fx.unhover(graph);
    else window.Plotly.Fx.hover(graph, []);
  };
  const renderInspection = () => {
    if (selectedX === null || !graph._fullLayout?._hoverlayer) return;
    if (selectedX < current.x.min || selectedX > current.x.max) {
      hideInspection();
      return;
    }
    window.Plotly.Fx.hover(graph, hoverPointsAtX(graph.data ?? [], selectedX, xKind));
  };

  const updateButton = () => {
    const zoomed = !rangesEqual(current, initialView);
    button.classList.toggle("is-visible", zoomed);
    button.disabled = !zoomed;
    button.tabIndex = zoomed ? 0 : -1;
    registry.set(key, { initialView, ranges: current, zoomed, selectedX });
  };
  const clearInspection = () => {
    selectedX = null;
    hideInspection();
    updateButton();
  };
  const inspectAt = (point: ScreenPoint) => {
    const target = xValueAtScreenPoint(point, current.x, plotArea());
    selectedX = nearestSeriesXValue(graph.data?.[0], target, xKind);
    updateButton();
    renderInspection();
  };
  const updateRanges = (ranges: Pick<ZoomBounds, "x" | "y">) => {
    current = ranges;
    updateButton();
    void apply(graph, ranges, xKind).then(renderInspection);
  };
  button.addEventListener("click", () => {
    clearInspection();
    updateRanges(cloneRanges({ ...bounds, ...initialView }));
  });
  graph.on("plotly_relayout", (event) => {
    const next = { x: { ...current.x }, y: { ...current.y } };
    if (event["xaxis.autorange"] === true) next.x = { ...initialView.x };
    if (event["yaxis.autorange"] === true) next.y = { ...initialView.y };
    const xMin = value(event["xaxis.range[0]"], xKind);
    const xMax = value(event["xaxis.range[1]"], xKind);
    const yMin = value(event["yaxis.range[0]"], "number");
    const yMax = value(event["yaxis.range[1]"], "number");
    if (xMin !== null && xMax !== null) next.x = { min: xMin, max: xMax };
    if (yMin !== null && yMax !== null) next.y = { min: yMin, max: yMax };
    current = next;
    updateButton();
    window.requestAnimationFrame(renderInspection);
  });
  graph.on("plotly_doubleclick", clearInspection);
  const detach = attachTouchInteractions({
    container: wrapper,
    bounds: interactionBounds,
    interactionMode,
    getRanges: () => current,
    plotArea,
    applyRanges: updateRanges,
    setDragMode: (enabled) => { void window.Plotly.relayout(graph, { dragmode: enabled ? "zoom" : false }); },
    inspectAt,
    clearInspection,
  });
  detachByWrapper.set(wrapper, detach);
  updateButton();
  if (stored && !rangesEqual(current, initialView)) void apply(graph, current, xKind).then(renderInspection);
  else window.requestAnimationFrame(renderInspection);
}

function scan(): void {
  for (const [wrapper, detach] of detachByWrapper) {
    if (wrapper.isConnected) continue;
    detach();
    detachByWrapper.delete(wrapper);
    attached.delete(wrapper);
  }
  document.querySelectorAll<HTMLElement>(".interactive-plot").forEach(attach);
}

document.addEventListener("click", (event) => {
  const target = event.target instanceof Element ? event.target.closest(".nav-link") : null;
  if (target && !target.classList.contains("active")) registry.clear();
}, true);

const observer = new MutationObserver(scan);
const start = () => {
  observer.observe(document.documentElement, { childList: true, subtree: true });
  scan();
};
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start, { once: true });
else start();
