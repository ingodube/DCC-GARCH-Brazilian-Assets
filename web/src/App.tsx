import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { CLASS_COLORS, RISK_COLORS } from './palette';
import { KpiMatrix, MethodContent, Simulation, Correlation, Evolution, Info } from './Executive';
import { DEFAULT_ASSETS, readShare, appliedConfig, type ViewState } from './insights';
import { ExportBar } from './ExportBar';
const WealthChart=lazy(()=>import('./charts').then(m=>({default:m.WealthChart})));
const AllocationChart=lazy(()=>import('./charts').then(m=>({default:m.AllocationChart})));
const PerformanceChart=lazy(()=>import('./charts').then(m=>({default:m.PerformanceChart})));
const RiskChart=lazy(()=>import('./charts').then(m=>({default:m.RiskChart})));
import { loadCore, loadFrequency } from "./data";
import { formatNumber, formatPercent, initialLanguage, tr } from "./i18n";
import { scenarioKey, validateCapacity } from "./analytics";
import { defaultConfig, limitMinima, updateLimit } from "./portfolioLimits";
import type { AssetClass, CoreData, Language, Model, Page, ScenarioConfig, ScenarioFamily, WorkerResponse } from "./types";
import { MoneyInput } from './MoneyInput';
import { AuthorCard } from "./AuthorCard";
import "../../dashboard/assets/executive.css";
import "../../dashboard/assets/style.css";

const NAVIGATION: Page[] = ["home", "configuration", "results", "allocation", "risk", "methodology"];

function SharedLegend({ variant, label, items }: { variant: "allocation" | "risk"; label: string; items: Array<[string, string]> }) {
  return <div className={`shared-legend ${variant}-legend`} role="list" aria-label={label}>{items.map(([text, color]) => <span className="legend-item" role="listitem" key={text}><span className="legend-swatch" style={{ backgroundColor: color }} aria-hidden="true" /> <span>{text}</span></span>)}</div>;
}

function Settings({ core, language, config, setConfig, run, reset, busy, message, amountInvalid, amount, setAmount }: { core: CoreData; language: Language; config: ScenarioConfig; setConfig: (value: ScenarioConfig) => void; run: () => void; reset: () => void; busy: boolean; message: string; amountInvalid:boolean; amount:number; setAmount:(v:number)=>void }) {
  const minima = limitMinima(config, core);
  const updateCap = (className: AssetClass, value: number) => setConfig(updateLimit(config, core, className, value));
  return <aside className="scenario-panel">
    <h1>{tr(language, "scenario.title")}</h1>
    <div className="settings-grid">
      <div className="settings-fields">
        <div className="inline-controls"><label htmlFor="simulation-amount">{tr(language,"simulation.amount")}<MoneyInput language={language} amount={amount} onChange={setAmount}/></label></div>
        {amountInvalid && <div className="scenario-message" role="alert">{message}</div>}
        <h2>{tr(language,"scenario.construction")}</h2>
        <label className="select-label" htmlFor="frequency"><span>{tr(language, "scenario.frequency")}</span><Info language={language} textKey="help.frequency" /></label>
        <select id="frequency" value={config.frequency} onChange={(event) => setConfig({ ...config, frequency: event.target.value as ScenarioConfig["frequency"] })}>{core.frequencies.map((value) => <option key={value} value={value}>{tr(language, `frequency.${value}`)}</option>)}</select>
        <label className="select-label" htmlFor="mean"><span>{tr(language, "scenario.mean")}</span><Info language={language} textKey="help.mean" /></label>
        <select id="mean" value={config.mean_id} onChange={(event) => setConfig({ ...config, mean_id: event.target.value })}>{core.means.map((value) => <option key={value} value={value}>{tr(language, `mean.${value}.label`)}</option>)}</select>
        <label className="select-label" htmlFor="cost"><span>{tr(language, "scenario.cost")}</span><Info language={language} textKey="help.cost" /></label>
        <select id="cost" value={config.cost_scenario} onChange={(event) => setConfig({ ...config, cost_scenario: event.target.value as ScenarioConfig["cost_scenario"] })}>{(["baixo", "base", "alto"] as const).map((value) => <option key={value} value={value}>{tr(language, `cost.${value}`)}</option>)}</select>
      </div>
      <div className="settings-limits">
        <h3>{tr(language, "scenario.class_limits")} <Info language={language} textKey="help.limits" /></h3>
        {core.class_order.map((className) => <div className="range-control" key={className}><div><label htmlFor={`cap-${className}`}>{tr(language, `class.${className}`)} <Info language={language} textKey={`help.class.${className}`} /></label><output>{Math.round(config.class_caps[className] * 100)}%</output></div><input id={`cap-${className}`} type="range" min="0" max="100" step="1" aria-describedby={`minimum-${className}`} value={Math.round(config.class_caps[className] * 100)} onChange={(event) => updateCap(className, Number(event.target.value))} /><small className="limit-minimum" id={`minimum-${className}`}>{minima.classMin[className]>0?tr(language,"scenario.minimum",{value:minima.classMin[className]}):""}</small></div>)}
        <div className="range-control"><div><label htmlFor="asset-cap">{tr(language, "scenario.asset_cap")} <Info language={language} textKey="help.asset_cap" /></label><output>{Math.round(config.asset_cap * 100)}%</output></div><input id="asset-cap" type="range" min="0" max="100" step="1" aria-describedby="minimum-asset" value={Math.round(config.asset_cap * 100)} onChange={(event) => setConfig(updateLimit(config, core, "asset", Number(event.target.value)))} /><small className="limit-minimum" id="minimum-asset">{tr(language,"scenario.minimum",{value:minima.assetMin})}</small></div>
      </div>
    </div>
    {!amountInvalid && <div className="scenario-message" role="status" aria-live="polite">{message}</div>}
    <div className="settings-actions">
      <button id="apply-comparison" className="primary-action" type="button" disabled={busy} onClick={run}>{busy ? tr(language, "scenario.running") : tr(language, "scenario.apply")}</button>
      <button className="text-action" type="button" disabled={busy} onClick={reset}>{tr(language, "scenario.reset")}</button>
    </div>
  </aside>;
}

