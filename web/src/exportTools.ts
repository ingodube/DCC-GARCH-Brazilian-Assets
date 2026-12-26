import {dashLimits} from './portfolioLimits';
import {installDashLimitGuard,setUniverse} from './dashLimitGuard';
import {installContextHelp} from './contextHelp';
import { tr,formatNumber,formatPercent } from './i18n';
import type {Language,ScenarioFamily,ScenarioConfig} from './types';
import {KPI} from './insights';
import {MODEL_COLORS} from './palette';
interface Report {language:Language;lines:string[];family:ScenarioFamily;config:ScenarioConfig;version:string;amount:number;benchmarks?:{CDI:number[];IPCA_mais_6:number[]}}
export async function makeReport({language,lines,family,config,version,benchmarks,amount}:Report) {
 const [{jsPDF},{default:fontUrl}]=await Promise.all([import('jspdf'),import('./pdfFont')]);
 const document=new jsPDF({unit:'mm',format:'a4'});
 const bytes=new Uint8Array(await (await fetch(fontUrl)).arrayBuffer());
 let binary='';for(const b of bytes)binary+=String.fromCharCode(b);
 document.addFileToVFS('Plex.ttf',btoa(binary));document.addFont('Plex.ttf','Plex','normal');document.setFont('Plex');document.setTextColor('#173f5f');
 let y=18;
 const text=(value:string,size=10)=>{document.setFontSize(size);const lines=document.splitTextToSize(value,178);document.text(lines,16,y);y+=lines.length*size*.42+4;};
 text(tr(language,'pdf.title'),17);text(tr(language,'executive.period'),9);for(const line of lines)text(line,10);
 document.setFontSize(7.5);const x=[16,59,88,117,146,175];
 document.text(tr(language,'table.method'),x[0],y);KPI.forEach(([label],i)=>document.text(tr(language,label),x[i+1],y,{maxWidth:27}));y+=10;
 for(const model of Object.keys(MODEL_COLORS) as Array<keyof typeof MODEL_COLORS>){const result=family.results[model];document.text(model,x[0],y);KPI.forEach(([,key],i)=>document.text(key==='sharpe_cdi'?formatNumber(language,result.metrics[key]):formatPercent(language,result.metrics[key]),x[i+1],y));y+=7;}
 y+=5;
 // Draw a compact full-period chart from the actual family; no DOM zoom enters the report.
 text(tr(language,'overview.wealth_title'),10);
 const traces=Object.entries(MODEL_COLORS).map(([model,color])=>({model,color,values:[0,...family.results[model as keyof typeof MODEL_COLORS].daily.map(d=>d.wealth-1)],dash:false}));
 if(benchmarks)traces.push({model:'CDI',color:'#7a7a7a',values:[0,...benchmarks.CDI.map(v=>v-1)],dash:true},{model:'IPCA+6%',color:'#8e6a8a',values:[0,...benchmarks.IPCA_mais_6.map(v=>v-1)],dash:true});
 const values=traces.flatMap(t=>t.values),low=Math.min(0,...values),high=Math.max(...values),top=y;
 for(let i=0;i<3;i++){const value=low+(high-low)*i/2;document.setTextColor('#697386');document.text(formatPercent(language,value,0),15,top+42-i*21);}
 for(const [i,trace] of traces.entries()){document.setDrawColor(trace.color);document.setLineDashPattern(trace.dash?[1.5,1.5]:[],0);const returns=trace.values;const points=returns.slice(1).map((v,j)=>[167/(returns.length-1),-(v-returns[j])/(high-low||1)*42]);document.lines(points,27,top+42-(returns[0]-low)/(high-low||1)*42,[1,1],'S',false);document.setTextColor(trace.color);document.text(trace.model,20+(i%3)*60,top+53+Math.floor(i/3)*5);}
 document.setLineDashPattern([],0);document.setTextColor('#697386');const month=new Intl.DateTimeFormat(language,{month:'short',year:'numeric',timeZone:'UTC'});document.text(month.format(new Date('2025-01-02')),27,top+47);document.text(month.format(new Date('2025-12-30')),175,top+47);
 document.setTextColor('#173f5f');y=top+67;text(tr(language,'pdf.settings'),10);text(`${tr(language,'simulation.amount')}: ${formatNumber(language,amount)}`,9);text(`${tr(language,`frequency.${config.frequency}`)} · ${tr(language,`mean.${config.mean_id}.label`)} · ${tr(language,`cost.${config.cost_scenario}`)}`,9);
 text(`${tr(language,'scenario.asset_cap')}: ${formatPercent(language,config.asset_cap)} · ${Object.entries(config.class_caps).map(([c,v])=>`${tr(language,`class.${c}`)} ${formatPercent(language,v,0)}`).join(' · ')}`,8);
 text(tr(language,'executive.caution'),8);text(tr(language,'disclaimer.simulated_performance'),8);text(`${version} · ${family.family_id} · ${tr(language,'pdf.prepared')}: ${new Date().toLocaleDateString(language)}`,8);
 document.save(language==='en'?'portfolio-executive-brief.pdf':'carteira-resumo-executivo.pdf');
}

