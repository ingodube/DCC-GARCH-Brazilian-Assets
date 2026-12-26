import { describe, expect, it } from 'vitest';
import raw from '../public/data/core.json';
import type { CoreData } from './types';
import { appliedConfig } from './insights';
import { scenarioKey, validateCapacity } from './analytics';
import { capacityPercent, dashLimits, defaultConfig, limitMinima, updateLimit } from './portfolioLimits';
const core = raw as unknown as CoreData;
describe('feasible portfolio controls', () => {
  it('starts all seven controls at 50% and does not alias the historical cache', () => {
    const config = defaultConfig(core);
    expect([config.asset_cap, ...Object.values(config.class_caps)]).toEqual(Array(7).fill(.5));
    expect(scenarioKey(config)).not.toBe(scenarioKey(appliedConfig(core.default_family)));
    expect(validateCapacity(config, core).feasible).toBe(true);
  });
  it('uses the effective capacity, rather than only the total number of assets', () => {
    const config = defaultConfig(core);
    expect(Math.ceil(100 / core.assets.length)).toBe(3);
    expect(limitMinima(config, core).assetMin).toBe(4);
    expect(capacityPercent({ ...config, asset_cap: .03 }, core)).toBe(89);
    expect(updateLimit(config, core, 'asset', 1).asset_cap).toBe(.04);
  });
  it('locks stocks and REITs at 30/70 until another cap increases', () => {
    const config = { ...defaultConfig(core), class_caps: { ...defaultConfig(core).class_caps, Acao: .3, FII: .7, 'ETF bolsa': 0, 'ETF renda fixa': 0, Cambio: 0, Cripto: 0 } };
    expect(limitMinima(config, core)).toMatchObject({ classMin: { Acao: 30, FII: 70 }, assetMin: 10 });
    expect(updateLimit(config, core, 'Acao', 0).class_caps).toEqual(config.class_caps);
    expect(updateLimit(config, core, 'FII', 0).class_caps).toEqual(config.class_caps);
    const raised = updateLimit(config, core, 'Acao', 40);
    expect(limitMinima(raised, core).classMin.FII).toBe(60);
    expect(updateLimit(raised, core, 'FII', 0).class_caps.FII).toBe(.6);
  });
  it('stops FX at 11% on a fixed scale without moving other caps', () => {
    const config = { ...defaultConfig(core), class_caps: { Acao: 0, 'ETF bolsa': 0, FII: 0, 'ETF renda fixa': .39, Cambio: .23, Cripto: .5 } };
    expect(limitMinima(config, core).classMin.Cambio).toBe(11);
    for (const value of [11, 10, 1, 0]) {
      const changed = updateLimit(config, core, 'Cambio', value);
      expect(changed.class_caps).toEqual({ ...config.class_caps, Cambio: .11 });
      expect(changed.asset_cap).toBe(.5);
      expect(capacityPercent(changed, core)).toBe(100);
    }
    const counts = core.class_order.map(c => core.assets.filter(a => a.class === c).length);
    expect(dashLimits([0, 0, 0, 39, 0, 50, 50], core.class_order, counts, 'cap-Cambio').slice(0, 7)).toEqual([0, 0, 0, 39, 11, 50, 50]);
  });
  it('never creates an infeasible state over arbitrary single-control changes', () => {
    let config = defaultConfig(core);
    let seed = 123;
    for (let i = 0; i < 500; i++) {
      seed = (seed * 16807) % 2147483647;
      const key = [...core.class_order, 'asset' as const][i % 7];
      const before = config; config = updateLimit(config, core, key, seed % 101);
      expect(validateCapacity(config, core).feasible).toBe(true);
      if (key !== 'asset') expect(config.asset_cap).toBe(before.asset_cap);
      for (const c of core.class_order) if (c !== key) expect(config.class_caps[c]).toBe(before.class_caps[c]);
    }
  });
  it('preserves untouched feasible fractional caps from shared settings', () => {
    const counts = core.class_order.map(c => core.assets.filter(a => a.class === c).length);
    const values = [50, 12.5, 50, 50, 50, 50, 50];
    expect(dashLimits(values, core.class_order, counts, 'cap-ETF-bolsa').slice(0, 7)).toEqual(values);
  });
  it('gives Dash the same minima and clamps only the changed control', () => {
    const counts = core.class_order.map(c => core.assets.filter(a => a.class === c).length);
    const result = dashLimits([50, 50, 50, 50, 50, 50, 1], core.class_order, counts, 'asset-cap');
    expect(result.slice(0, 7)).toEqual([50, 50, 50, 50, 50, 50, 4]);
    expect(result[7]).toEqual([48, 2, 26, 10, 2, 2, 4]);
  });
});
