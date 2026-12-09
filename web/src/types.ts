export type Language = "en" | "pt-BR";
export type Page = "home" | "configuration" | "results" | "allocation" | "risk" | "methodology";
export type Model = "Markowitz" | "DCC-GARCH" | "aDCC-GJR-GARCH" | "aDCC-EGARCH";
export type Frequency = "Estatico" | "Trimestral" | "Mensal";
export type AssetClass = "Acao" | "ETF bolsa" | "FII" | "ETF renda fixa" | "Cambio" | "Cripto";
export type CostScenario = "baixo" | "base" | "alto";

export interface Asset { asset: string; original_ticker: string; class: AssetClass }
export interface ScenarioConfig {
  frequency: Frequency;
  mean_id: string;
  cost_scenario: CostScenario;
  asset_cap: number;
  class_caps: Record<AssetClass, number>;
}
export interface ScheduleRow { rebalance_date: string; application_end: string; horizon: number; cdi_annual: number }
export interface CoreData {
  schema_version: string;
  annualization: number;
  models: Model[];
  frequencies: Frequency[];
  class_order: AssetClass[];
  class_caps: Record<AssetClass, number>;
  asset_cap: number;
  cost_bps: Record<CostScenario, Record<AssetClass, number>>;
  assets: Asset[];
  dates: string[];
  returns: number[][];
  cdi: number[];
  benchmarks: { CDI: number[]; IPCA_mais_6: number[]; ipca_wealth: number[]; ipca_plus_6_wealth: number[] };
  means: string[];
  default_family: ScenarioFamily;
}
export interface FrequencyData {
  schema_version: string;
  frequency: Frequency;
  schedule: ScheduleRow[];
  expected_returns: Record<Model, Record<string, Record<string, number[]>>>;
  covariances: Record<Model, Record<string, number[]>>;
}
export interface WeightRow {
  asset: string; original_ticker: string; class: AssetClass; rebalance_date: string; application_end: string;
  pretrade_weight: number; target_weight: number; trade: number; turnover: number; expected_cost: number;
  predicted_period_volatility: number; expected_net_sharpe: number; hhi: number; effective_assets: number; max_weight: number;
}
export interface DailyRow { date: string; gross_return: number; net_return: number; transaction_cost: number; turnover: number; wealth: number }
export interface RiskRow { rebalance_date: string; application_end: string; predicted_annualized_volatility: number; realized_annualized_volatility: number; forecast_error: number }
export interface Metrics { [key: string]: number }
export interface ScenarioResult {
  scenario_id: string;
  request: Record<string, unknown>;
  weights: WeightRow[];
  trades: Array<Record<string, unknown>>;
  daily: DailyRow[];
  metrics: Metrics;
  risk: RiskRow[];
  binding_constraints: AssetClass[];
  diagnostics: Array<Record<string, unknown>>;
  validation: Record<string, boolean>;
}
export interface ScenarioFamily { family_id: string; selected_model: Model; results: Record<Model, ScenarioResult> }
export interface WorkerRequest { kind: "solve"; config: ScenarioConfig; core: CoreData; frequency: FrequencyData }
export type WorkerResponse =
  | { kind: "progress"; current: number; total: number; model: Model }
  | { kind: "result"; family: ScenarioFamily }
  | { kind: "error"; message: string };
