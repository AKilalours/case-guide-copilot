import { execFileSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import { fileURLToPath } from "node:url";
import { runCase } from "@cgc/extract";
import { misses, runFaultSuite, toMarkdown, type Target } from "./fault-suite.js";
import { startMockServer } from "./mock-server.js";
import { openAdapter, storedTokens, type AdapterSpec } from "./open.js";
import { CALLBACK, loadSession, refresh, signIn, signOut } from "./salesforce-auth.js";
import { assertTestOrg, setUpOrg } from "./salesforce-setup.js";
import { SalesforceCaseSystem } from "./salesforce.js";
import { CaseSystemError, documentKey, noteKey } from "./types.js";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const MOCK_PORT = 4010;
const [command, ...args] = process.argv.slice(2);

const USAGE = `usage: pnpm connect <command>
  salesforce:login      sign in to your Salesforce test org in the browser
  salesforce:setup      create the custom objects in that org (safe to repeat)
  salesforce:check      confirm the sign-in works and the org is a Developer Edition org
  salesforce:logout     forget the saved sign-in on this computer
  mock:serve            run the MOCK case system on port ${MOCK_PORT}
  push <mock|salesforce> <caseId>   send one sample case's documents and chronology
  faults <mock|salesforce>          run the fault suite and write results/connectors-<name>.md`;

async function salesforceSpec(): Promise<AdapterSpec> {
  const s = await refresh(await loadSession());
  await assertTestOrg(new SalesforceCaseSystem({ baseUrl: s.instanceUrl, tokens: storedTokens() }));
  return { adapter: "salesforce", baseUrl: s.instanceUrl };
}

async function push(name: string, caseId: string) {
  if (!/^[A-Z]+-[A-Z0-9]+$/.test(caseId)) throw new CaseSystemError("expected a sample case id such as PI-001", "USAGE");
  const spec: AdapterSpec = name === "salesforce" ? await salesforceSpec() : { adapter: "mock", baseUrl: `http://127.0.0.1:${MOCK_PORT}` };
  const system = openAdapter(spec);
  const dir = join(ROOT, "data", "generated", "cases", caseId);
  const input = JSON.parse(await readFile(join(dir, "case.json"), "utf8")) as { documents: { docId: string; files: string[] }[] };
  const result = await runCase(dir, { config: "rules", ocrCacheDir: join(ROOT, "data", "generated", ".ocr-cache") });
  await system.seedCase({ caseRef: caseId, status: "Open", incidentDate: null, clientName: `Sample client ${caseId}`, clientDob: null });
  const writes = [];
  for (const d of input.documents) {
    const file = d.files.find((f) => f.endsWith(".pdf")) ?? d.files[0]!;
    const doc = { sourceRef: `${caseId}/${d.docId}`, title: d.docId, fileName: basename(file), content: await readFile(join(dir, file)) };
    writes.push(await system.attachDocument(caseId, doc, documentKey(caseId, doc)));
  }
  const body = ["Chronology (sample data)", ...result.chronology.map((e) =>
    `${e.date}  ${e.provider}  ${e.diagnoses.map((x) => x.code).join(", ")}  [${e.docId} p${e.dateCite.page} l${e.dateCite.line}]`)].join("\n");
  const note = { sourceRef: `${caseId}/chronology`, body };
  writes.push(await system.addNote(caseId, note, noteKey(caseId, note)));
  const held = await system.fetchCase(caseId);
  console.log(`${system.label}: ${writes.filter((w) => !w.replayed).length} new, ${writes.filter((w) => w.replayed).length} already there. ${caseId} now holds ${held.documents.length} documents and ${held.notes.length} notes.`);
}

async function faults(name: string) {
  const git = (...a: string[]) => execFileSync("git", ["-C", ROOT, ...a], { encoding: "utf8" }).trim();
  const meta = { commit: git("rev-parse", "--short", "HEAD"), dirty: git("status", "--porcelain") !== "", ranAt: new Date().toISOString() };
  const mock = name === "mock" ? await startMockServer() : null;
  const target: Target = mock
    ? { spec: { adapter: "mock", baseUrl: mock.url, retry: { attempts: 6, baseMs: 20, maxMs: 500, timeoutMs: 10_000 } }, refusal: { status: 429, body: { error: "RATE_LIMITED" } } }
    : { spec: { ...(await salesforceSpec()), retry: { attempts: 6, baseMs: 200, maxMs: 5_000, timeoutMs: 60_000 } }, refusal: { status: 403, body: [{ errorCode: "REQUEST_LIMIT_EXCEEDED", message: "injected by the fault proxy" }] } };
  try {
    const label = openAdapter(target.spec).label;
    const report = await runFaultSuite(target, (s) => console.log(s));
    const out = join(ROOT, "results", `connectors-${name}`);
    await mkdir(dirname(out), { recursive: true });
    await writeFile(`${out}.json`, JSON.stringify({ label, ...meta, ...report }, null, 2) + "\n");
    await writeFile(`${out}.md`, toMarkdown(label, report, meta));
    console.log(`\n${toMarkdown(label, report, meta)}`);
    if (misses(report).length) process.exitCode = 1;
  } finally {
    await mock?.close();
  }
}

async function main() {
  const [name, caseId] = args;
  const known = name === "mock" || name === "salesforce";
  if (command === "salesforce:login") {
    const ask = createInterface({ input: process.stdin, output: process.stdout });
    console.log(`Your External Client App needs this callback URL: ${CALLBACK}`);
    const url = (await ask.question("Your org's address (https://....my.salesforce.com): ")).trim();
    const id = (await ask.question("Consumer Key of your External Client App: ")).trim();
    ask.close();
    await signIn(url, id);
    await salesforceSpec();
    console.log("Signed in to the Salesforce test org. Next: pnpm connect salesforce:setup");
  } else if (command === "salesforce:setup") {
    const spec = await salesforceSpec();
    const tokens = storedTokens();
    await setUpOrg(new SalesforceCaseSystem({ baseUrl: spec.baseUrl, tokens }), spec.baseUrl, tokens, (await loadSession()).userId);
    console.log("The Salesforce test org is ready: Matter, Case Contact, Case Document and Case Note.");
  } else if (command === "salesforce:check") {
    await salesforceSpec();
    console.log("Signed in, and the org is a Developer Edition org.");
  } else if (command === "salesforce:logout") {
    await signOut();
    console.log("Forgot the saved sign-in on this computer.");
  } else if (command === "mock:serve") {
    console.log(`MOCK case system on ${(await startMockServer(MOCK_PORT)).url}. Not any real product. Stop with Ctrl+C.`);
  } else if (command === "push" && known && caseId) await push(name, caseId);
  else if (command === "faults" && known) await faults(name);
  else { console.error(USAGE); process.exitCode = 2; }
}

main().catch((e: unknown) => {
  console.error(e instanceof CaseSystemError ? e.message : e);
  process.exitCode = 1;
});
