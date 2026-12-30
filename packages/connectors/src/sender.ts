import { open, readFile } from "node:fs/promises";
import { openAdapter, type AdapterSpec } from "./open.js";
import { documentKey, noteKey, type CaseSystem } from "./types.js";

export type Job =
  | { kind: "document"; caseRef: string; sourceRef: string; title: string; fileName: string; contentBase64: string }
  | { kind: "note"; caseRef: string; sourceRef: string; body: string };

export async function sendJob(system: CaseSystem, job: Job) {
  if (job.kind === "note") return system.addNote(job.caseRef, job, noteKey(job.caseRef, job));
  const doc = { ...job, content: Buffer.from(job.contentBase64, "base64") };
  return system.attachDocument(job.caseRef, doc, documentKey(job.caseRef, doc));
}

/**
 * Sends jobs in order and notes each finished one in a journal, so a restart skips finished work. A kill
 * between the write and the journal entry means that write is sent again: only the key prevents a copy.
 */
export async function sendAll(system: CaseSystem, jobs: Job[], journalFile: string): Promise<void> {
  const before = await readFile(journalFile, "utf8").catch(() => "");
  const done = new Set(before.split("\n"));
  const journal = await open(journalFile, "a");
  try {
    if (before && !before.endsWith("\n")) await journal.write("\n");
    for (const job of jobs) {
      const id = `${job.caseRef}|${job.kind}|${job.sourceRef}`;
      if (done.has(id)) continue;
      await sendJob(system, job);
      await journal.write(`${id}\n`);
      await journal.sync();
    }
  } finally {
    await journal.close();
  }
}

/** Run as its own process by the fault suite, so it can be killed for real. */
if (process.env.CGC_SENDER) {
  const { spec, jobsFile, journalFile } = JSON.parse(process.env.CGC_SENDER) as { spec: AdapterSpec; jobsFile: string; journalFile: string };
  await sendAll(openAdapter(spec), JSON.parse(await readFile(jobsFile, "utf8")) as Job[], journalFile);
}
