// @vitest-environment jsdom
import {describe,it,expect,afterEach} from 'vitest';
import {render,fireEvent,cleanup} from '@testing-library/react';
import {useState} from 'react';
import {MoneyInput,parseMoney} from './MoneyInput';
import equations from '../../dashboard/math-equations.json';
import {renderMath,installMath} from './mathRenderer';
afterEach(cleanup);
describe('localized investment and math',()=>{
 it('parses valid grouping while rejecting ambiguous or invalid amounts',()=>{
  expect(parseMoney('123.456,78','pt-BR')).toBe(123456.78);expect(parseMoney('123,456.78','en')).toBe(123456.78);
  for(const language of ['en','pt-BR'] as const){expect(parseMoney('100000',language)).toBe(100000);for(const text of ['', '0','-1','1e5','1,00,000','1000000000001'])expect(parseMoney(text,language)).toBeNull();}
 });
 it('does not reformat the field during typing, and normalizes on blur',()=>{
  function Field(){const [amount,setAmount]=useState(100000);return <MoneyInput language="pt-BR" amount={amount} onChange={setAmount}/>;}
  const {getByRole}=render(<Field/>);const input=getByRole('textbox') as HTMLInputElement;
  fireEvent.change(input,{target:{value:'1234'}});expect(input.value).toBe('1234');fireEvent.blur(input);expect(input.value).toBe('1.234,00');
 });
 it('leaves Plotly data-math attributes untouched',()=>{const plot=document.createElement('div');plot.innerHTML='<svg><text data-math="N">25%</text></svg>';document.body.append(plot);installMath();expect(plot.querySelector('text')!.textContent).toBe('25%');plot.remove();});
 it('renders every shared equation as accessible math without TeX errors',()=>{
  for(const expression of Object.values(equations)){const el=document.createElement('div');expect(()=>renderMath(el,expression)).not.toThrow();expect(el.querySelector('math')).not.toBeNull();expect(el.querySelector('.katex-error')).toBeNull();}
 });
});
