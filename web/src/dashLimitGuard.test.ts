// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest';
import { installDashLimitGuard, setUniverse } from './dashLimitGuard';

installDashLimitGuard();
afterEach(() => { document.body.replaceChildren(); });
it('clamps repeated input before framework handlers, leaving other controls untouched', () => {
  setUniverse({ classes: ['Acao', 'ETF bolsa', 'FII', 'ETF renda fixa', 'Cambio', 'Cripto'], counts: [28, 1, 7, 3, 1, 1] });
  const ids = ['cap-Acao','cap-ETF-bolsa','cap-FII','cap-ETF-renda-fixa','cap-Cambio','cap-Cripto','asset-cap'];
  const initial = [0,0,0,39,23,50,50];
  const inputs = ids.map((id, i) => {
    const input = document.createElement('input'); input.type = 'range'; input.min = '0'; input.max = '100';
    input.id = id; input.className = 'portfolio-limit'; input.value = String(initial[i]); document.body.append(input); return input;
  });
  const observed: string[] = [];
  inputs[4].addEventListener('input', () => observed.push(inputs[4].value));
  for (const target of [5, 0, 0, 10]) {
    inputs[4].value = String(target); inputs[4].dispatchEvent(new Event('input', { bubbles: true }));
    expect(inputs.map(i => Number(i.value))).toEqual([0,0,0,39,11,50,50]);
    expect(inputs.every(i => i.min === '0')).toBe(true);
  }
  expect(observed).toEqual(['11','11','11','11']);
});
