import { useEffect, useMemo, useRef, useState } from "react";
import { AllocationChart, CLASS_COLORS, PerformanceChart, RISK_COLORS, RiskChart, WealthChart } from "./charts";
import { loadCore, loadFrequency } from "./data";
import { formatNumber, formatPercent, initialLanguage, tr } from "./i18n";
import { scenarioKey, validateCapacity } from "./analytics";
import type { AssetClass, CoreData, Language, Model, Page, ScenarioConfig, ScenarioFamily, WorkerResponse } from "./types";
import "./styles.css";
import { AuthorCard } from "./AuthorCard";

const NAVIGATION: Page[] = ["overview", "performance", "allocation", "risk", "methodology"];
const METRICS = [
  ["metrics.net_return", "cumulative_return_net"], ["metrics.volatility", "annualized_volatility"],
  ["metrics.sharpe", "sharpe_cdi"], ["metrics.drawdown", "max_drawdown"],
] as const;

function defaultConfig(core: CoreData): ScenarioConfig {
  return { frequency: "Estatico", mean_id: "BL_moderado_liquidez", cost_scenario: "base", asset_cap: core.asset_cap, class_caps: { ...core.class_caps } };
}

function Info({ language, textKey }: { language: Language; textKey: string }) {
  return <span className="info-wrap"><button type="button" className="info-icon" aria-label={tr(language, "accessibility.more_info")}>i</button><span className="info-tooltip" role="tooltip">{tr(language, textKey)}</span></span>;
}

function SharedLegend({ variant, label, items }: { variant: "allocation" | "risk"; label: string; items: Array<[string, string]> }) {
  return <div className={`shared-legend ${variant}-legend`} role="list" aria-label={label}>{items.map(([text, color]) => <span className="legend-item" role="listitem" key={text}><span className="legend-swatch" style={{ backgroundColor: color }} aria-hidden="true" /> <span>{text}</span></span>)}</div>;
}

function MetricsMatrix({ core, family, language }: { core: CoreData; family: ScenarioFamily; language: Language }) {
  return <div className="metric-strip">{METRICS.map(([labelKey, metric]) => <div className="metric-item" key={metric}><div className="metric-label-row"><span>{tr(language, labelKey)}</span>{metric === "max_drawdown" && <Info language={language} textKey="help.drawdown" />}</div>{core.models.map((model) => <div className="metric-row" key={model}><span>{model}</span><strong>{metric === "sharpe_cdi" ? formatNumber(language, family.results[model].metrics[metric]) : formatPercent(language, family.results[model].metrics[metric])}</strong></div>)}</div>)}</div>;
}

