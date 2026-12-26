import createPlotlyComponent from "react-plotly.js/factory";
import Plotly from "plotly.js-cartesian-dist-min";
import type { Config, Data, Layout } from "plotly.js";
import { InteractiveCartesianPlot } from "./InteractiveCartesianPlot";
import { tr } from "./i18n";
import { categoryBounds, dateBounds, numericBounds, type ZoomBounds } from "./touchZoom";
import type { CoreData, Language, Model, ScenarioFamily } from "./types";

const Plot = createPlotlyComponent(Plotly);
import { MODEL_COLORS, CLASS_COLORS, RISK_COLORS } from './palette';
const config: Partial<Config> = { responsive: true, displaylogo: false, displayModeBar: false, showTips: false };
const topLegend: Partial<Layout["legend"]> = {
  orientation: "h", xanchor: "right", x: 1, y: 1.035, yanchor: "bottom", font: { size: 12 },
};
const baseLayout = (height: number): Partial<Layout> => ({
  height, margin: { l: 56, r: 18, t: 52, b: 58 }, paper_bgcolor: "rgba(0,0,0,0)", plot_bgcolor: "rgba(0,0,0,0)",
  font: { family: "Inter, Segoe UI, IBM Plex Sans, sans-serif", color: "#102b42", size: 12 },
  hoverlabel: { bgcolor: "white", bordercolor: "#93acbe", font: { color: "#102b42", size: 12 } },
});

function zoomBounds(x: { min: number; max: number }, y: { min: number; max: number }, xMinimum?: number): ZoomBounds {
  return {
    x,
    y,
    xMinSpan: xMinimum ?? Math.max((x.max - x.min) / 100, Number.EPSILON),
    yMinSpan: Math.max((y.max - y.min) / 100, Number.EPSILON),
  };
}

export function WealthChart({ core, family, language }: { core: CoreData; family: ScenarioFamily; language: Language }) {
  const traces: Data[] = core.models.map((model) => ({
    type: "scatter", mode: "lines", name: model, x: [core.dates[0], ...core.dates], y: [0, ...family.results[model].daily.map((row) => row.wealth - 1)],
    line: { color: MODEL_COLORS[model], width: 2, dash: "solid" },
  }));
  traces.push(
    { type: "scatter", mode: "lines", name: "CDI", x: [core.dates[0], ...core.dates], y: [0, ...core.benchmarks.CDI.map((value) => value - 1)], line: { color: "#7A7A7A", width: 1.5, dash: "dash" } },
    { type: "scatter", mode: "lines", name: "IPCA+6%", x: [core.dates[0], ...core.dates], y: [0, ...core.benchmarks.IPCA_mais_6.map((value) => value - 1)], line: { color: "#8E6A8A", width: 1.5, dash: "dot" } },
  );
  const allY = [
    0,
    ...core.models.flatMap((model) => family.results[model].daily.map((row) => row.wealth - 1)),
    ...core.benchmarks.CDI.map((value) => value - 1),
    ...core.benchmarks.IPCA_mais_6.map((value) => value - 1),
  ];
  return <InteractiveCartesianPlot chartId="wealth-chart" revisionKey={family.family_id} language={language} data={traces} bounds={zoomBounds(dateBounds(core.dates), numericBounds(allY, { includeZero: true }))} xKind="date" interactionMode="time-series" height={360} layout={{ separators: language==='pt-BR'?',.':'.,', ...baseLayout(360), margin: { l: 39, r: 20, t: 48, b: 42 }, hovermode: "x unified", hoverdistance: -1, title: { text: tr(language, "overview.wealth_title"), x: 0, xanchor: "left", font: { size: 18 } }, xaxis: { showgrid: false, automargin: false, tickformatstops: language === "pt-BR" ? [
    { dtickrange: [86400000, "M1"], value: "%d/%m" },
    { dtickrange: ["M1", null], value: "%m/%Y" },
  ] : [], linecolor: "#e7e9ed", hoverformat: language === "pt-BR" ? "%d/%m/%Y" : "%b %d, %Y", showspikes: true, spikemode: "across", spikesnap: "hovered data", spikecolor: "#697386", spikedash: "dot", spikethickness: 1 }, yaxis: { title: { text: tr(language, "overview.wealth_y"), standoff: 2 }, automargin: false, tickformat: ".0%", hoverformat: ".2%", gridcolor: "#e7e9ed" }, legend: topLegend }} config={config} />;
}

