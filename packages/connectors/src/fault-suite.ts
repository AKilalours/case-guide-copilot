import { spawn, type ChildProcess } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { startFaultProxy, type Fault, type FaultPlan, type Refusal } from "./fault-proxy.js";
import { openAdapter, type AdapterSpec } from "./open.js";
import { sendAll, sendJob, type Job } from "./sender.js";
import { CaseSystemError, documentKey, type Tally, type WriteMode } from "./types.js";

export const ITEMS = 40;
export const KILLS = 15;

export interface Target { spec: AdapterSpec; /** What this system answers when it is rate limiting. */ refusal: Refusal }
export interface Row {
  scenario: string; mode: WriteMode; items: number; writesSent: number; faults: number; kills: number;
  duplicateRecords: number; duplicateFiles: number; missing: number;
}
export interface Report { rows: Row[]; parallel: { pairs: number; duplicates: number; missing: number }; reusedKey: { refused: boolean; firstRecordIntact: boolean } }

export function makeJobs(caseRef: string, n = ITEMS): Job[] {
  return Array.from({ length: n }, (_, i): Job => {
    const sourceRef = `${caseRef}/item-${String(i + 1).padStart(2, "0")}`;
    return i % 2
      ? { kind: "note", caseRef, sourceRef, body: `Sample note ${i + 1}` }
      : { kind: "document", caseRef, sourceRef, title: `Sample document ${i + 1}`, fileName: `item-${i + 1}.txt`, contentBase64: Buffer.from(`Sample record ${sourceRef}\n`).toString("base64") };
  });
}

export function score(jobs: Job[], t: Tally) {
  const extra = (r: Record<string, number>) => Object.values(r).reduce((s, n) => s + Math.max(0, n - 1), 0);
  const noRecord = jobs.filter((j) => !t.records[j.sourceRef]).length;
  const noFile = jobs.filter((j) => j.kind === "document" && t.records[j.sourceRef] && !t.files[j.sourceRef]).length;
  return { duplicateRecords: extra(t.records), duplicateFiles: extra(t.files), missing: noRecord + noFile };
}

const KILL_POINTS: Fault[] = ["kill-stored", "kill-before", "kill-replied"];

/** Starts the sender as a real process, kills it on every second write, and restarts it until the work is done. */
async function killedSender(spec: AdapterSpec, target: Target, jobs: Job[], dir: string) {
  let child: ChildProcess | undefined;
  let kills = 0;
  const gone = (c: ChildProcess) => new Promise<void>((ok) => (c.exitCode !== null || c.signalCode !== null ? ok() : c.once("exit", () => ok())));
  const plan: FaultPlan = {
    refusal: target.refusal,
    fault: (_r, w) => (w !== null && w % 2 === 0 && kills < KILLS ? KILL_POINTS[kills++ % KILL_POINTS.length]! : "pass"),
    kill: async () => { child!.kill("SIGKILL"); await gone(child!); },
  };
  const proxy = await startFaultProxy(target.spec.baseUrl, plan);
  const jobsFile = join(dir, `jobs-${spec.mode}.json`);
  const journalFile = join(dir, `journal-${spec.mode}.txt`);
  await writeFile(jobsFile, JSON.stringify(jobs));
  const tsx = pathToFileURL(createRequire(import.meta.url).resolve("tsx")).href;
  const env = { ...process.env, CGC_SENDER: JSON.stringify({ spec: { ...spec, baseUrl: proxy.url }, jobsFile, journalFile }) };
  let killed = 0;
  try {
    for (;;) {
      child = spawn(process.execPath, ["--import", tsx, fileURLToPath(new URL("./sender.ts", import.meta.url))], { env, stdio: ["ignore", "ignore", "pipe"] });
      let err = "";
      child.stderr!.on("data", (d) => (err += d));
      await gone(child);
      if (child.signalCode === "SIGKILL") { killed++; continue; }
      if (child.exitCode !== 0) throw new Error(`sender failed: ${err.slice(-600)}`);
      return { counts: proxy.counts, kills: killed };
    }
  } finally {
    await proxy.close();
  }
}

