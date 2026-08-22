/// <reference lib="webworker" />
import { familyFromResults, solveModel } from "./analytics";
import { solveMaxSharpe } from "./scs";
import type { Model, ScenarioResult, WorkerRequest, WorkerResponse } from "./types";

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  if (event.data.kind !== "solve") return;
  const { config, core, frequency } = event.data;
  try {
    const results = {} as Record<Model, ScenarioResult>;
    for (let index = 0; index < core.models.length; index += 1) {
      const model = core.models[index];
      self.postMessage({ kind: "progress", current: index + 1, total: core.models.length, model } satisfies WorkerResponse);
      results[model] = await solveModel(model, config, core, frequency, solveMaxSharpe);
    }
    self.postMessage({ kind: "result", family: familyFromResults(config, results) } satisfies WorkerResponse);
  } catch (error) {
    self.postMessage({ kind: "error", message: error instanceof Error ? error.message : String(error) } satisfies WorkerResponse);
  }
};
