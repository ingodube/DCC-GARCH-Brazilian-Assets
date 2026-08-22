import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import createSCS from "scs-solver";
import { solveModel, familyFromResults } from "../src/analytics";
import { solveWithSCS, type SCSModule } from "../src/scs-problem";
import type { CoreData, FrequencyData, Model, ScenarioConfig, ScenarioResult } from "../src/types";

const [inputPath, outputPath] = process.argv.slice(2);
if (!inputPath || !outputPath) throw new Error("Usage: tsx scripts/parity.ts INPUT OUTPUT");
const cases = JSON.parse(await readFile(inputPath, "utf8")) as Array<{ name: string; config: ScenarioConfig }>;
const core = JSON.parse(await readFile(resolve("public/data/core.json"), "utf8")) as CoreData;
const SCS = await createSCS({ locateFile: () => resolve("node_modules/scs-solver/dist/scs.wasm") }) as SCSModule;
const output: Record<string, unknown> = {};
for (const testCase of cases) {
  const frequency = JSON.parse(await readFile(resolve(`public/data/frequency-${testCase.config.frequency}.json`), "utf8")) as FrequencyData;
  const results = {} as Record<Model, ScenarioResult>;
  for (const model of core.models) results[model] = await solveModel(model, testCase.config, core, frequency, async (parameters) => solveWithSCS(SCS, parameters));
  output[testCase.name] = familyFromResults(testCase.config, results);
}
await writeFile(outputPath, JSON.stringify(output));
