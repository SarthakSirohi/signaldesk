import type { SavedResults } from "./results.js";

export function percent(share: number): string {
  return `${(share * 100).toFixed(1)}%`;
}

/** Shows what the results depend on. All methods of a run share the same setup. */
export function showSetup(finished: SavedResults[]): void {
  const knowledge = finished.find(({ run }) => run.knowledge)?.run.knowledge;
  const run = finished[0]?.run;
  if (!run) return;

  const { cpu, ramGib, gpu } = run.hardware;
  console.log(`Model: ${run.model}, with ${knowledge?.seedEntries ?? 0} seed entries`);
  console.log(`Hardware: ${cpu}, ${ramGib} GiB RAM, ${gpu}`);
}