/** The one suite every adapter must pass. Counts come from the target itself, not from the sender. */
export async function runFaultSuite(target: Target, log: (s: string) => void = () => {}): Promise<Report> {
  const direct = openAdapter({ ...target.spec, mode: "idempotent" });
  const run = `FAULT-${Date.now().toString(36)}`;
  const dir = await mkdtemp(join(tmpdir(), "cgc-faults-"));
  const rows: Row[] = [];
  const withCase = async <T>(name: string, use: (caseRef: string) => Promise<T>): Promise<T> => {
    const caseRef = `${run}-${name}`;
    await direct.seedCase({ caseRef, status: "Open", incidentDate: "2026-01-15", clientName: "Sample Client", clientDob: "1980-01-01" });
    try { return await use(caseRef); } finally { await direct.removeCase(caseRef); }
  };
  try {
    for (const mode of ["blind", "idempotent"] as const) {
      const simple: [string, FaultPlan["fault"]][] = [
        ["Dropped responses", (r) => (r % 3 === 0 ? "drop-response" : "pass")],
        ["Rate limits", (r) => (r % 4 === 1 || r % 4 === 2 ? "refuse" : "pass")],
      ];
      for (const [scenario, fault] of simple)
        rows.push(await withCase(`${scenario[0]}-${mode}`, async (caseRef) => {
          const jobs = makeJobs(caseRef);
          const proxy = await startFaultProxy(target.spec.baseUrl, { fault, refusal: target.refusal });
          try { await sendAll(openAdapter({ ...target.spec, mode, baseUrl: proxy.url }), jobs, join(dir, `${scenario}-${mode}`)); } finally { await proxy.close(); }
          const { pass: _pass, ...injected } = proxy.counts.faults;
          return { scenario, mode, items: jobs.length, writesSent: proxy.counts.writes, faults: Object.values(injected).reduce((a, b) => a + b, 0), kills: 0, ...score(jobs, await direct.tally(caseRef)) };
        }));
      rows.push(await withCase(`K-${mode}`, async (caseRef) => {
        const jobs = makeJobs(caseRef);
        const { counts, kills } = await killedSender({ ...target.spec, mode }, target, jobs, dir);
        return { scenario: "Sender killed", mode, items: jobs.length, writesSent: counts.writes, faults: kills, kills, ...score(jobs, await direct.tally(caseRef)) };
      }));
      for (const r of rows.slice(-3)) log(`${r.scenario} (${r.mode}): ${r.duplicateRecords} duplicate records, ${r.duplicateFiles} duplicate files, ${r.missing} missing`);
    }
    const parallel = await withCase("P", async (caseRef) => {
      const jobs = makeJobs(caseRef, 5);
      await Promise.all(jobs.flatMap((j) => [sendJob(direct, j), sendJob(direct, j)]));
      const s = score(jobs, await direct.tally(caseRef));
      return { pairs: jobs.length, duplicates: s.duplicateRecords + s.duplicateFiles, missing: s.missing };
    });
    const reusedKey = await withCase("R", async (caseRef) => {
      const doc = { sourceRef: `${caseRef}/a`, title: "First", fileName: "a.txt", content: Buffer.from("first") };
      const key = documentKey(caseRef, doc);
      await direct.attachDocument(caseRef, doc, key);
      const refused = await direct.attachDocument(caseRef, { ...doc, title: "Second", content: Buffer.from("second") }, key)
        .then(() => false, (e: unknown) => { if (e instanceof CaseSystemError && e.code === "KEY_REUSED") return true; throw e; });
      const held = await direct.fetchCase(caseRef);
      return { refused, firstRecordIntact: held.documents.length === 1 && held.documents[0]!.title === "First" };
    });
    return { rows, parallel, reusedKey };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** The pre-registered targets in docs/connector-plan.md. Returns what was missed. */
export function misses(r: Report): string[] {
  const out: string[] = [];
  for (const x of r.rows) {
    if (x.scenario === "Sender killed" && x.kills !== KILLS) out.push(`${x.mode}: ${x.kills} kills, expected ${KILLS}`);
    if (x.mode === "idempotent" && x.duplicateRecords + x.duplicateFiles + x.missing > 0) out.push(`${x.scenario}: ${x.duplicateRecords} duplicate records, ${x.duplicateFiles} duplicate files, ${x.missing} missing`);
  }
  if (r.parallel.duplicates || r.parallel.missing) out.push(`Same key at once: ${r.parallel.duplicates} duplicates, ${r.parallel.missing} missing`);
  if (!r.reusedKey.refused || !r.reusedKey.firstRecordIntact) out.push("Key reused with different content was not handled");
  return out;
}

export function toMarkdown(label: string, r: Report, meta: { commit: string; dirty: boolean; ranAt: string }): string {
  const bad = misses(r);
  return [
    `# Fault suite: ${label}`, "",
    `Run ${meta.ranAt} at commit \`${meta.commit}\`${meta.dirty ? " with uncommitted changes" : ""}. Faults, including rate limits, are injected by a local proxy.`, "",
    "| Scenario | Retries | Items | Writes sent | Faults | Duplicate records | Duplicate files | Missing | Target |",
    "|---|---|---|---|---|---|---|---|---|",
    ...r.rows.map((x) => `| ${x.scenario}${x.kills ? ` ${x.kills} times` : ""} | ${x.mode} | ${x.items} | ${x.writesSent} | ${x.faults} | ${x.duplicateRecords} | ${x.duplicateFiles} | ${x.missing} | ${x.mode === "blind" ? "none" : x.duplicateRecords + x.duplicateFiles + x.missing ? "0 ✗" : "0 ✓"} |`),
    "",
    `- Same key sent twice at once, ${r.parallel.pairs} pairs: ${r.parallel.duplicates} duplicates, ${r.parallel.missing} missing.`,
    `- Key reused with different content: ${r.reusedKey.refused ? "refused" : "NOT refused"}, first record ${r.reusedKey.firstRecordIntact ? "unchanged" : "CHANGED"}.`,
    `- Pre-registered targets: ${bad.length ? `MISSED (${bad.join("; ")})` : "all met"}.`, "",
  ].join("\n");
}
