import type {
  CoreData, DailyRow, FrequencyData, Metrics, Model, RiskRow, ScenarioConfig,
  ScenarioFamily, ScenarioResult, WeightRow,
} from "./types";

export function validateCapacity(config: ScenarioConfig, core: CoreData): { feasible: boolean; capacity: number } {
  if (!(config.asset_cap > 0 && config.asset_cap <= 1)) return { feasible: false, capacity: 0 };
  let capacity = 0;
  for (const className of core.class_order) {
    const cap = config.class_caps[className];
    if (!(cap >= 0 && cap <= 1)) return { feasible: false, capacity };
    const count = core.assets.filter((asset) => asset.class === className).length;
    capacity += Math.min(cap, count * config.asset_cap);
  }
  return { feasible: capacity >= 1 - 1e-9, capacity };
}

export function scenarioKey(config: ScenarioConfig): string {
  return JSON.stringify({
    frequency: config.frequency,
    mean_id: config.mean_id,
    cost_scenario: config.cost_scenario,
    asset_cap: config.asset_cap,
    class_caps: Object.fromEntries(Object.entries(config.class_caps).sort(([a], [b]) => a.localeCompare(b))),
  });
}

export function shortHash(value: string): string {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

export function choleskyUpper(flat: number[], n: number): { root: number[][]; ridge: number } {
  const symmetric = Array.from({ length: n }, (_, row) => Array.from({ length: n }, (_, col) => (flat[row * n + col] + flat[col * n + row]) / 2));
  let ridge = 0;
  for (let attempt = 0; attempt < 12; attempt += 1) {
    const lower = Array.from({ length: n }, () => Array(n).fill(0));
    let valid = true;
    for (let row = 0; row < n && valid; row += 1) {
      for (let col = 0; col <= row; col += 1) {
        let value = symmetric[row][col] + (row === col ? ridge : 0);
        for (let k = 0; k < col; k += 1) value -= lower[row][k] * lower[col][k];
        if (row === col) {
          if (value <= 0 || !Number.isFinite(value)) { valid = false; break; }
          lower[row][col] = Math.sqrt(value);
        } else lower[row][col] = value / lower[col][col];
      }
    }
    if (valid) return { root: Array.from({ length: n }, (_, row) => Array.from({ length: n }, (_, col) => lower[col][row])), ridge };
    ridge = ridge === 0 ? 1e-10 : ridge * 10;
  }
  throw new Error("Covariance matrix could not be regularized.");
}

export function drift(weights: number[], returns: number[][]): number[] {
  if (!returns.length) return [...weights];
  const growth = weights.map((_, asset) => returns.reduce((value, row) => value * (1 + row[asset]), 1));
  const values = weights.map((weight, asset) => weight * growth[asset]);
  const total = values.reduce((a, b) => a + b, 0);
  return total > 0 ? values.map((value) => value / total) : [...weights];
}

function sampleStandardDeviation(values: number[]): number {
  if (values.length < 2) return 0;
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  return Math.sqrt(values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (values.length - 1));
}

function quantile(values: number[], probability: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  const position = (sorted.length - 1) * probability;
  const lower = Math.floor(position);
  const upper = Math.ceil(position);
  return sorted[lower] + (sorted[upper] - sorted[lower]) * (position - lower);
}

export function maximumDrawdown(returns: number[]): number {
  let wealth = 1;
  let peak = 1;
  let minimum = 0;
  for (const value of returns) {
    wealth *= 1 + value;
    minimum = Math.min(minimum, wealth / peak - 1);
    peak = Math.max(peak, wealth);
  }
  return minimum;
}

export function replay(core: CoreData, targets: Map<string, number[]>, rates: number[]): { daily: DailyRow[]; trades: Array<Record<string, unknown>> } {
  let current = Array(core.assets.length).fill(0) as number[];
  let wealth = 1;
  const daily: DailyRow[] = [];
  const trades: Array<Record<string, unknown>> = [];
  core.dates.forEach((date, dateIndex) => {
    let cost = 0;
    let turnover = 0;
    const target = targets.get(date);
    if (target) {
      const changes = target.map((weight, asset) => weight - current[asset]);
      turnover = 0.5 * changes.reduce((sum, value) => sum + Math.abs(value), 0);
      cost = changes.reduce((sum, value, asset) => sum + Math.abs(value) * rates[asset], 0);
      changes.forEach((trade, asset) => trades.push({
        asset: core.assets[asset].asset, class: core.assets[asset].class, date,
        pretrade_weight: current[asset], target_weight: target[asset], trade,
        turnover, cost_bps: rates[asset] * 10_000, cost_fraction: Math.abs(trade) * rates[asset],
      }));
      current = [...target];
    }
    const gross = current.reduce((sum, weight, asset) => sum + weight * core.returns[dateIndex][asset], 0);
    const net = (1 - cost) * (1 + gross) - 1;
    wealth *= 1 + net;
    daily.push({ date, gross_return: gross, net_return: net, transaction_cost: cost, turnover, wealth });
    if (1 + gross > 0) current = current.map((weight, asset) => weight * (1 + core.returns[dateIndex][asset]) / (1 + gross));
  });
  return { daily, trades };
}

export function calculateMetrics(core: CoreData, daily: DailyRow[], weights: WeightRow[]): Metrics {
  const returns = daily.map((row) => row.net_return);
  const gross = daily.map((row) => row.gross_return);
  const cumulative = returns.reduce((wealth, value) => wealth * (1 + value), 1) - 1;
  const grossCumulative = gross.reduce((wealth, value) => wealth * (1 + value), 1) - 1;
  const annualized = (1 + cumulative) ** (core.annualization / returns.length) - 1;
  const excess = returns.map((value, index) => value - core.cdi[index]);
  const volatility = sampleStandardDeviation(returns) * Math.sqrt(core.annualization);
  const sharpe = (excess.reduce((a, b) => a + b, 0) / excess.length) / sampleStandardDeviation(excess) * Math.sqrt(core.annualization);
  const downside = Math.sqrt(excess.reduce((sum, value) => sum + Math.min(value, 0) ** 2, 0) / excess.length) * Math.sqrt(core.annualization);
  const drawdown = maximumDrawdown(returns);
  const q95 = quantile(returns, 0.05);
  const q99 = quantile(returns, 0.01);
  const targets = weights.filter((row, index, rows) => index === rows.findIndex((candidate) => candidate.rebalance_date === row.rebalance_date));
  const ipca = core.benchmarks.ipca_wealth.at(-1)! - 1;
  const ipcaPlus = core.benchmarks.ipca_plus_6_wealth.at(-1)! - 1;
  return {
    cumulative_return_gross: grossCumulative, cumulative_return_net: cumulative, annualized_return_net: annualized,
    annualized_volatility: volatility, sharpe_cdi: sharpe,
    sortino_cdi: downside > 0 ? (excess.reduce((a, b) => a + b, 0) / excess.length) * core.annualization / downside : Number.NaN,
    max_drawdown: drawdown, calmar: drawdown < 0 ? annualized / Math.abs(drawdown) : Number.NaN,
    var_95: -q95, es_95: -returns.filter((value) => value <= q95).reduce((a, b) => a + b, 0) / returns.filter((value) => value <= q95).length,
    var_99: -q99, es_99: -returns.filter((value) => value <= q99).reduce((a, b) => a + b, 0) / returns.filter((value) => value <= q99).length,
    real_return_over_ipca: (1 + cumulative) / (1 + ipca) - 1,
    excess_return_over_ipca_plus_6: (1 + cumulative) / (1 + ipcaPlus) - 1,
    annual_turnover: daily.reduce((sum, row) => sum + row.turnover, 0), total_cost_fraction: daily.reduce((sum, row) => sum + row.transaction_cost, 0),
    average_hhi: targets.reduce((sum, row) => sum + row.hhi, 0) / targets.length,
    minimum_effective_assets: Math.min(...targets.map((row) => row.effective_assets)), maximum_weight: Math.max(...targets.map((row) => row.max_weight)), observations: returns.length,
  };
}

export type WeightSolver = (parameters: { mu: number[]; sigma: number[]; rf: number; pretrade: number[]; rates: number[]; config: ScenarioConfig; core: CoreData }) => Promise<{ weights: number[]; diagnostic: Record<string, unknown> }>;

export async function solveModel(model: Model, config: ScenarioConfig, core: CoreData, frequency: FrequencyData, solveWeights: WeightSolver): Promise<ScenarioResult> {
  const rates = core.assets.map((asset) => core.cost_bps[config.cost_scenario][asset.class] / 10_000);
  let previousTarget: number[] | null = null;
  let previousDate: string | null = null;
  const weights: WeightRow[] = [];
  const diagnostics: Array<Record<string, unknown>> = [];
  const targets = new Map<string, number[]>();
  for (const row of frequency.schedule) {
    let pretrade = Array(core.assets.length).fill(0) as number[];
    if (previousTarget && previousDate) {
      const interval = core.returns.filter((_, index) => core.dates[index] >= previousDate! && core.dates[index] < row.rebalance_date);
      pretrade = drift(previousTarget, interval);
    }
    const fraction = row.horizon / core.annualization;
    const mu = frequency.expected_returns[model][config.mean_id][row.rebalance_date].map((value) => value * fraction);
    const sigma = frequency.covariances[model][row.rebalance_date].map((value) => value * fraction);
    const rf = row.cdi_annual * fraction;
    const solved = await solveWeights({ mu, sigma, rf, pretrade, rates, config, core });
    const target = solved.weights;
    const cost = target.reduce((sum, value, asset) => sum + Math.abs(value - pretrade[asset]) * rates[asset], 0);
    const n = target.length;
    const variance = target.reduce((sum, wi, i) => sum + target.reduce((inner, wj, j) => inner + wi * sigma[i * n + j] * wj, 0), 0);
    const predicted = Math.sqrt(Math.max(variance, 0));
    const excess = target.reduce((sum, value, asset) => sum + value * (mu[asset] - rf), 0) - cost;
    const hhi = target.reduce((sum, value) => sum + value * value, 0);
    const turnover = 0.5 * target.reduce((sum, value, asset) => sum + Math.abs(value - pretrade[asset]), 0);
    target.forEach((targetWeight, asset) => weights.push({
      ...core.assets[asset], rebalance_date: row.rebalance_date, application_end: row.application_end,
      pretrade_weight: pretrade[asset], target_weight: targetWeight, trade: targetWeight - pretrade[asset], turnover,
      expected_cost: cost, predicted_period_volatility: predicted, expected_net_sharpe: excess / predicted,
      hhi, effective_assets: 1 / hhi, max_weight: Math.max(...target),
    }));
    diagnostics.push({ rebalance_date: row.rebalance_date, ...solved.diagnostic });
    targets.set(row.rebalance_date, target);
    previousTarget = target;
    previousDate = row.rebalance_date;
  }
  const replayed = replay(core, targets, rates);
  const metrics = calculateMetrics(core, replayed.daily, weights);
  const risk: RiskRow[] = frequency.schedule.map((row) => {
    const interval = replayed.daily.filter((item) => item.date >= row.rebalance_date && item.date <= row.application_end);
    const first = weights.find((item) => item.rebalance_date === row.rebalance_date)!;
    const realized = sampleStandardDeviation(interval.map((item) => item.net_return)) * Math.sqrt(core.annualization);
    const predicted = first.predicted_period_volatility / Math.sqrt(interval.length / core.annualization);
    return { rebalance_date: row.rebalance_date, application_end: row.application_end, predicted_annualized_volatility: predicted, realized_annualized_volatility: realized, forecast_error: realized - predicted };
  });
  const binding = core.class_order.filter((className) => frequency.schedule.some((row) => {
    const total = weights.filter((item) => item.rebalance_date === row.rebalance_date && item.class === className).reduce((sum, item) => sum + item.target_weight, 0);
    return Math.abs(total - config.class_caps[className]) <= 1e-4;
  }));
  const sums = frequency.schedule.map((row) => weights.filter((item) => item.rebalance_date === row.rebalance_date).reduce((sum, item) => sum + item.target_weight, 0));
  const familyPart = scenarioKey(config);
  return {
    scenario_id: shortHash(`${familyPart}:${model}`), request: { ...config, covariance_model: model }, weights, trades: replayed.trades,
    daily: replayed.daily, metrics, risk, binding_constraints: binding, diagnostics,
    validation: {
      weights_sum_to_one: sums.every((sum) => Math.abs(sum - 1) <= 1e-5),
      weights_nonnegative: weights.every((item) => item.target_weight >= -1e-7),
      asset_caps_respected: weights.every((item) => item.target_weight <= config.asset_cap + 1e-5),
      class_caps_respected: core.class_order.every((className) => frequency.schedule.every((row) => weights.filter((item) => item.rebalance_date === row.rebalance_date && item.class === className).reduce((sum, item) => sum + item.target_weight, 0) <= config.class_caps[className] + 1e-5)),
      finite_returns: replayed.daily.every((item) => Number.isFinite(item.net_return)),
      wealth_reconciled: Math.abs(replayed.daily.at(-1)!.wealth - replayed.daily.reduce((wealth, item) => wealth * (1 + item.net_return), 1)) <= 1e-9,
    },
  };
}

export function familyFromResults(config: ScenarioConfig, results: Record<Model, ScenarioResult>): ScenarioFamily {
  return { family_id: shortHash(scenarioKey(config)), selected_model: "DCC-GARCH", results };
}