export function PerformanceChart({ core, family, language }: { core: CoreData; family: ScenarioFamily; language: Language }) {
  const data: Data[] = core.models.map((model, i) => ({ type: "scatter", mode: "markers", name: model, x: [family.results[model].metrics.annualized_volatility], y: [family.results[model].metrics.annualized_return_net], marker: { symbol: ["circle","square","diamond","triangle-up"][i], size: 12, color: MODEL_COLORS[model] }, hovertemplate: `${model}<br>${tr(language, "metrics.volatility")}: %{x:.2%}<br>${tr(language, "metrics.net_return")}: %{y:.2%}<extra></extra>` }));
  const xValues = core.models.map((model) => family.results[model].metrics.annualized_volatility);
  const yValues = core.models.map((model) => family.results[model].metrics.annualized_return_net);
  return <InteractiveCartesianPlot chartId="performance-chart" revisionKey={family.family_id} language={language} data={data} bounds={zoomBounds(numericBounds(xValues, { padding: 0.18, minimumSpan: 0.01 }), numericBounds(yValues, { padding: 0.18, minimumSpan: 0.01 }))} xKind="number" height={380} layout={{ separators: language==='pt-BR'?',.':'.,', ...baseLayout(380), margin: { l: 70, r: 20, t: 48, b: 62 }, legend: topLegend, title: { text: tr(language, "performance.scatter_title"), x: 0, xanchor: "left", font: { size: 18 } }, showlegend: true, xaxis: { automargin: true, title: { text: tr(language, "metrics.volatility") }, tickformat: ".1%", gridcolor: "#e7e9ed" }, yaxis: { automargin: true, title: { text: tr(language, "metrics.net_return") }, tickformat: ".1%", gridcolor: "#e7e9ed" } }} config={config} />;
}

export function AllocationChart({ core, family, model, language }: { core: CoreData; family: ScenarioFamily; model: Model; language: Language }) {
  const rows = family.results[model].weights;
  const date = rows.reduce((latest, row) => row.rebalance_date > latest ? row.rebalance_date : latest, "");
  const values = core.class_order.map((className) => rows.filter((row) => row.rebalance_date === date && row.class === className).reduce((sum, row) => sum + row.target_weight, 0));
  const data: Data[] = [{ type: "pie", labels: core.class_order.map((className) => tr(language, `class.${className}`)), values, hole: 0.58, sort: false, marker: { colors: core.class_order.map((className) => CLASS_COLORS[className]), line: { color: "#fbfbfa", width: 1 } }, textinfo: "percent", textposition: "inside", hovertemplate: `${model}<br>%{label}: %{value:.2%}<extra></extra>` }];
  return <Plot className="plot donut" style={{ width: "100%", height: "300px" }} data={data} layout={{ separators: language==='pt-BR'?',.':'.,', ...baseLayout(300), title: { text: model, x: 0.5, xanchor: "center", font: { size: 15 } }, margin: { l: 10, r: 10, t: 48, b: 10 }, showlegend: false }} config={{ ...config, displayModeBar: false }} useResizeHandler />;
}

export function RiskChart({ family, model, language }: { family: ScenarioFamily; model: Model; language: Language }) {
  const rows = family.results[model].risk;
  const labels = rows.map(({ rebalance_date }) => {
    const date = new Date(`${rebalance_date}T00:00:00Z`);
    return language === 'pt-BR' ? `${rebalance_date.slice(5,7)}/${date.getUTCFullYear()}`
      : new Intl.DateTimeFormat('en', { month: 'short', year: 'numeric', timeZone: 'UTC' }).format(date);
  });
  const data: Data[] = [
    { type: "bar", x: labels, y: rows.map((row) => row.predicted_annualized_volatility), name: tr(language, "risk.predicted"), marker: { color: RISK_COLORS.predicted }, hovertemplate: `${tr(language, "risk.predicted")}: %{y:.2%}<extra></extra>` },
    { type: "bar", x: labels, y: rows.map((row) => row.realized_annualized_volatility), name: tr(language, "risk.realized"), marker: { color: RISK_COLORS.realized }, hovertemplate: `${tr(language, "risk.realized")}: %{y:.2%}<extra></extra>` },
  ];
  const yValues = Object.values(family.results).flatMap(result=>result.risk.flatMap(row=>[row.predicted_annualized_volatility,row.realized_annualized_volatility]));
  return <InteractiveCartesianPlot chartId={`risk-chart-${model.toLowerCase().replaceAll(/[^a-z0-9]+/g, "-")}`} revisionKey={family.family_id} language={language} data={data} bounds={zoomBounds(categoryBounds(labels.length), {min:0,max:Math.max(.01,...yValues)*1.1}, 1)} xKind="category" height={316} layout={{ separators: language==='pt-BR'?',.':'.,', ...baseLayout(316), margin: { l: 42, r: 14, t: 48, b: rows.length > 4 ? 72 : 40 }, title: { text: model, x: 0.5, xanchor: "center", font: { size: 15 } }, barmode: "group", showlegend: false, xaxis: { showgrid: false, automargin: true, tickangle: rows.length > 4 ? -90 : 0 }, yaxis: { tickformat: ".0%", gridcolor: "#e7e9ed" } }} config={config} />;
}