// Both applications share PNG export. Buttons are added outside the Plotly figure.
if(typeof window!=='undefined') {
 installContextHelp();
 installDashLimitGuard();
 Object.assign(window,{PortfolioSettings:{dashLimits,setUniverse}});
 let mathPending=false;
 let mathStyles:Promise<void>|null=null;
 const installMath=()=>{
   if(mathPending||!document.querySelector('[data-portfolio-formula]:not([data-portfolio-formula-ready])'))return;
   mathPending=true;
   mathStyles??=new Promise<void>((resolve,reject)=>{const link=document.createElement('link');link.id='portfolio-math-css';link.rel='stylesheet';link.href='/assets/report/report.css';link.onload=()=>resolve();link.onerror=()=>reject(new Error('Math stylesheet unavailable'));document.head.append(link);});
   Promise.all([mathStyles,import('./mathRenderer')]).then(([,m])=>m.installMath()).catch(console.error).finally(()=>{mathPending=false;});
 };
 const labelSliders=()=>document.querySelectorAll<HTMLElement>('.scenario-slider input[type=range]').forEach(slider=>{
   const wrapper=slider.closest<HTMLElement>('.scenario-slider');if(!wrapper)return;
   const label=wrapper.closest('.scenario-control')?.querySelector('.control-heading label')?.textContent??'';
   const description=`${slider.id}-minimum`;
   if(slider.getAttribute('aria-label')!==label)slider.setAttribute('aria-label',label);
   if(slider.getAttribute('aria-describedby')!==description)slider.setAttribute('aria-describedby',description);
 });
 const install=()=>document.querySelectorAll<HTMLElement>('.figure-block').forEach(wrapper=>{
  if(!wrapper.querySelector('.js-plotly-plot')||wrapper.querySelector('.png-export'))return;
  const button=document.createElement('button');button.className='png-export';button.type='button';button.textContent=tr(document.documentElement.lang==='pt-BR'?'pt-BR':'en','export.png');
  button.onclick=async()=>{try{const {default:Plotly}=await import('plotly.js-cartesian-dist-min');await Plotly.downloadImage(wrapper.querySelector('.js-plotly-plot') as HTMLElement,{format:'png',width:1200,height:700,filename:document.documentElement.lang==='pt-BR'?'carteira-grafico':'portfolio-chart'});}catch{button.textContent=tr(document.documentElement.lang==='pt-BR'?'pt-BR':'en','export.error');}};
  wrapper.append(button);
 });
 const observer=new MutationObserver(()=>{install();installMath();labelSliders();document.querySelectorAll('.png-export').forEach(b=>{const label=tr(document.documentElement.lang==='pt-BR'?'pt-BR':'en','export.png');if(b.textContent!==label)b.textContent=label;});});
 observer.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['lang']});
 install();installMath();labelSliders();
 (window as unknown as {PortfolioReport:{makeReport:typeof makeReport}}).PortfolioReport={makeReport};
}
