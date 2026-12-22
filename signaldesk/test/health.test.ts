import { describe, expect, it } from "vitest";
import { getHealth } from "../src/health.js";

const reachable = async () => {};
const refused = async () => {
  throw new Error("connection refused");
};

describe("getHealth", () => {
  it("is ok when every dependency is reachable", async () => {
    expect(await getHealth({ mongodb: reachable, kafka: reachable, ollama: reachable })).toEqual({
      status: "ok",
      dependencies: {
        mongodb: { status: "available" },
        kafka: { status: "available" },
        ollama: { status: "available" },
      },
    });
  });

  it("names the unavailable dependency and still reports the others", async () => {
    expect(await getHealth({ mongodb: reachable, kafka: reachable, ollama: refused })).toEqual({
      status: "degraded",
      dependencies: {
        mongodb: { status: "available" },
        kafka: { status: "available" },
        ollama: { status: "unavailable", error: "connection refused" },
      },
    });
  });

  it("reports a dependency that never answers as unavailable", async () => {
    const hangs = () => new Promise<void>(() => {});

    const health = await getHealth({ mongodb: reachable, kafka: reachable, ollama: hangs }, 20);

    expect(health.dependencies.ollama).toEqual({
      status: "unavailable",
      error: "no answer within 20 ms",
    });
  });
});
