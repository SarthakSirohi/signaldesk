/** Resolves when the dependency can be used, and rejects with the reason when it can't. */
export type Check = () => Promise<void>;

export type DependencyHealth =
  | { status: "available" }
  | { status: "unavailable"; error: string };

export interface Health<Name extends string> {
  status: "ok" | "degraded";
  dependencies: Record<Name, DependencyHealth>;
}

/** Runs every check at once. A failed or slow check never affects the others. */
export async function getHealth<Name extends string>(
  checks: Record<Name, Check>,
  timeoutMs = 3000,
): Promise<Health<Name>> {
  const names = Object.keys(checks) as Name[];
  const results = await Promise.all(names.map((name) => runCheck(checks[name], timeoutMs)));

  const dependencies = Object.fromEntries(
    names.map((name, index) => [name, results[index]]),
  ) as Record<Name, DependencyHealth>;
  const allAvailable = results.every((result) => result.status === "available");

  return { status: allAvailable ? "ok" : "degraded", dependencies };
}

async function runCheck(check: Check, timeoutMs: number): Promise<DependencyHealth> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`no answer within ${timeoutMs} ms`)), timeoutMs);
  });

  try {
    await Promise.race([check(), timeout]);
    return { status: "available" };
  } catch (error) {
    return { status: "unavailable", error: error instanceof Error ? error.message : String(error) };
  } finally {
    clearTimeout(timer);
  }
}