function Settings({ core, language, config, setConfig, run, reset, busy, message }: { core: CoreData; language: Language; config: ScenarioConfig; setConfig: (value: ScenarioConfig) => void; run: () => void; reset: () => void; busy: boolean; message: string }) {
  const updateCap = (className: AssetClass, value: number) => setConfig({ ...config, class_caps: { ...config.class_caps, [className]: value / 100 } });
  return <aside className="scenario-panel">
    <h2>{tr(language, "scenario.title")}</h2>
    <label className="select-label" htmlFor="frequency"><span>{tr(language, "scenario.frequency")}</span><Info language={language} textKey="help.frequency" /></label>
    <select id="frequency" value={config.frequency} onChange={(event) => setConfig({ ...config, frequency: event.target.value as ScenarioConfig["frequency"] })}>{core.frequencies.map((value) => <option key={value} value={value}>{tr(language, `frequency.${value}`)}</option>)}</select>
    <label className="select-label" htmlFor="mean"><span>{tr(language, "scenario.mean")}</span><Info language={language} textKey="help.mean" /></label>
    <select id="mean" value={config.mean_id} onChange={(event) => setConfig({ ...config, mean_id: event.target.value })}>{core.means.map((value) => <option key={value} value={value}>{tr(language, `mean.${value}.label`)}</option>)}</select>
    <label className="select-label" htmlFor="cost"><span>{tr(language, "scenario.cost")}</span><Info language={language} textKey="help.cost" /></label>
    <select id="cost" value={config.cost_scenario} onChange={(event) => setConfig({ ...config, cost_scenario: event.target.value as ScenarioConfig["cost_scenario"] })}>{(["baixo", "base", "alto"] as const).map((value) => <option key={value} value={value}>{tr(language, `cost.${value}`)}</option>)}</select>
    <h3>{tr(language, "scenario.class_limits")} <Info language={language} textKey="help.limits" /></h3>
    {core.class_order.map((className) => <div className="range-control" key={className}><div><label htmlFor={`cap-${className}`}>{tr(language, `class.${className}`)} <Info language={language} textKey={`help.class.${className}`} /></label><output>{Math.round(config.class_caps[className] * 100)}%</output></div><input id={`cap-${className}`} type="range" min="0" max="100" step="1" value={Math.round(config.class_caps[className] * 100)} onChange={(event) => updateCap(className, Number(event.target.value))} /></div>)}
    <div className="range-control"><div><label htmlFor="asset-cap">{tr(language, "scenario.asset_cap")}</label><output>{Math.round(config.asset_cap * 100)}%</output></div><input id="asset-cap" type="range" min="1" max="100" step="1" value={Math.round(config.asset_cap * 100)} onChange={(event) => setConfig({ ...config, asset_cap: Number(event.target.value) / 100 })} /></div>
    <div className="scenario-message" role="status" aria-live="polite">{message}</div>
    <button className="primary-action" type="button" disabled={busy} onClick={run}>{busy ? tr(language, "scenario.running") : tr(language, "scenario.apply")}</button>
    <button className="text-action" type="button" disabled={busy} onClick={reset}>{tr(language, "scenario.reset")}</button>
  </aside>;
}

function Overview({ core, family, language }: { core: CoreData; family: ScenarioFamily; language: Language }) {
  const returns = core.models.map((model) => family.results[model].metrics.cumulative_return_net);
  const risks = core.models.map((model) => family.results[model].metrics.annualized_volatility);
  return <section><h1>{tr(language, "overview.title")}</h1><p className="lead">{tr(language, "overview.summary_family", { return_min: formatPercent(language, Math.min(...returns)), return_max: formatPercent(language, Math.max(...returns)), risk_min: formatPercent(language, Math.min(...risks)), risk_max: formatPercent(language, Math.max(...risks)) })}</p><MetricsMatrix core={core} family={family} language={language} /><div className="figure-block"><WealthChart core={core} family={family} language={language} /></div><p className="method-note">{tr(language, "scenario.compare_note")}</p></section>;
}

function Performance({ core, family, language }: { core: CoreData; family: ScenarioFamily; language: Language }) {
  const rows = [
    ["metrics.net_return", "cumulative_return_net", true], ["metrics.volatility", "annualized_volatility", true], ["metrics.sharpe", "sharpe_cdi", false],
    ["metrics.sortino", "sortino_cdi", false], ["metrics.drawdown", "max_drawdown", true], ["metrics.calmar", "calmar", false], ["metrics.var95", "var_95", true], ["metrics.es95", "es_95", true],
  ] as const;
  return <section><h1>{tr(language, "performance.title")}</h1><div className="figure-block"><PerformanceChart core={core} family={family} language={language} /></div><h2>{tr(language, "performance.table_title")}</h2><div className="table-wrap"><table><thead><tr><th>{tr(language, "table.metric")}</th>{core.models.map((model) => <th key={model}>{model}</th>)}</tr></thead><tbody>{rows.map(([label, key, percent]) => <tr key={key}><td>{tr(language, label)}</td>{core.models.map((model) => <td key={model}>{percent ? formatPercent(language, family.results[model].metrics[key]) : formatNumber(language, family.results[model].metrics[key])}</td>)}</tr>)}</tbody></table></div></section>;
}

