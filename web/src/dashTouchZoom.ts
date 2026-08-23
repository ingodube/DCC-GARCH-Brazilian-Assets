import { attachPinchZoom, rangesEqual, type AxisKind, type NumericRange, type ZoomBounds } from "./touchZoom";

interface DashPlotElement extends HTMLElement {
  on: (event: string, handler: (payload: Record<string, unknown>) => void) => void;
}

interface PlotlyApi {
  relayout: (graph: HTMLElement, update: Record<string, unknown>) => Promise<void>;
}

declare global {
  interface Window { Plotly: PlotlyApi }
}

interface StoredView {
  ranges: Pick<ZoomBounds, "x" | "y">;
  zoomed: boolean;
}

const registry = new Map<string, StoredView>();
const attached = new WeakSet<HTMLElement>();

function cloneRanges(bounds: ZoomBounds): Pick<ZoomBounds, "x" | "y"> {
  return { x: { ...bounds.x }, y: { ...bounds.y } };
}

function serialized(range: NumericRange, kind: AxisKind): [number | string, number | string] {
  return kind === "date" ? [new Date(range.min).toISOString(), new Date(range.max).toISOString()] : [range.min, range.max];
}

function apply(graph: HTMLElement, ranges: Pick<ZoomBounds, "x" | "y">, xKind: AxisKind): void {
  void window.Plotly.relayout(graph, {
    xaxis: { range: serialized(ranges.x, xKind), autorange: false },
    yaxis: { range: serialized(ranges.y, "number"), autorange: false },
  });
}

function value(input: unknown, kind: AxisKind): number | null {
  if (typeof input === "number" && Number.isFinite(input)) return input;
  if (typeof input !== "string") return null;
  const parsed = kind === "date" ? Date.parse(input) : Number(input);
  return Number.isFinite(parsed) ? parsed : null;
}

function attach(wrapper: HTMLElement): void {
  if (attached.has(wrapper)) return;
  const graph = wrapper.querySelector<DashPlotElement>(".js-plotly-plot");
  const button = wrapper.querySelector<HTMLButtonElement>(".zoom-reset");
  const chartId = wrapper.dataset.chartId;
  const revision = wrapper.dataset.zoomRevision;
  const rawBounds = wrapper.dataset.zoomBounds;
  if (!graph || !button || !chartId || !revision || !rawBounds || !window.Plotly) return;
  attached.add(wrapper);
  const bounds = JSON.parse(rawBounds) as ZoomBounds & { xKind: AxisKind };
  const xKind = bounds.xKind;
  const key = `${chartId}:${revision}`;
  for (const existing of [...registry.keys()]) if (existing.startsWith(`${chartId}:`) && existing !== key) registry.delete(existing);
  let current = registry.get(key)?.ranges ?? cloneRanges(bounds);

  const updateButton = () => {
    const zoomed = !rangesEqual(current, bounds);
    button.classList.toggle("is-visible", zoomed);
    button.disabled = !zoomed;
    button.tabIndex = zoomed ? 0 : -1;
    registry.set(key, { ranges: current, zoomed });
  };
  const updateRanges = (ranges: Pick<ZoomBounds, "x" | "y">) => {
    current = ranges;
    updateButton();
    apply(graph, ranges, xKind);
  };
  button.addEventListener("click", () => updateRanges(cloneRanges(bounds)));
  graph.on("plotly_relayout", (event) => {
    const next = { x: { ...current.x }, y: { ...current.y } };
    if (event["xaxis.autorange"] === true) next.x = { ...bounds.x };
    if (event["yaxis.autorange"] === true) next.y = { ...bounds.y };
    const xMin = value(event["xaxis.range[0]"], xKind);
    const xMax = value(event["xaxis.range[1]"], xKind);
    const yMin = value(event["yaxis.range[0]"], "number");
    const yMax = value(event["yaxis.range[1]"], "number");
    if (xMin !== null && xMax !== null) next.x = { min: xMin, max: xMax };
    if (yMin !== null && yMax !== null) next.y = { min: yMin, max: yMax };
    current = next;
    updateButton();
  });
  attachPinchZoom({
    container: wrapper,
    bounds,
    getRanges: () => current,
    plotArea: () => {
      const area = graph.querySelector<SVGElement>(".nsewdrag")?.getBoundingClientRect() ?? graph.getBoundingClientRect();
      return { left: area.left, top: area.top, width: area.width, height: area.height };
    },
    applyRanges: updateRanges,
    setDragMode: (enabled) => { void window.Plotly.relayout(graph, { dragmode: enabled ? "zoom" : false }); },
  });
  updateButton();
  if (registry.has(key) && !rangesEqual(current, bounds)) apply(graph, current, xKind);
}

function scan(): void {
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
