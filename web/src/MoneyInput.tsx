import { useEffect, useState, useRef } from 'react';
import type { Language } from './types';
import { formatNumber } from './i18n';

export function parseMoney(text: string, language: Language): number | null {
  const pattern = language === 'pt-BR'
    ? /^(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d{1,2})?$/
    : /^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/;
  if (!pattern.test(text.trim())) return null;
  const value = Number(language === 'pt-BR' ? text.trim().replaceAll('.', '').replace(',', '.') : text.trim().replaceAll(',', ''));
  return Number.isFinite(value) && value > 0 && value <= 1e12 ? value : null;
}

export function MoneyInput({language, amount, onChange}: {language: Language; amount: number; onChange: (v:number)=>void}) {
  const [text, setText] = useState(formatNumber(language, amount));
  const previous = useRef({language,amount});
  useEffect(()=>{if(previous.current.language!==language || !Object.is(previous.current.amount,amount))setText(Number.isFinite(amount) ? formatNumber(language, amount) : ''); previous.current={language,amount};}, [language, amount]);
  return <input id="simulation-amount" type="text" inputMode="decimal" autoComplete="off" value={text}
    aria-invalid={parseMoney(text,language)===null}
    onChange={e=>{setText(e.target.value); const amount=parseMoney(e.target.value,language) ?? NaN;previous.current={language,amount}; onChange(amount);}}
    onBlur={()=>{const value=parseMoney(text,language); if(value!==null)setText(formatNumber(language,value));}} />;
}
