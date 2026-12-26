import createPlotlyComponent from 'react-plotly.js/factory';
import Plotly from 'plotly.js-cartesian-dist-min';
import type { Data } from 'plotly.js';
import { holdings } from './insights';
import { CLASS_COLORS } from './palette';
import { tr } from './i18n';
import type { CoreData,ScenarioFamily,Language } from './types';
const Plot=createPlotlyComponent(Plotly);
export default function Exploration({mode,core,family,language,matrix=[],labels=[],title=''}:{mode:'weights'|'correlation';core:CoreData;family:ScenarioFamily;language:Language;matrix?:number[][];labels?:string[];title?:string}) {
 const config={displayModeBar:false,responsive:true,staticPlot:false};
 if(mode==='correlation')return <div className="figure-block heatmap"><Plot data={[{type:'heatmap',z:matrix,x:labels,y:labels,zmin:-1,zmax:1,colorbar:{orientation:'h',yref:'container',y:0,yanchor:'bottom',len:.88,thickness:12},colorscale:[[0,'#8c510a'],[.5,'#f5f5f5'],[1,'#01665e']],hovertemplate:'%{y} / %{x}: %{z:.2f}<extra></extra>'}]} layout={{ separators: language==='pt-BR'?',.':'.,',autosize:true,margin:{l:70,r:16,t:45,b:120},title:{text:title,font:{size:16}},xaxis:{tickangle:-65,constrain:'domain',automargin:true},yaxis:{autorange:'reversed',automargin:true,scaleanchor:'x',scaleratio:1,constrain:'domain'},paper_bgcolor:'rgba(0,0,0,0)',dragmode:false}} config={config} style={{width:'100%',height:'var(--chart-height)'}} useResizeHandler /></div>;
 return <><div className="method-grid">{core.models.map(model=>{const rows=holdings(core,family,model);const traces:Data[]=core.class_order.map((c,i)=>({type:'scatter',mode:'lines',x:rows.map(r=>r.date),y:rows.map(r=>r.classes[i]),name:tr(language,`class.${c}`),stackgroup:'one',line:{width:.5,color:CLASS_COLORS[c]},hovertemplate:'%{y:.2%}<extra>%{fullData.name}</extra>'}));return <div className="figure-block" key={model}><Plot data={traces} layout={{ separators: language==='pt-BR'?',.':'.,',height:320,title:{text:model,font:{size:15}},margin:{l:45,r:15,t:40,b:54},xaxis:{automargin:true,tickformat:language==='pt-BR'?'%m/%Y':'%b %Y'},showlegend:false,yaxis:{tickformat:'.0%',range:[0,1]},paper_bgcolor:'rgba(0,0,0,0)',dragmode:false}} config={config} style={{width:'100%'}} useResizeHandler /></div>;})}</div></>;
}