function Home({language,start}: {language:Language;start:()=>void}) {
 return <section className="home-page"><h1>{tr(language,'home.title')}</h1><p>{tr(language,'home.context')}</p><p>{tr(language,'home.models')}</p><button type="button" className="start-card" onClick={start}><strong>{tr(language,'home.start')}</strong></button></section>;
}

function Performance({ core, family, language, view }: { core: CoreData; family: ScenarioFamily; language: Language;view:ViewState }) {
  const rows = [
    ["metrics.net_return", "cumulative_return_net", true], ["metrics.volatility", "annualized_volatility", true], ["metrics.sharpe", "sharpe_cdi", false],
    ["metrics.sortino", "sortino_cdi", false], ["metrics.drawdown", "max_drawdown", true], ["metrics.calmar", "calmar", false], ["metrics.var95", "var_95", true], ["metrics.es95", "es_95", true],
  ] as const;
  return <section className="performance-page">
    <h1>{tr(language, "performance.title")}</h1>
    <div className="figure-block wealth-figure"><h2>{tr(language, "overview.wealth_title")}</h2><div className="axis-caption">{tr(language, "overview.wealth_y")}</div><WealthChart core={core} family={family} language={language}/></div>
    <KpiMatrix family={family} language={language}/>
    <Simulation core={core} family={family} language={language} view={view} />
    <div className="figure-block scatter-figure"><h2>{tr(language, "performance.scatter_title")}</h2><PerformanceChart core={core} family={family} language={language} /></div>
    <h2>{tr(language, "performance.table_title")}</h2>
    <div className="table-wrap metric-detail" tabIndex={0}><table><thead><tr><th>{tr(language, "table.metric")}</th>{core.models.map((model) => <th key={model}>{model}</th>)}</tr></thead><tbody>{rows.map(([label, key, percent]) => <tr key={key}><td>{tr(language, label)}</td>{core.models.map((model) => <td key={model}>{percent ? formatPercent(language, family.results[model].metrics[key]) : formatNumber(language, family.results[model].metrics[key])}</td>)}</tr>)}</tbody></table></div></section>;
}

