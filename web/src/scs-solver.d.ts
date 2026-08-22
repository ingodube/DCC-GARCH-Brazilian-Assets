declare module "scs-solver" {
  export default function createSCS(options?: Record<string, unknown>): Promise<unknown>;
}

declare module "scs-solver/dist/scs.wasm?url" {
  const url: string;
  export default url;
}
