import { choleskyUpper } from "./analytics";
import type { CoreData, ScenarioConfig } from "./types";

export interface SCSModule {
  ScsSettings: new () => Record<string, unknown>;
  setDefaultSettings(settings: Record<string, unknown>): void;
  solve(data: Record<string, unknown>, cone: Record<string, unknown>, settings: Record<string, unknown>): { x: number[]; status: string; info: Record<string, unknown> };
}

type SparseRow = Map<number, number>;

function csc(rows: SparseRow[], columns: number): { A_x: number[]; A_i: number[]; A_p: number[] } {
  const A_x: number[] = [];
  const A_i: number[] = [];
  const A_p = [0];
  for (let column = 0; column < columns; column += 1) {
    rows.forEach((row, rowIndex) => {
      const value = row.get(column);
      if (value !== undefined && value !== 0) { A_x.push(value); A_i.push(rowIndex); }
    });
    A_p.push(A_x.length);
  }
  return { A_x, A_i, A_p };
}

export function solveWithSCS(SCS: SCSModule, parameters: { mu: number[]; sigma: number[]; rf: number; pretrade: number[]; rates: number[]; config: ScenarioConfig; core: CoreData }): { weights: number[]; diagnostic: Record<string, unknown> } {
  const { mu, sigma, rf, pretrade, rates, config, core } = parameters;
  const n = mu.length;
  const scaleIndex = n;
  const tradeStart = n + 1;
  const tIndex = 2 * n + 1;
  const variables = 2 * n + 2;
  const rows: SparseRow[] = [];
  const b: number[] = [];
  const add = (values: Array<[number, number]>, rhs = 0) => { rows.push(new Map(values)); b.push(rhs); };

  add([...Array.from({ length: n }, (_, index) => [index, 1] as [number, number]), [scaleIndex, -1]]);
  let linear = 0;
  for (let index = 0; index < n; index += 1) { add([[index, -1]]); linear += 1; }
  for (let index = 0; index < n; index += 1) { add([[index, 1], [scaleIndex, -config.asset_cap]]); linear += 1; }
  add([[scaleIndex, -1]], -1e-8); linear += 1;
  for (let index = 0; index < n; index += 1) { add([[tradeStart + index, -1]]); linear += 1; }
  for (let index = 0; index < n; index += 1) { add([[index, 1], [scaleIndex, -pretrade[index]], [tradeStart + index, -1]]); linear += 1; }
  for (let index = 0; index < n; index += 1) { add([[index, -1], [scaleIndex, pretrade[index]], [tradeStart + index, -1]]); linear += 1; }
  add([...mu.map((value, index) => [index, -(value - rf)] as [number, number]), ...rates.map((value, index) => [tradeStart + index, value] as [number, number])], -1); linear += 1;
  for (const className of core.class_order) {
    const values: Array<[number, number]> = [[scaleIndex, -config.class_caps[className]]];
    core.assets.forEach((asset, index) => { if (asset.class === className) values.push([index, 1]); });
    add(values); linear += 1;
  }
  const { root, ridge } = choleskyUpper(sigma, n);
  add([[tIndex, -1]]);
  for (let row = 0; row < n; row += 1) add(root[row].map((value, column) => [column, -value] as [number, number]));
  const sparse = csc(rows, variables);
  const c = Array(variables).fill(0) as number[];
  c[tIndex] = 1;
  const settings = new SCS.ScsSettings();
  SCS.setDefaultSettings(settings);
  settings.epsAbs = 1e-7;
  settings.epsRel = 1e-7;
  settings.maxIters = 100_000;
  settings.verbose = 0;
  const solution = SCS.solve({ m: rows.length, n: variables, ...sparse, b, c }, { z: 1, l: linear, q: [n + 1], qsize: 1 }, settings);
  if (!["SOLVED", "SOLVED_INACCURATE"].includes(solution.status)) throw new Error(`SCS: ${solution.status}`);
  const scale = solution.x[scaleIndex];
  if (!(scale > 0)) throw new Error("SCS returned an invalid homogeneous scale.");
  const raw = solution.x.slice(0, n).map((value) => Math.max(0, value / scale));
  const total = raw.reduce((a, value) => a + value, 0);
  if (!(total > 0)) throw new Error("SCS returned zero portfolio weight.");
  return { weights: raw.map((value) => value / total), diagnostic: { solver: "SCS/WebAssembly", status: solution.status, ridge_added: ridge, ...solution.info } };
}
