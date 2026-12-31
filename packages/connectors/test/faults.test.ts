import { expect, test } from "vitest";
import { KILLS, misses, runFaultSuite, type Report } from "../src/fault-suite.js";
import { startMockServer } from "../src/mock-server.js";
import { startStandIn, TOKEN } from "./salesforce-stand-in.js";

const retry = { attempts: 6, baseMs: 10, maxMs: 200, timeoutMs: 10_000 };

function check(r: Report) {
  expect(misses(r)).toEqual([]);
  const blind = (s: string) => r.rows.find((x) => x.mode === "blind" && x.scenario === s)!;
  // The faults must be real: the same run without keys has to go wrong.
  expect(blind("Dropped responses").duplicateRecords).toBeGreaterThan(0);
  expect(blind("Dropped responses").duplicateFiles).toBeGreaterThan(0);
  expect(blind("Sender killed").duplicateRecords).toBeGreaterThan(0);
  expect(r.rows.filter((x) => x.scenario === "Sender killed").map((x) => x.kills)).toEqual([KILLS, KILLS]);
  expect(r.rows.every((x) => x.faults > 0)).toBe(true);
}

test.concurrent("MOCK adapter passes the fault suite", async () => {
  const server = await startMockServer();
  try { check(await runFaultSuite({ spec: { adapter: "mock", baseUrl: server.url, retry }, refusal: { status: 429, body: { error: "RATE_LIMITED" } } })); } finally { await server.close(); }
}, 180_000);

test.concurrent("Salesforce adapter passes the fault suite against the local stand-in", async () => {
  const server = await startStandIn();
  const refusal = { status: 403, body: [{ errorCode: "REQUEST_LIMIT_EXCEEDED", message: "injected" }] };
  try { check(await runFaultSuite({ spec: { adapter: "salesforce", baseUrl: server.url, standInToken: TOKEN, retry }, refusal })); } finally { await server.close(); }
}, 180_000);
