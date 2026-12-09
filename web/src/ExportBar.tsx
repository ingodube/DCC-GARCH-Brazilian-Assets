import { useState } from 'react';
import type {CoreData,ScenarioFamily,Language,Page} from './types';
import {shareUrl,simulate,correlations,appliedConfig,type ViewState} from './insights';
import {loadFrequency} from './data';
import {tr} from './i18n';
import {executiveLines} from './Executive';
export function csvDownload(rows:Record<string,unknown>[],name:string) {
  const columns=Object.keys(rows[0]??{}), quote=(v:unknown)=>`"${String(v??'').replaceAll('"','""')}"`;
  const blob=new Blob([[columns,...rows.map(row=>columns.map(k=>row[k]))].map(row=>row.map(quote).join(',')).join('\n')],{type:'text/csv;charset=utf-8'});
  const url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;link.download=name;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
export function ExportBar({core,family,language,page,view}:{core:CoreData;family:ScenarioFamily;language:Language;page:Page;view:ViewState}) {
 const [message,setMessage]=useState('');
 const config=appliedConfig(family);
 const perform=async(kind:string)=>{setMessage('export.working');try {
   const name=`${language==='en'?'portfolio':'carteira'}-${kind}.csv`;
   if(kind==='share'){const url=shareUrl(location.href,language,page,config,view);await navigator.clipboard.writeText(url);setMessage('export.copied');return;}
   if(kind==='metrics')csvDownload(core.models.map(m=>({covariance_model:m,...family.results[m].metrics})),name);
   if(kind==='weights')csvDownload(core.models.flatMap(m=>family.results[m].weights.map(r=>({covariance_model:m,...r}))),name);
   if(kind==='daily')csvDownload(core.models.flatMap(m=>family.results[m].daily.map(r=>({covariance_model:m,...r}))),name);
   if(kind==='simulation')csvDownload(core.models.map(m=>{const {daily,...r}=simulate(core,family,m,view.start,view.amount);return {...r,observations:daily.length};}),name);
   if(kind==='correlation'){const f=await loadFrequency(config.frequency),date=f.schedule[Math.min(view.step,f.schedule.length-1)].rebalance_date;const selected=core.assets;const z=correlations(f.covariances[view.model][date],core.assets.length,selected.map(a=>core.assets.indexOf(a)));csvDownload(selected.flatMap((a,i)=>selected.map((b,j)=>({covariance_model:view.model,forecast_date:date,asset_i:a.asset,asset_j:b.asset,correlation:z[i][j]}))),name);}
   if(kind==='pdf'){const {makeReport}=await import('./exportTools');await makeReport({language,lines:executiveLines(family,language),family,config,version:__BUILD_VERSION__,benchmarks:core.benchmarks,amount:view.amount});}
   setMessage('');
 }catch(error){console.error(error);setMessage('export.error');}};
 return <section className="export-bar"><h2>{tr(language,'export.title')}</h2><div className="export-actions">{['metrics','weights','daily',...(page==='results'?['simulation']:[]),...(page==='risk'?['correlation']:[]),'pdf','share'].map(kind=><button key={kind} type="button" onClick={()=>perform(kind)}>{tr(language,kind==='daily'?'download.csv':`export.${kind}`)}</button>)}</div><p role="status">{message&&tr(language,message)}</p></section>;
}
