import {validateCapacity} from './analytics';
import type { CoreData, Model, ScenarioFamily, ScenarioConfig } from './types';

export const KPI = [
  ['metrics.net_return', 'cumulative_return_net', 1], ['metrics.volatility', 'annualized_volatility', -1],
  ['metrics.drawdown', 'max_drawdown', 1], ['metrics.sharpe', 'sharpe_cdi', 1], ['metrics.var95', 'var_95', -1],
] as const;
export const DEFAULT_ASSETS = ['Vale', 'Ibovespa', 'BTG Logistica', 'IMAB11', 'Dolar', 'Bitcoin'];
export function appliedConfig(family:ScenarioFamily):ScenarioConfig {
  const request=family.results['DCC-GARCH'].request;
  return {frequency:request.frequency as ScenarioConfig['frequency'],mean_id:String(request.mean_id),cost_scenario:request.cost_scenario as ScenarioConfig['cost_scenario'],asset_cap:Number(request.asset_cap),class_caps:(Array.isArray(request.class_caps)?Object.fromEntries(request.class_caps):request.class_caps) as ScenarioConfig['class_caps']};
}
export interface MetricFamily { results: Record<Model,{metrics:Record<string,number>}> }
export function leaders(family: MetricFamily, key: string, direction: number): Model[] {
  const scale = key === 'sharpe_cdi' ? 100 : 10000;
  const values = Object.entries(family.results).filter(([, r]) => Number.isFinite(r.metrics[key])).map(([m,r]) => [m, Math.round(r.metrics[key]*scale)*direction] as const);
  const best = Math.max(...values.map(([,v])=>v));
  return values.filter(([,v])=>v===best).map(([m])=>m as Model);
}
export interface HoldingDay { date: string; weights: number[]; classes: number[]; gross_return: number }
export function holdings(core: CoreData, family: ScenarioFamily, model: Model): HoldingDay[] {
  const targets = family.results[model].weights;
  let current = core.assets.map(()=>0);
  return core.dates.map((date, i)=>{
    const rebalance = targets.filter(r=>r.rebalance_date===date);
    if (rebalance.length) current=core.assets.map(a=>rebalance.find(r=>r.asset===a.asset)!.target_weight);
    const weights=[...current];
    const classes=core.class_order.map(c=>weights.reduce((v,w,j)=>v+(core.assets[j].class===c?w:0),0));
    const gross_return=weights.reduce((v,w,j)=>v+w*core.returns[i][j],0);
    current=weights.map((w,j)=>w*(1+core.returns[i][j])/(1+gross_return));
    return {date,weights,classes,gross_return};
  });
}
export function simulate(core: CoreData, family: ScenarioFamily, model: Model, start: string, capital: number) {
  if (!core.dates.includes(start) || !Number.isFinite(capital) || capital<=0) throw new Error('Invalid simulation inputs');
  const strategy=family.results[model];
  const rates=core.cost_bps[strategy.request.cost_scenario as ScenarioConfig['cost_scenario']];
  let wealth=capital, peak=capital, maxDrawdown=0, maxDrawdownAmount=0;
  const daily=holdings(core,family,model).filter(r=>r.date>=start).map((r,i)=>{
    const cost=i===0?r.weights.reduce((s,w,j)=>s+w*rates[core.assets[j].class]/10000,0):strategy.daily.find(d=>d.date===r.date)!.transaction_cost;
    const net=(1-cost)*(1+r.gross_return)-1;
    wealth*=1+net; peak=Math.max(peak,wealth);
    maxDrawdown=Math.min(maxDrawdown,wealth/peak-1);
    maxDrawdownAmount=Math.max(maxDrawdownAmount,peak-wealth);
    return {date:r.date,wealth,net_return:net,transaction_cost:cost};
  });
  return {model,capital,start,final_value:wealth,net_gain:wealth-capital,max_drawdown:maxDrawdown,max_drawdown_amount:maxDrawdownAmount,daily};
}
export function correlations(covariance: number[], n: number, indices: number[]): number[][] {
  return indices.map(i=>indices.map(j=>{
    const denominator=Math.sqrt(covariance[i*n+i]*covariance[j*n+j]);
    if (!(denominator>0)) throw new Error('Invalid covariance diagonal');
    return Math.max(-1,Math.min(1,covariance[i*n+j]/denominator));
  }));
}
export interface ViewState { amount: number; start: string; model: Model; assets: string[]; step: number }
export function shareUrl(base: string, language: string, page: string, config: ScenarioConfig, view: ViewState): string {
  const url=new URL(base); url.search=''; url.hash='';
  for(const [key,value] of Object.entries({lang:language,v:'2',page,config:JSON.stringify(config),view:JSON.stringify(Object.fromEntries(Object.entries(view).filter(([key])=>key!=='start')))})) url.searchParams.set(key,value);
  return url.toString();
}
export function readShare(core: CoreData) {
  const q=new URLSearchParams(location.search);
  if(!q.has('v')) return null;
  try {
    if(!['1','2'].includes(q.get('v')??'')) throw new Error();
    const config=JSON.parse(q.get('config')??'null') as ScenarioConfig;
    const rawView=JSON.parse(q.get('view')??'null');
    if(!rawView)throw new Error();
    const view={...rawView,start:rawView.start??core.dates[0]} as ViewState;
    if(!config || !core.frequencies.includes(config.frequency) || !core.means.includes(config.mean_id) || !['baixo','base','alto'].includes(config.cost_scenario) || !(config.asset_cap>0&&config.asset_cap<=1) || core.class_order.some(c=>!Number.isFinite(config.class_caps?.[c])||config.class_caps[c]<0||config.class_caps[c]>1)) throw new Error();
    if(!validateCapacity(config,core).feasible) throw new Error();
    if(!view||!core.dates.includes(view.start)||!(view.amount>0&&view.amount<=1e12)||!core.models.includes(view.model)||!Array.isArray(view.assets)||view.assets.length<2||view.assets.length>12||new Set(view.assets).size!==view.assets.length||view.assets.some(a=>!core.assets.some(x=>x.asset===a))||!Number.isInteger(view.step)||view.step<0||view.step>11) throw new Error();
    const page=q.get('page')??'home';
    if(!['home','configuration','results','overview','performance','allocation','risk','methodology'].includes(page)) throw new Error();
    const legacyDate=view.start!==core.dates[0]; view.start=core.dates[0];
    return {config,view,page:'configuration',legacyDate};
  } catch { return {error:true} as const; }
}
