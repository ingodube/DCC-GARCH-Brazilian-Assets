import createPlotlyComponent from "react-plotly.js/factory";
import Plotly from "plotly.js-basic-dist-min";
import type { Config, Data, Layout } from "plotly.js";
import { tr } from "./i18n";
import type { AssetClass, CoreData, Language, Model, ScenarioFamily } from "./types";

const Plot = createPlotlyComponent(Plotly);
export const MODEL_COLORS: Record<Model, string> = { Markowitz: "#172033", "DCC-GARCH": "#0072B2", "aDCC-GJR-GARCH": "#009E73", "aDCC-EGARCH": "#D55E00" };
export const CLASS_COLORS: Record<AssetClass, string> = { Acao: "#173F5F", "ETF bolsa": "#0F6F78", FII: "#658C9C", "ETF renda fixa": "#7A6F9B", Cambio: "#C96A2B", Cripto: "#8A8F98" };
export const RISK_COLORS = { predicted: "#173F5F", realized: "#0F6F78" };

const config: Partial<Config> = { responsive: true, displaylogo: false, displayModeBar: false };
const baseLayout = (height: number): Partial<Layout> => ({
  height, margin: { l: 56, r: 18, t: 52, b: 58 }, paper_bgcolor: "rgba(0,0,0,0)", plot_bgcolor: "rgba(0,0,0,0)",
  font: { family: "Inter, IBM Plex Sans, Segoe UI, sans-serif", color: "#172033", size: 12 },
  hoverlabel: { bgcolor: "white", font: { color: "#172033" } },
});

export function WealthChart({ core, family, language }: { core: CoreData; family: ScenarioFamily; language: Language }) {
  const traces: Data[] = core.models.map((model) => ({
    type: "scatter", mode: "lines", name: model, x: [core.dates[0], ...core.dates], y: [0, ...family.results[model].daily.map((row) => row.wealth - 1)],
    line: { color: MODEL_COLORS[model], width: 2, dash: "solid" }, hovertemplate: `${model}<br>%{x}<br>%{y:.2%}<extra></extra>`,
  }));
  traces.push(
    { type: "scatter", mode: "lines", name: "CDI", x: [core.dates[0], ...core.dates], y: [0, ...core.benchmarks.CDI.map((value) => value - 1)], line: { color: "#7A7A7A", width: 1.5, dash: "dash" }, hovertemplate: "CDI<br>%{x}<br>%{y:.2%}<extra></extra>" },
    { type: "scatter", mode: "lines", name: "IPCA+6%", x: [core.dates[0], ...core.dates], y: [0, ...core.benchmarks.IPCA_mais_6.map((value) => value - 1)], line: { color: "#8E6A8A", width: 1.5, dash: "dot" }, hovertemplate: "IPCA+6%<br>%{x}<br>%{y:.2%}<extra></extra>" },
  );
  return <Plot className="plot" style={{ width: "100%", height: "470px" }} data={traces} layout={{ ...baseLayout(470), title: { text: tr(language, "overview.wealth_title"), x: 0, xanchor: "left", font: { size: 18 } }, xaxis: { showgrid: false, linecolor: "#e7e9ed" }, yaxis: { title: { text: tr(language, "overview.wealth_y") }, tickformat: ".0%", gridcolor: "#e7e9ed" }, legend: { orientation: "h", y: -0.2, x: 0 } }} config={config} useResizeHandler />;
}

export function PerformanceChart({ core, family, language }: { core: CoreData; family: ScenarioFamily; language: Language }) {
  const data: Data[] = core.models.map((model) => ({ type: "scatter", mode: "text+markers", name: model, x: [family.results[model].metrics.annualized_volatility], y: [family.results[model].metrics.annualized_return_net], text: [model], textposition: "top center", marker: { size: 12, color: MODEL_COLORS[model] }, hovertemplate: `${model}<br>${tr(language, "metrics.volatility")}: %{x:.2%}<br>${tr(language, "metrics.net_return")}: %{y:.2%}<extra></extra>` }));
  return <Plot className="plot" style={{ width: "100%", height: "450px" }} data={data} layout={{ ...baseLayout(450), title: { text: tr(language, "performance.scatter_title"), x: 0, xanchor: "left", font: { size: 18 } }, showlegend: false, xaxis: { title: { text: tr(language, "metrics.volatility") }, tickformat: ".0%", gridcolor: "#e7e9ed" }, yaxis: { title: { text: tr(language, "metrics.net_return") }, tickformat: ".0%", gridcolor: "#e7e9ed" } }} config={config} useResizeHandler />;
}

export function AllocationChart({ core, family, model, language }: { core: CoreData; family: ScenarioFamily; model: Model; language: Language }) {
  const rows = family.results[model].weights;
  const date = rows.reduce((latest, row) => row.rebalance_date > latest ? row.rebalance_date : latest, "");
  const values = core.class_order.map((className) => rows.filter((row) => row.rebalance_date === date && row.class === className).reduce((sum, row) => sum + row.target_weight, 0));
  const data: Data[] = [{ type: "pie", labels: core.class_order.map((className) => tr(language, `class.${className}`)), values, hole: 0.58, sort: false, marker: { colors: core.class_order.map((className) => CLASS_COLORS[className]), line: { color: "#fbfbfa", width: 1 } }, textinfo: "percent", textposition: "inside", hovertemplate: `${model}<br>%{label}: %{value:.2%}<extra></extra>` }];
  return <Plot className="plot donut" style={{ width: "100%", height: "340px" }} data={data} layout={{ ...baseLayout(340), title: { text: model, x: 0.5, xanchor: "center", font: { size: 15 } }, margin: { l: 10, r: 10, t: 48, b: 10 }, showlegend: false }} config={{ ...config, displayModeBar: false }} useResizeHandler />;
}

export function RiskChart({ family, model, language }: { family: ScenarioFamily; model: Model; language: Language }) {
  const rows = family.results[model].risk;
  const data: Data[] = [
    { type: "bar", x: rows.map((row) => row.rebalance_date), y: rows.map((row) => row.predicted_annualized_volatility), name: tr(language, "risk.predicted"), marker: { color: RISK_COLORS.predicted }, hovertemplate: `${tr(language, "risk.predicted")}: %{y:.2%}<extra></extra>` },
    { type: "bar", x: rows.map((row) => row.rebalance_date), y: rows.map((row) => row.realized_annualized_volatility), name: tr(language, "risk.realized"), marker: { color: RISK_COLORS.realized }, hovertemplate: `${tr(language, "risk.realized")}: %{y:.2%}<extra></extra>` },
  ];
  return <Plot className="plot" style={{ width: "100%", height: "350px" }} data={data} layout={{ ...baseLayout(350), title: { text: model, x: 0.5, xanchor: "center", font: { size: 15 } }, barmode: "group", showlegend: false, xaxis: { showgrid: false }, yaxis: { tickformat: ".0%", gridcolor: "#e7e9ed" } }} config={config} useResizeHandler />;
}
