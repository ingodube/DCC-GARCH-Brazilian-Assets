import defaults from '../../dashboard/ui-defaults.json';
import type { AssetClass, CoreData, ScenarioConfig } from './types';

type Universe = Pick<CoreData, 'class_order' | 'assets'>;
export function defaultConfig(core: Universe): ScenarioConfig {
  return { frequency: 'Estatico', mean_id: 'BL_moderado_liquidez', cost_scenario: 'base',
    asset_cap: defaults.asset_cap_percent / 100,
    class_caps: Object.fromEntries(core.class_order.map(c => [c, defaults.class_cap_percent / 100])) as ScenarioConfig['class_caps'] };
}
export function capacityPercent(config: ScenarioConfig, core: Universe): number {
  return core.class_order.reduce((sum, c) => sum + Math.min(config.class_caps[c] * 100,
    core.assets.filter(a => a.class === c).length * config.asset_cap * 100), 0);
}
export function limitMinima(config: ScenarioConfig, core: Universe) {
  const classMin = Object.fromEntries(core.class_order.map(c => {
    const others = core.class_order.filter(other => other !== c).reduce((sum, other) => sum + Math.min(
      config.class_caps[other] * 100, core.assets.filter(a => a.class === other).length * config.asset_cap * 100), 0);
    return [c, Math.max(0, Math.ceil(100 - others - 1e-8))];
  })) as Record<AssetClass, number>;
  let assetMin = 100;
  for (let value = 1; value <= 100; value++) {
    if (capacityPercent({ ...config, asset_cap: value / 100 }, core) >= 100 - 1e-8) { assetMin = value; break; }
  }
  return { classMin, assetMin };
}
export function updateLimit(config: ScenarioConfig, core: Universe, key: AssetClass | 'asset', value: number): ScenarioConfig {
  const minima = limitMinima(config, core);
  const clamped = Math.min(100, Math.max(key === 'asset' ? minima.assetMin : minima.classMin[key], Math.round(value)));
  return key === 'asset' ? { ...config, asset_cap: clamped / 100 } : { ...config, class_caps: { ...config.class_caps, [key]: clamped / 100 } };
}

/** Dash uses the same functions in its clientside callback, without network round trips. */
export function dashLimits(values: number[], classes: AssetClass[], counts: number[], triggered: string) {
  const core = { class_order: classes, assets: classes.flatMap((c, i) => Array.from({ length: counts[i] }, () => ({ class: c, asset: '', original_ticker: '' }))) };
  let config = { ...defaultConfig(core), asset_cap: values[6] / 100, class_caps: Object.fromEntries(classes.map((c, i) => [c, values[i] / 100])) as ScenarioConfig['class_caps'] };
  const ids = ['cap-Acao', 'cap-ETF-bolsa', 'cap-FII', 'cap-ETF-renda-fixa', 'cap-Cambio', 'cap-Cripto', 'asset-cap'];
  const index = ids.indexOf(triggered);
  if (index >= 0 && capacityPercent(config, core) < 100 - 1e-8) config = updateLimit(config, core, index === 6 ? 'asset' : classes[index], values[index]);
  const minima = limitMinima(config, core);
  // The physical track always spans 0–100; feasibility only clamps the value.
  return [
    ...classes.map(c => Number((config.class_caps[c] * 100).toFixed(10))), Number((config.asset_cap * 100).toFixed(10)),
    [...classes.map(c => minima.classMin[c]), minima.assetMin]];
}