function Allocation({ core, family, language }: { core: CoreData; family: ScenarioFamily; language: Language }) {
  const latest = Object.fromEntries(core.models.map((model) => [model, family.results[model].weights.reduce((date, row) => row.rebalance_date > date ? row.rebalance_date : date, "")])) as Record<Model, string>;
  const assets = [...core.assets].sort((a, b) => Math.max(...core.models.map((model) => family.results[model].weights.find((row) => row.rebalance_date === latest[model] && row.asset === b.asset)?.target_weight ?? 0)) - Math.max(...core.models.map((model) => family.results[model].weights.find((row) => row.rebalance_date === latest[model] && row.asset === a.asset)?.target_weight ?? 0)));
  return <section><h1>{tr(language, "allocation.title")}</h1><h2>{tr(language, "allocation.class_title")}</h2><div className="method-grid">{core.models.map((model) => <div className="figure-block" key={model}><AllocationChart core={core} family={family} model={model} language={language} /></div>)}</div><SharedLegend variant="allocation" label={tr(language, "accessibility.allocation_legend")} items={core.class_order.map((className) => [tr(language, `class.${className}`), CLASS_COLORS[className]])} /><div className="metric-strip compact">{[["allocation.hhi", "average_hhi"], ["allocation.effective_assets", "minimum_effective_assets"], ["allocation.max_weight", "maximum_weight"], ["metrics.cost", "total_cost_fraction"]].map(([label, key]) => <div className="metric-item" key={key}><div className="metric-label-row"><span>{tr(language, label)}</span></div>{core.models.map((model) => <div className="metric-row" key={model}><span>{model}</span><strong>{key.includes("weight") || key.includes("cost") ? formatPercent(language, family.results[model].metrics[key]) : formatNumber(language, family.results[model].metrics[key])}</strong></div>)}</div>)}</div><h2>{tr(language, "allocation.weights_title")}</h2><div className="table-wrap weights"><table><thead><tr><th>{tr(language, "allocation.asset")}</th><th>{tr(language, "allocation.class")}</th>{core.models.map((model) => <th key={model}>{model}</th>)}</tr></thead><tbody>{assets.map((asset) => <tr key={asset.asset}><td>{asset.original_ticker}</td><td>{tr(language, `class.${asset.class}`)}</td>{core.models.map((model) => <td key={model}>{formatPercent(language, family.results[model].weights.find((row) => row.rebalance_date === latest[model] && row.asset === asset.asset)?.target_weight ?? 0)}</td>)}</tr>)}</tbody></table></div></section>;
}

function Risk({ core, family, language }: { core: CoreData; family: ScenarioFamily; language: Language }) {
  return <section><h1>{tr(language, "risk.title")}</h1><div className="heading-row"><h2>{tr(language, "risk.predicted_vs_realized")}</h2><Info language={language} textKey="help.risk_volatility" /></div><div className="method-grid">{core.models.map((model) => <div className="figure-block" key={model}><RiskChart family={family} model={model} language={language} /></div>)}</div><SharedLegend variant="risk" label={tr(language, "accessibility.risk_legend")} items={[[tr(language, "risk.predicted"), RISK_COLORS.predicted], [tr(language, "risk.realized"), RISK_COLORS.realized]]} /></section>;
}

function Methodology({ language }: { language: Language }) {
  return <section className="methodology"><h1>{tr(language, "methodology.title")}</h1><p className="lead">{tr(language, "methodology.body")}</p><hr /><p>{tr(language, "methodology.scope")}</p><p>{tr(language, "methodology.validation")}</p></section>;
}

