import type { CoreData, Frequency, FrequencyData } from "./types";

const cache = new Map<string, Promise<unknown>>();

function assetUrl(path: string): string {
  return `${import.meta.env.BASE_URL}data/${path}`;
}

async function loadJson<T>(path: string): Promise<T> {
  if (!cache.has(path)) {
    cache.set(path, fetch(assetUrl(path)).then((response) => {
      if (!response.ok) throw new Error(`Unable to load ${path}: HTTP ${response.status}`);
      return response.json();
    }));
  }
  return cache.get(path) as Promise<T>;
}

export const loadCore = () => loadJson<CoreData>("core.json");
export const loadFrequency = (frequency: Frequency) => loadJson<FrequencyData>(`frequency-${frequency}.json`);