function Allocation({ core, family, language }: { core: CoreData; family: ScenarioFamily; language: Language }) {
  const [evolution,setEvolution]=useState(false);
  const latest = Object.fromEntries(core.models.map((model) => [model, family.results[model].weights.reduce((date, row) => row.rebalance_date > date ? row.rebalance_date : date, "")])) as Record<Model, string>;
  const assets = [...core.assets].sort((a, b) => Math.max(...core.models.map((model) => family.results[model].weights.find((row) => row.rebalance_date === latest[model] && row.asset === b.asset)?.target_weight ?? 0)) - Math.max(...core.models.map((model) => family.results[model].weights.find((row) => row.rebalance_date === latest[model] && row.asset === a.asset)?.target_weight ?? 0)));
  return <section className="allocation-page"><h1>{tr(language, "allocation.title")}</h1><div className="view-toggle"><button onClick={()=>setEvolution(false)} aria-pressed={!evolution}>{tr(language,"allocation.latest")}</button><button onClick={()=>setEvolution(true)} aria-pressed={evolution}>{tr(language,"allocation.evolution")}</button></div>{evolution?<Evolution core={core} family={family} language={language}/>:<><h2>{tr(language, "allocation.class_title")}</h2><div className="method-grid">{core.models.map((model) => <div className="figure-block" key={model}><AllocationChart core={core} family={family} model={model} language={language} /></div>)}</div></>}<SharedLegend variant="allocation" label={tr(language, "accessibility.allocation_legend")} items={core.class_order.map((className) => [tr(language, `class.${className}`), CLASS_COLORS[className]])} /><div className="metric-strip compact">{[["allocation.hhi", "average_hhi"], ["allocation.effective_assets", "minimum_effective_assets"], ["allocation.max_weight", "maximum_weight"], ["metrics.cost", "total_cost_fraction"]].map(([label, key]) => <div className="metric-item" key={key}><div className="metric-label-row"><span>{tr(language, label)}</span></div>{core.models.map((model) => <div className="metric-row" key={model}><span>{model}</span><strong>{key.includes("weight") || key.includes("cost") ? formatPercent(language, family.results[model].metrics[key]) : formatNumber(language, family.results[model].metrics[key])}</strong></div>)}</div>)}</div><h2>{tr(language, "allocation.weights_title")}</h2><div className="table-wrap weights" tabIndex={0}><table><thead><tr><th>{tr(language, "allocation.asset")}</th><th>{tr(language, "allocation.class")}</th>{core.models.map((model) => <th key={model}>{model}</th>)}</tr></thead><tbody>{assets.map((asset) => <tr key={asset.asset}><td>{asset.original_ticker}</td><td>{tr(language, `class.${asset.class}`)}</td>{core.models.map((model) => <td key={model}>{formatPercent(language, family.results[model].weights.find((row) => row.rebalance_date === latest[model] && row.asset === asset.asset)?.target_weight ?? 0)}</td>)}</tr>)}</tbody></table></div></section>;
}

function Risk({ core, family, language,view,setView }: { core: CoreData; family: ScenarioFamily; language: Language;view:ViewState;setView:(v:ViewState)=>void }) {
  return <section className="risk-page"><h1>{tr(language, "risk.title")}</h1><Correlation core={core} family={family} language={language} view={view} setView={setView}/><div className="heading-row"><h2>{tr(language, "risk.predicted_vs_realized")}</h2><Info language={language} textKey="help.risk_volatility" /></div><div className="method-grid">{core.models.map((model) => <div className="figure-block" key={model}><RiskChart family={family} model={model} language={language} /></div>)}</div><SharedLegend variant="risk" label={tr(language, "accessibility.risk_legend")} items={[[tr(language, "risk.predicted"), RISK_COLORS.predicted], [tr(language, "risk.realized"), RISK_COLORS.realized]]} /></section>;
}

function Methodology({ language }: { language: Language }) {
  return <section className="methodology"><h1>{tr(language, "methodology.title")}</h1><p className="lead">{tr(language, "methodology.body")}</p><hr /><p>{tr(language, "methodology.scope")}</p><p>{tr(language, "methodology.validation")}</p><MethodContent language={language} version={__BUILD_VERSION__}/></section>;
}

