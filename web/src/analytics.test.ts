import { describe, expect, it } from "vitest";
import en from "../../dashboard/locales/en.json";
import pt from "../../dashboard/locales/pt-BR.json";
import { maximumDrawdown, scenarioKey, validateCapacity } from "./analytics";
import type { CoreData, ScenarioConfig } from "./types";

const core = {
  class_order: ["Acao", "ETF bolsa", "FII", "ETF renda fixa", "Cambio", "Cripto"],
  assets: [
    { asset: "A", original_ticker: "A", class: "Acao" },
    { asset: "B", original_ticker: "B", class: "ETF bolsa" },
    { asset: "C", original_ticker: "C", class: "FII" },
    { asset: "D", original_ticker: "D", class: "ETF renda fixa" },
    { asset: "E", original_ticker: "E", class: "Cambio" },
    { asset: "F", original_ticker: "F", class: "Cripto" },
  ],
} as CoreData;

const config: ScenarioConfig = {
  frequency: "Estatico", mean_id: "BL_moderado_liquidez", cost_scenario: "base", asset_cap: 0.25,
  class_caps: { Acao: 0.6, "ETF bolsa": 0.3, FII: 0.25, "ETF renda fixa": 0.25, Cambio: 0.2, Cripto: 0.25 },
};

describe("browser analytics contract", () => {
  it("rejects portfolio limits that cannot allocate 100%", () => {
    const impossible = { ...config, class_caps: { ...config.class_caps, Acao: 0, "ETF bolsa": 0, FII: 0, "ETF renda fixa": 0, Cambio: 0, Cripto: 0 } };
    expect(validateCapacity(impossible, core).feasible).toBe(false);
  });

  it("keeps the scenario cache independent from language", () => {
    expect(scenarioKey(config)).not.toContain("lang");
    expect(scenarioKey(config)).toBe(scenarioKey({ ...config }));
  });

  it("calculates peak-to-trough drawdown", () => {
    expect(maximumDrawdown([0.1, -0.2, 0.05])).toBeCloseTo(-0.2, 12);
  });

  it("shares exactly the same locale keys", () => {
    expect(Object.keys(en).sort()).toEqual(Object.keys(pt).sort());
    expect(en["frequency.Estatico"]).toBe("No rebalancing");
    expect(pt["frequency.Estatico"]).toBe("Sem rebalanceamento");
  });
});