export default function App() {
  const [core, setCore] = useState<CoreData | null>(null);
  const [language, setLanguage] = useState<Language>(initialLanguage);
  const [page, setPage] = useState<Page>("overview");
  const [config, setConfig] = useState<ScenarioConfig | null>(null);
  const [family, setFamily] = useState<ScenarioFamily | null>(null);
  const [busy, setBusy] = useState(false);
  const [messageKey, setMessageKey] = useState("");
  const [progress, setProgress] = useState({ current: 0, total: 4 });
  const workerRef = useRef<Worker | null>(null);
  const cacheRef = useRef(new Map<string, ScenarioFamily>());

  useEffect(() => { loadCore().then((value) => { setCore(value); setConfig(defaultConfig(value)); setFamily(value.default_family); cacheRef.current.set(scenarioKey(defaultConfig(value)), value.default_family); }); }, []);
  useEffect(() => { document.documentElement.lang = language; document.title = tr(language, "app.title"); window.localStorage.setItem("portfolio-language", language); const url = new URL(window.location.href); url.searchParams.set("lang", language); window.history.replaceState(null, "", url); }, [language]);
  useEffect(() => () => workerRef.current?.terminate(), []);
  const message = useMemo(() => busy ? tr(language, "scenario.progress", progress) : messageKey ? tr(language, messageKey) : "", [busy, language, messageKey, progress]);

  if (!core || !config || !family) return <main className="loading">{tr(language, "app.loading")}</main>;
  const run = async () => {
    const capacity = validateCapacity(config, core);
    if (!capacity.feasible) { setMessageKey("scenario.infeasible_capacity"); return; }
    const key = scenarioKey(config);
    const cached = cacheRef.current.get(key);
    if (cached) { setFamily(cached); setMessageKey(""); return; }
    setBusy(true); setMessageKey(""); setProgress({ current: 0, total: 4 });
    try {
      const frequency = await loadFrequency(config.frequency);
      const worker = new Worker(new URL("./solver.worker.ts", import.meta.url), { type: "module" });
      workerRef.current?.terminate(); workerRef.current = worker;
      worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
        if (event.data.kind === "progress") setProgress({ current: event.data.current, total: event.data.total });
        if (event.data.kind === "result") { cacheRef.current.set(key, event.data.family); setFamily(event.data.family); setBusy(false); setMessageKey(""); worker.terminate(); }
        if (event.data.kind === "error") { console.error(event.data.message); setBusy(false); setMessageKey(event.data.message.includes("WebAssembly") ? "scenario.wasm_fallback" : "scenario.error"); worker.terminate(); }
      };
      worker.onerror = (event) => { console.error(event.message); setBusy(false); setMessageKey("scenario.wasm_fallback"); worker.terminate(); };
      worker.postMessage({ kind: "solve", config, core, frequency });
    } catch (error) { console.error(error); setBusy(false); setMessageKey("scenario.error"); }
  };
  const reset = () => { const value = defaultConfig(core); setConfig(value); setFamily(core.default_family); setMessageKey(""); };
  const download = () => {
    const header = ["covariance_model", "date", "gross_return", "net_return", "transaction_cost", "turnover", "wealth"];
    const lines = [header.join(","), ...core.models.flatMap((model) => family.results[model].daily.map((row) => [model, row.date, row.gross_return, row.net_return, row.transaction_cost, row.turnover, row.wealth].join(",")))];
    const link = document.createElement("a"); link.href = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8" })); link.download = language === "en" ? "current_settings_method_daily_returns.csv" : "configuracoes_vigentes_retornos_diarios.csv"; link.click(); URL.revokeObjectURL(link.href);
  };
  const pageContent = page === "overview" ? <Overview core={core} family={family} language={language} /> : page === "performance" ? <Performance core={core} family={family} language={language} /> : page === "allocation" ? <Allocation core={core} family={family} language={language} /> : page === "risk" ? <Risk core={core} family={family} language={language} /> : <Methodology language={language} />;
  return <div className="app-shell"><header className="app-header"><div><div className="brand">{tr(language, "app.title")}</div></div><div className="language-switch" aria-label={tr(language, "accessibility.language")}><button className={language === "en" ? "active" : ""} onClick={() => setLanguage("en")}>English</button><span>|</span><button className={language === "pt-BR" ? "active" : ""} onClick={() => setLanguage("pt-BR")}>Português</button></div></header><nav className="main-nav" aria-label={tr(language, "accessibility.primary_navigation")}>{NAVIGATION.map((name) => <button key={name} className={page === name ? "active" : ""} onClick={() => setPage(name)}>{tr(language, `navigation.${name}`)}</button>)}</nav><div className={`app-body ${page !== "overview" ? "content-only" : ""}`}>{page === "overview" && <Settings core={core} language={language} config={config} setConfig={setConfig} run={run} reset={reset} busy={busy} message={message} />}<main className="main-content">{pageContent}<button className="download" type="button" onClick={download}>{tr(language, "download.csv")}</button></main></div><AuthorCard language={language} /><footer>{tr(language, "disclaimer.simulated_performance")}</footer></div>;
}
