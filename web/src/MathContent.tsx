import {useEffect,useRef} from 'react';
import equations from '../../dashboard/math-equations.json';
import {renderMath} from './mathRenderer';
import {tr} from './i18n';
import type {Language} from './types';
function Formula({name,inline=false}:{name:keyof typeof equations;inline?:boolean}) {
  const ref=useRef<HTMLDivElement>(null);
  useEffect(()=>{if(ref.current)renderMath(ref.current,equations[name],!inline);},[name,inline]);
  return <div className={inline?'math-inline':'math-formula'} ref={ref}/>;
}
function Prose({text}:{text:string}) {return <p>{text.split(/(\$[^$]+\$)/g).map((part,i)=>part.startsWith('$')?<Inline key={i} expression={part.slice(1,-1)}/>:part)}</p>;}
function Inline({expression}:{expression:string}) {const ref=useRef<HTMLSpanElement>(null);useEffect(()=>{if(ref.current)renderMath(ref.current,expression,false);},[expression]);return <span ref={ref} className="math-inline"/>;}
export default function MathContent({language}:{language:Language}) {
 return <><h2>{tr(language,'models.title')}</h2><p>{tr(language,'math.common')}</p><Formula name="common"/><div className="model-math">{([['Markowitz','markowitz'],['DCC-GARCH','garch'],['aDCC-EGARCH','egarch'],['aDCC-GJR-GARCH','gjr']] as const).map(([model,key])=><section key={model}><h3>{model}</h3><p>{tr(language,`model.${model}.does`)}</p><Formula name={key}/><p>{tr(language,`math.${key}`)}</p><p className="method-note">{tr(language,`model.${model}.limits`)}</p>{key!=='markowitz'&&<details><summary>{tr(language,'math.detail')}</summary><Formula name={key==='garch'?'dcc':'adcc'}/><Prose text={tr(language,'math.dcc_note')}/>{key!=='garch'&&<Prose text={tr(language,'math.adcc_note')}/>}</details>}</section>)}</div><h3>{tr(language,'math.symbols')}</h3><Prose text={tr(language,'math.legend')}/><Formula name="symbols"/><p className="method-note">{tr(language,'models.note')}</p><details><summary>{tr(language,'math.optimization')}</summary>{(['bl','sharpe','caps','costs'] as const).map(name=><Formula key={name} name={name}/>)}<Prose text={tr(language,'math.bl_note')}/><Prose text={tr(language,'math.cap_note')}/><p>{tr(language,'math.cost_note')}</p></details></>;
}
