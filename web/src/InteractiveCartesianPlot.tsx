import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import createPlotlyComponent from "react-plotly.js/factory";
import Plotly from "plotly.js-basic-dist-min";
import type { Config, Data, Layout, PlotlyHTMLElement, PlotRelayoutEvent } from "plotly.js";
import { tr } from "./i18n";
import {
  attachTouchInteractions,
  hoverPointsAtX,
  nearestSeriesXValue,
  plotlyRangeUpdate,
  rangesEqual,
  xValueAtScreenPoint,
  type AxisKind,
  type InteractionMode,
  type NumericRange,
  type ScreenPoint,
  type XSeries,
  type ZoomBounds,
} from "./touchZoom";
import type { Language } from "./types";

const Plot = createPlotlyComponent(Plotly);

interface InteractiveCartesianPlotProps {
  chartId: string;
  revisionKey: string;
  language: Language;
  data: Data[];
  layout: Partial<Layout>;
  config: Partial<Config>;
  bounds: ZoomBounds;
  xKind: AxisKind;
  height: number;
  interactionMode?: InteractionMode;
}

interface PlotlyFxApi {
  hover: (graph: PlotlyHTMLElement, points: Array<{ curveNumber: number; pointNumber: number }>) => void;
  unhover?: (graph: PlotlyHTMLElement) => void;
}

const plotlyFx = (Plotly as unknown as { Fx: PlotlyFxApi }).Fx;

function plotlyIsReady(graph: PlotlyHTMLElement): boolean {
  return Boolean((graph as unknown as { _fullLayout?: { _hoverlayer?: unknown } })._fullLayout?._hoverlayer);
}

function cloneRanges(bounds: ZoomBounds): Pick<ZoomBounds, "x" | "y"> {
  return { x: { ...bounds.x }, y: { ...bounds.y } };
}

function serializeRange(range: NumericRange, kind: AxisKind): [number | string, number | string] {
  return kind === "date"
    ? [new Date(range.min).toISOString(), new Date(range.max).toISOString()]
    : [range.min, range.max];
}