export default function App() {
  const [core, setCore] = useState<CoreData | null>(null);
  const [language, setLanguage] = useState<Language>(initialLanguage);
  const [page, setPage] = useState<Page>("home");
  useLayoutEffect(() => { window.scrollTo(0, 0); }, [page]);
  const [config, setConfig] = useState<ScenarioConfig | null>(null);
  const [family, setFamily] = useState<ScenarioFamily | null>(null);
  const [busy, setBusy] = useState(false);
  const [messageKey, setMessageKey] = useState("");
  const [progress, setProgress] = useState({ current: 0, total: 4 });
  const [view,setView]=useState<ViewState>({amount:100000,start:'2025-01-02',model:'DCC-GARCH',assets:DEFAULT_ASSETS,step:0});
  const [appliedView,setAppliedView]=useState<ViewState|null>(null);
  const [loadError,setLoadError]=useState(false);
  const workerRef = useRef<Worker | null>(null);
  const cacheRef = useRef(new Map<string, ScenarioFamily>());

  useEffect(() => { loadCore().then((value) => { setCore(value); setConfig(defaultConfig(value)); setFamily(value.default_family); cacheRef.current.set(scenarioKey(appliedConfig(value.default_family)), value.default_family); const shared=readShare(value); if(shared&&'error' in shared){setMessageKey('share.invalid');setPage('configuration');} else if(shared){setConfig(shared.config);setView(shared.view);setPage(shared.page as Page);setMessageKey(shared.legacyDate?'scenario.legacy_date':'scenario.review');} }).catch(()=>setLoadError(true)); }, []);
  useEffect(() => { document.documentElement.lang = language; document.title = tr(language, "app.title"); document.querySelector('meta[name="description"]')?.setAttribute('content',tr(language,'app.description')); window.localStorage.setItem("portfolio-language", language); const url = new URL(window.location.href); url.searchParams.set("lang", language); window.history.replaceState(null, "", url); }, [language]);
  useEffect(() => () => workerRef.current?.terminate(), []);
  const message = useMemo(() => busy ? tr(language, "scenario.progress", progress) : messageKey ? tr(language, messageKey) : "", [busy, language, messageKey, progress]);

  const run = async () => {
    if(!core||!config)return;
    if(!Number.isFinite(view.amount)||view.amount<=0||view.amount>1e12){
      setMessageKey('simulation.invalid');
      document.getElementById('simulation-amount')?.focus();
      return;
    }
    const complete=(value:ScenarioFamily)=>{setFamily(value);setAppliedView({...view,start:core.dates[0]});setPage('results');setMessageKey('');};
    const capacity = validateCapacity(config, core);
    if (!capacity.feasible) { setMessageKey("scenario.infeasible_capacity"); return; }
    const key = scenarioKey(config);
    const cached = cacheRef.current.get(key);
    if (cached) { complete(cached); return; }
    setBusy(true); setMessageKey(""); setProgress({ current: 0, total: 4 });
    try {
      const frequency = await loadFrequency(config.frequency);
      const worker = new Worker(new URL("./solver.worker.ts", import.meta.url), { type: "module" });
      workerRef.current?.terminate(); workerRef.current = worker;
      worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
        if (event.data.kind === "progress") setProgress({ current: event.data.current, total: event.data.total });
        if (event.data.kind === "result") { cacheRef.current.set(key, event.data.family); complete(event.data.family); setBusy(false); worker.terminate(); }
        if (event.data.kind === "error") { console.error(event.data.message); setBusy(false); setMessageKey(event.data.message.includes("WebAssembly") ? "scenario.wasm_fallback" : "scenario.error"); worker.terminate(); }
      };
      worker.onerror = (event) => { console.error(event.message); setBusy(false); setMessageKey("scenario.wasm_fallback"); worker.terminate(); };
      worker.postMessage({ kind: "solve", config, core, frequency });
    } catch (error) { console.error(error); setBusy(false); setMessageKey("scenario.error"); }
  };
  const reset = () => { if(core){setConfig(defaultConfig(core));setView({...view,amount:100000,start:core.dates[0]});setMessageKey("");} };
  const locked=(name:Page)=>['results','allocation','risk'].includes(name)&&!appliedView;
  const settings=core&&config?<Settings core={core} language={language} config={config} setConfig={setConfig} run={run} reset={reset} busy={busy} message={message} amountInvalid={!busy && messageKey==='simulation.invalid'} amount={view.amount} setAmount={amount=>{
    if (messageKey==='simulation.invalid') setMessageKey('');
    setView({...view,amount});
  }}/>:<p role="status">{tr(language,loadError?'app.load_error':'app.loading')}</p>;
  const resultsView=appliedView?{...view,amount:appliedView.amount,start:appliedView.start}:view;
  const detailPage=core&&family&&appliedView?(page==='results'?<Performance core={core} family={family} language={language} view={resultsView}/>:page==='allocation'?<Allocation core={core} family={family} language={language}/>:page==='risk'?<Risk core={core} family={family} language={language} view={resultsView} setView={next=>setView({...view,model:next.model,assets:next.assets,step:next.step})}/>:null):null;
  return <div className="app-shell"><header className="app-header"><div className="brand">{tr(language,'app.title')}</div><div className="language-switch" aria-label={tr(language,'accessibility.language')}><button className={language==='en'?'active':''} onClick={()=>setLanguage('en')}>English</button><span>|</span><button className={language==='pt-BR'?'active':''} onClick={()=>setLanguage('pt-BR')}>Português</button></div></header><nav className="main-nav" aria-label={tr(language,'accessibility.primary_navigation')}>{NAVIGATION.map(name=><button key={name} data-page={name} aria-current={page===name?'page':undefined} disabled={locked(name)} className={page===name?'active':''} onClick={()=>setPage(name)}>{tr(language,`navigation.${name}`)}</button>)}</nav><div className="app-body content-only"><main className="main-content">
    {page==='home'&&<Home language={language} start={()=>setPage('configuration')}/>}
    <section hidden={page!=='configuration'} className="configuration-page">{settings}</section>
    <Suspense fallback={<p role="status">{tr(language,'app.loading')}</p>}>{detailPage}{page==='methodology'&&<Methodology language={language}/>}</Suspense>
    {appliedView&&core&&family&&['results','allocation','risk'].includes(page)&&<ExportBar core={core} family={family} language={language} page={page} view={resultsView}/>}
    {loadError&&<button onClick={()=>location.reload()}>{tr(language,'action.retry')}</button>}
    </main></div><AuthorCard language={language}/><footer>{tr(language,'disclaimer.simulated_performance')}</footer></div>;
}
