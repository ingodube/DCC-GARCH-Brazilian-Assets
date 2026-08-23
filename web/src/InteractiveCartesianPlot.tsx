import { useEffect, useMemo, useRef, useState } from "react";
import createPlotlyComponent from "react-plotly.js/factory";
import Plotly from "plotly.js-basic-dist-min";
import type { Config, Data, Layout, PlotlyHTMLElement, PlotRelayoutEvent } from "plotly.js";
import { tr } from "./i18n";
import { attachPinchZoom, rangesEqual, type AxisKind, type NumericRange, type ZoomBounds } from "./touchZoom";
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
  chartId, revisionKey, language, data, layout, config, bounds, xKind, height,
}: InteractiveCartesianPlotProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const graphRef = useRef<PlotlyHTMLElement | null>(null);
  const revisionRef = useRef("");
  const boundsKey = `${bounds.x.min}:${bounds.x.max}:${bounds.y.min}:${bounds.y.max}`;
  const boundsKeyRef = useRef("");
  const rangesRef = useRef(cloneRanges(bounds));
  const [graphElement, setGraphElement] = useState<PlotlyHTMLElement | null>(null);
  const [zoomed, setZoomed] = useState(false);

  if (revisionRef.current !== revisionKey || boundsKeyRef.current !== boundsKey) {
    revisionRef.current = revisionKey;
    boundsKeyRef.current = boundsKey;
    rangesRef.current = cloneRanges(bounds);
  }

  useEffect(() => {
    setZoomed(false);
  }, [revisionKey, boundsKey]);

  const resetZoom = () => {
    const graph = graphRef.current;
    rangesRef.current = cloneRanges(bounds);
    setZoomed(false);
    if (!graph) return;
    void Plotly.relayout(graph, {
      xaxis: { range: serializeRange(bounds.x, xKind), autorange: false },
      yaxis: { range: serializeRange(bounds.y, "number"), autorange: false },
    });
  };

  useEffect(() => {
    const container = containerRef.current;
    if (!container || !graphElement) return undefined;
    return attachPinchZoom({
      container,
      bounds,
      getRanges: () => rangesRef.current,
      plotArea: () => {
        const plot = graphElement.querySelector<SVGElement>(".nsewdrag")?.getBoundingClientRect()
          ?? graphElement.getBoundingClientRect();
        return { left: plot.left, top: plot.top, width: plot.width, height: plot.height };
      },
      applyRanges: (ranges) => {
        rangesRef.current = ranges;
        setZoomed(!rangesEqual(ranges, bounds));
        void Plotly.relayout(graphElement, {
          xaxis: { range: serializeRange(ranges.x, xKind), autorange: false },
          yaxis: { range: serializeRange(ranges.y, "number"), autorange: false },
        });
      },
      setDragMode: (enabled) => { void Plotly.relayout(graphElement, { dragmode: enabled ? "zoom" : false }); },
    });
  }, [bounds, boundsKey, graphElement, xKind]);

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
      onRelayout={(event) => {
        const next = rangesFromRelayout(event, rangesRef.current, bounds, xKind);
        rangesRef.current = next;
        setZoomed(!rangesEqual(next, bounds));
      }}
    />
    <span className="sr-only">{tr(language, "chart.pinch_instruction")}</span>
  </div>;
}
