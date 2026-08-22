import createSCS from "scs-solver";
import scsWasmUrl from "scs-solver/dist/scs.wasm?url";
import { solveWithSCS, type SCSModule } from "./scs-problem";

let modulePromise: Promise<SCSModule> | null = null;
const moduleInstance = () => {
  modulePromise ??= createSCS({ locateFile: () => scsWasmUrl }) as Promise<SCSModule>;
  return modulePromise;
};

export async function solveMaxSharpe(parameters: Parameters<typeof solveWithSCS>[1]): Promise<ReturnType<typeof solveWithSCS>> {
  return solveWithSCS(await moduleInstance(), parameters);
}