function numericValue(value: unknown, kind: AxisKind): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (kind === "date" && typeof value === "string") {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  if (typeof value === "string") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function rangesFromRelayout(
  event: Readonly<PlotRelayoutEvent>,
  current: Pick<ZoomBounds, "x" | "y">,
  bounds: ZoomBounds,
  xKind: AxisKind,
): Pick<ZoomBounds, "x" | "y"> {
  const update = event as Record<string, unknown>;
  const next = { x: { ...current.x }, y: { ...current.y } };
  if (update["xaxis.autorange"] === true) next.x = { ...bounds.x };
  if (update["yaxis.autorange"] === true) next.y = { ...bounds.y };
  const xMin = numericValue(update["xaxis.range[0]"], xKind);
  const xMax = numericValue(update["xaxis.range[1]"], xKind);
  const yMin = numericValue(update["yaxis.range[0]"], "number");
  const yMax = numericValue(update["yaxis.range[1]"], "number");
  if (xMin !== null && xMax !== null) next.x = { min: xMin, max: xMax };
  if (yMin !== null && yMax !== null) next.y = { min: yMin, max: yMax };
  return next;
}

export function InteractiveCartesianPlot({
  chartId, revisionKey, language, data, layout, config, bounds, xKind, height, interactionMode = "pinch",
}: InteractiveCartesianPlotProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const graphRef = useRef<PlotlyHTMLElement | null>(null);
  const revisionRef = useRef("");
  const boundsKey = `${bounds.x.min}:${bounds.x.max}:${bounds.y.min}:${bounds.y.max}`;
  const boundsKeyRef = useRef("");
  const rangesRef = useRef(cloneRanges(bounds));
  const selectedXRef = useRef<number | null>(null);
  const [graphElement, setGraphElement] = useState<PlotlyHTMLElement | null>(null);
  const [zoomed, setZoomed] = useState(false);

  if (revisionRef.current !== revisionKey || boundsKeyRef.current !== boundsKey) {
    revisionRef.current = revisionKey;
    boundsKeyRef.current = boundsKey;
    rangesRef.current = cloneRanges(bounds);
  }

  const plotArea = useCallback(() => {
    const graph = graphRef.current;
    const plot = graph?.querySelector<SVGElement>(".nsewdrag")?.getBoundingClientRect()
      ?? graph?.getBoundingClientRect()
      ?? { left: 0, top: 0, width: 1, height: 1 };
    return { left: plot.left, top: plot.top, width: plot.width, height: plot.height };
  }, []);

  const hideInspection = useCallback(() => {
    const graph = graphRef.current;
    if (!graph || !plotlyFx || !plotlyIsReady(graph)) return;
    if (plotlyFx.unhover) plotlyFx.unhover(graph);
    else plotlyFx.hover(graph, []);
  }, []);

  const renderInspection = useCallback(() => {
    const graph = graphRef.current;
    const selectedX = selectedXRef.current;
    if (!graph || selectedX === null || !plotlyFx || !plotlyIsReady(graph)) return;
    const visible = rangesRef.current.x;
    if (selectedX < visible.min || selectedX > visible.max) {
      hideInspection();
      return;
    }
    plotlyFx.hover(graph, hoverPointsAtX(data as unknown as XSeries[], selectedX, xKind));
  }, [data, hideInspection, xKind]);

  const clearInspection = useCallback(() => {
    selectedXRef.current = null;
    hideInspection();
  }, [hideInspection]);

  const inspectAt = useCallback((point: ScreenPoint) => {
    const target = xValueAtScreenPoint(point, rangesRef.current.x, plotArea());
    selectedXRef.current = nearestSeriesXValue(data[0] as unknown as XSeries | undefined, target, xKind);
    renderInspection();
  }, [data, plotArea, renderInspection, xKind]);

  useEffect(() => {
    setZoomed(false);
    clearInspection();
  }, [revisionKey, boundsKey, clearInspection]);

  const resetZoom = () => {
    const graph = graphRef.current;
    rangesRef.current = cloneRanges(bounds);
    setZoomed(false);
    clearInspection();
    if (!graph) return;
    void Plotly.relayout(graph, plotlyRangeUpdate(bounds, xKind) as unknown as Partial<Layout>);
  };

  useEffect(() => {
    const container = containerRef.current;
    if (!container || !graphElement) return undefined;
    return attachTouchInteractions({
      container,
      bounds,
      interactionMode,
      getRanges: () => rangesRef.current,
      plotArea,
      applyRanges: (ranges) => {
        rangesRef.current = ranges;
        setZoomed(!rangesEqual(ranges, bounds));
        void Plotly.relayout(graphElement, plotlyRangeUpdate(ranges, xKind) as unknown as Partial<Layout>)
          .then(() => renderInspection());
      },
      setDragMode: (enabled) => { void Plotly.relayout(graphElement, { dragmode: enabled ? "zoom" : false }); },
      inspectAt,
      clearInspection,
    });
  }, [bounds, boundsKey, clearInspection, graphElement, inspectAt, interactionMode, plotArea, renderInspection, xKind]);

  const renderedLayout = useMemo<Partial<Layout>>(() => ({
    ...layout,
    dragmode: "zoom",
    uirevision: revisionKey,
    xaxis: { ...layout.xaxis, type: xKind === "number" ? "linear" : xKind, range: serializeRange(rangesRef.current.x, xKind), autorange: false },
    yaxis: { ...layout.yaxis, range: serializeRange(rangesRef.current.y, "number"), autorange: false },
  }), [layout, revisionKey, xKind]);

  return <div ref={containerRef} className="interactive-plot" data-chart-id={chartId}>
    <div className="zoom-toolbar">
      <button
        type="button"
        className={`zoom-reset${zoomed ? " is-visible" : ""}`}
        onClick={resetZoom}
        disabled={!zoomed}
        tabIndex={zoomed ? 0 : -1}
        aria-label={tr(language, "chart.reset_zoom_accessible")}
      >{tr(language, "chart.reset_zoom")}</button>
    </div>
    <Plot
      divId={chartId}
      className="plot"
      style={{ width: "100%", height: `${height}px` }}
      data={data}
      layout={renderedLayout}
      config={{ ...config, doubleClick: "reset", scrollZoom: false }}
      useResizeHandler
      onInitialized={(_figure, graph) => {
        const element = graph as PlotlyHTMLElement;
        graphRef.current = element;
        setGraphElement(element);
      }}
      onUpdate={(_figure, graph) => {
        graphRef.current = graph as PlotlyHTMLElement;
        window.requestAnimationFrame(renderInspection);
      }}
      onDoubleClick={clearInspection}
      onRelayout={(event) => {
        const next = rangesFromRelayout(event, rangesRef.current, bounds, xKind);
        rangesRef.current = next;
        setZoomed(!rangesEqual(next, bounds));
      }}
    />
    <span className="sr-only">{tr(language, interactionMode === "time-series" ? "chart.time_series_touch_instruction" : "chart.pinch_instruction")}</span>
  </div>;
}
