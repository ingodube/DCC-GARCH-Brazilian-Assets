import { lazy, Suspense, useEffect, useState, useId } from 'react';
import { MODEL_COLORS } from './palette';
import { loadFrequency } from './data';
import { tr, formatNumber, formatPercent } from './i18n';
import { KPI, leaders, simulate, correlations, type ViewState, type MetricFamily } from './insights';
import type { CoreData, ScenarioFamily, Language, FrequencyData, Model } from './types';
const MathContent=lazy(()=>import('./MathContent'));
const Exploration = lazy(()=>import('./ExplorationCharts'));
export function Info({language, textKey}: {language:Language;textKey:string}) {
  const id=useId();
  return <span className="info-wrap"><button className="info-icon" type="button" aria-label={tr(language,'accessibility.more_info')} aria-describedby={id}>?</button><span id={id} className="info-tooltip" role="tooltip">{tr(language,textKey)}</span></span>;
}
export function executiveLines(family:MetricFamily,language:Language) {
  const lead=(key:string,dir:number)=>leaders(family,key,dir).join(', ');
  const values=Object.values(family.results).map(r=>r.metrics);
  return [tr(language,'executive.return',{models:lead('cumulative_return_net',1),value:formatPercent(language,Math.max(...values.map(v=>v.cumulative_return_net))),low:formatPercent(language,Math.min(...values.map(v=>v.cumulative_return_net))),high:formatPercent(language,Math.max(...values.map(v=>v.cumulative_return_net)))}),tr(language,'executive.risk',{vol_models:lead('annualized_volatility',-1),vol:formatPercent(language,Math.min(...values.map(v=>v.annualized_volatility))),dd_models:lead('max_drawdown',1),dd:formatPercent(language,Math.max(...values.map(v=>v.max_drawdown)))}),tr(language,'executive.sharpe',{models:lead('sharpe_cdi',1),value:formatNumber(language,Math.max(...values.map(v=>v.sharpe_cdi)))})];
}
export function ExecutiveSummary({family,language}: {family:MetricFamily;language:Language}) {
  return <div className="executive-summary"><p className="period-note">{tr(language,'executive.period')}</p><ul>{executiveLines(family,language).map(line=><li key={line}>{line}</li>)}</ul></div>;
}
export function KpiMatrix({family,language}: {family:MetricFamily;language:Language}) {
  const glossary=['return','volatility','drawdown','Sharpe','VaR'];
  const models = Object.keys(MODEL_COLORS) as Model[];
  const rows = KPI.map(([label,key,direction],i) => ({
    key, label:tr(language,label), term:'glossary.' + glossary[i],
    format:key==='sharpe_cdi' ? formatNumber : formatPercent,
    best:leaders(family,key,direction),
  }));
  const comparison = (group:Model[], variant:string) => (
    <table className={variant}>
      <thead><tr>
        <th scope="col">{tr(language,'table.method')}</th>
        {group.map(model=><th key={model} scope="col">
          <span className="model-name"><i style={{background:MODEL_COLORS[model]}} aria-hidden="true"/>{model}</span>
        </th>)}
      </tr></thead>
      <tbody>{rows.map(row=><tr key={row.key}>
        <th scope="row"><div className="metric-title">{row.label}<Info language={language} textKey={row.term}/></div></th>
        {group.map(model=>{
          const best=row.best.includes(model);
          const value=row.format(language,family.results[model].metrics[row.key]);
          return <td key={model} className={best?'metric-best':''}
            aria-label={best ? value+' · '+tr(language,'kpi.best') : undefined}>{value}</td>;
        })}
      </tr>)}</tbody>
    </table>
  );
  return <section className="indicators">
    <div className="table-wrap kpi-matrix">
      {comparison(models,'all-models')}
      {comparison(models.slice(0,2),'model-pair')}
      {comparison(models.slice(2),'model-pair')}
    </div>
    <p className="method-note">{tr(language,'kpi.note')}</p>
  </section>;
}
export function Story({language}: {language:Language}) {
  return <div className="story">{['problem','method','results','practice'].map(key=><section key={key}><h2>{tr(language,`story.${key}.title`)}</h2><p>{tr(language,`story.${key}`)}</p><button className="text-action" onClick={()=>{const i=key==='problem'?3:key==='method'?4:key==='results'?1:2;(document.querySelectorAll<HTMLButtonElement>('.main-nav button')[i]).click();}}>{tr(language,`navigation.${key==='problem'?'risk':key==='method'?'methodology':key==='results'?'performance':'allocation'}`)} →</button></section>)}</div>;
}
export function MethodContent({language,version}: {language:Language;version:string}) {
  return <><Suspense fallback={<p>{tr(language,'app.loading')}</p>}><MathContent language={language}/></Suspense><h2>{tr(language,'credit.title')}</h2><p>{tr(language,'credit.body')}</p><a href="https://www.bis.org/committees/bcbs/basel-framework/standard/srp/20/inforce/2019-12-15/published/2019-12-15" target="_blank" rel="noreferrer">Basel · Pillar 2 ↗</a><h2>{tr(language,'methodology.stack')}</h2><p>R · rugarch · rmgarch → Parquet → Python · CVXPY · Clarabel → React · TypeScript · Plotly · SCS WebAssembly</p><p><a href="https://github.com/ingodube/DCC-GARCH-Brazilian-Assets">{tr(language,'methodology.repo')}</a></p><p><a href="https://github.com/ingodube/DCC-GARCH-Brazilian-Assets/blob/main/notebooks/portfolio_insights.ipynb">{tr(language,'methodology.notebook')}</a></p><p className="method-note">{tr(language,'methodology.version',{version})}</p></>;
}
export const currency=(language:Language,value:number)=>new Intl.NumberFormat(language==='en'?'en-US':'pt-BR',{style:'currency',currency:'BRL',currencyDisplay:language==='en'?'code':'symbol'}).format(value);
export function Simulation({core,family,language,view}: {core:CoreData;family:ScenarioFamily;language:Language;view:ViewState}) {
  const valid=Number.isFinite(view.amount)&&view.amount>0&&view.amount<=1e12&&core.dates.includes(view.start);
  const columns=['table.method','simulation.final','simulation.gain','metrics.drawdown','simulation.drop_money'];
  return <section className="simulation">
    <h2>{tr(language,'simulation.values')}</h2>
    {valid?<div className="table-wrap"><table>
      <thead><tr>{columns.map(k=><th key={k} scope="col">{tr(language,k)}</th>)}</tr></thead>
      <tbody>{core.models.map(model=>{
        const r=simulate(core,family,model,view.start,view.amount);
        const cells=[currency(language,r.final_value),currency(language,r.net_gain),
          formatPercent(language,r.max_drawdown),currency(language,r.max_drawdown_amount)];
        return <tr key={model}>
          <th scope="row"><span className="model-name"><i style={{background:MODEL_COLORS[model]}} aria-hidden="true"/>{model}</span></th>
          {cells.map((value,i)=><td key={columns[i+1]} data-label={tr(language,columns[i+1])}>{value}</td>)}
        </tr>;
      })}</tbody>
    </table></div>:<p role="alert">{tr(language,'simulation.invalid')}</p>}
    <p className="method-note">{tr(language,'simulation.note')}</p>
  </section>;
}
export function Correlation({core,family,language,view,setView}: {core:CoreData;family:ScenarioFamily;language:Language;view:ViewState;setView:(v:ViewState)=>void}) {
  const [frequency,setFrequency]=useState<FrequencyData|null>(null);
  const [error,setError]=useState(false);
  const f=family.results['DCC-GARCH'].request.frequency as CoreData['frequencies'][number];
  useEffect(()=>{let active=true;loadFrequency(f).then(d=>{if(active){setFrequency(d);setError(false);}}).catch(()=>{if(active)setError(true);});return()=>{active=false;};},[f]);
  const ready=frequency?.frequency===f;
  const step=ready?Math.min(view.step,frequency.schedule.length-1):0;
  const date=ready?frequency.schedule[step].rebalance_date:'';
  const selected=core.assets.filter(a=>view.assets.includes(a.asset));
  const z=ready?correlations(frequency.covariances[view.model][date],core.assets.length,selected.map(a=>core.assets.indexOf(a))):[];
  const dateLabel = date && new Intl.DateTimeFormat(language==='en'?'en-US':'pt-BR',{timeZone:'UTC'}).format(new Date(date));
  return <section><h2>{tr(language,'correlation.title')}</h2><p>{tr(language,'correlation.note')}</p><div className="inline-controls"><label>{tr(language,'correlation.method')}<select value={view.model} onChange={e=>setView({...view,model:e.target.value as Model})}>{core.models.map(m=><option key={m}>{m}</option>)}</select></label><label>{tr(language,'correlation.date')} <output data-date={date}>{dateLabel}</output><input type="range" min="0" max={ready?frequency.schedule.length-1:0} value={step} disabled={!ready||frequency.schedule.length===1} onChange={e=>setView({...view,step:Number(e.target.value)})} /></label></div><details><summary>{tr(language,'correlation.assets')}</summary><div className="asset-picker">{core.assets.map(a=><label key={a.asset}><input type="checkbox" checked={view.assets.includes(a.asset)} disabled={view.assets.includes(a.asset)?view.assets.length<=2:view.assets.length>=12} onChange={e=>setView({...view,assets:e.target.checked?[...view.assets,a.asset]:view.assets.filter(x=>x!==a.asset)})} />{a.original_ticker}</label>)}</div></details>{view.assets.includes('Bitcoin')&&<p className="method-note">{tr(language,'correlation.bitcoin_note')}</p>}{ready&&frequency.schedule.length===1&&<p className="method-note">{tr(language,'correlation.single')}</p>}{ready?<Suspense fallback={<p>{tr(language,'correlation.loading')}</p>}><Exploration mode="correlation" core={core} family={family} language={language} matrix={z} labels={selected.map(a=>a.class==='Cripto'?'BTC-BRL*':a.original_ticker)} title={`${view.model} · ${dateLabel}`} /></Suspense>:<p role="status">{tr(language,error?'app.load_error':'correlation.loading')}</p>}</section>;
}
export function Evolution({core,family,language}: {core:CoreData;family:ScenarioFamily;language:Language}) {return <><p>{tr(language,'allocation.evolution_note')}</p><Suspense fallback={<p>{tr(language,'app.loading')}</p>}><Exploration mode="weights" core={core} family={family} language={language} /></Suspense></>;}
