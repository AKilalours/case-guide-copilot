/**
 * Official ICD-10-CM code list (CMS, FY2027 release, effective October 1, 2026).
 * ICD-10-CM is a US government work in the public domain; the file is not committed because of its
 * size (6.4 MB). `pnpm codes:fetch` downloads it, checks the SHA-256 below and extracts the code list.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { ROOT } from "./paths.js";

export const ICD10CM = {
  release: "FY2027",
  url: "https://www.cms.gov/files/zip/2027-code-descriptions-tabular-order.zip",
  sha256: "91c6c9d1117764ce72375a0f3a5493b1725dafbc1ab283b55799076c9e194965",
  member: "Code Descriptions/icd10cm_codes_2027.txt",
};
export const REF_DIR = join(ROOT, "data", "reference", "icd10cm");
export const CODES_FILE = join(REF_DIR, "icd10cm_codes_2027.txt");

export async function fetchIcd10cm(): Promise<void> {
  if (existsSync(CODES_FILE)) {
    console.log(`already present: ${CODES_FILE}`);
    return;
  }
  await mkdir(REF_DIR, { recursive: true });
  const zip = join(REF_DIR, "codes.zip");
  console.log(`downloading ${ICD10CM.url}`);
  // curl handles the slow server and resumes; it is on every supported OS.
  execFileSync("curl", ["-sSL", "--retry", "3", "-C", "-", "-m", "900", "-A", "case-guide-copilot-fetch", "-o", zip, ICD10CM.url], { stdio: "inherit" });
  const digest = createHash("sha256").update(await readFile(zip)).digest("hex");
  if (digest !== ICD10CM.sha256) throw new Error(`checksum mismatch: got ${digest}, expected ${ICD10CM.sha256}`);
  const text = execFileSync("unzip", ["-p", zip, ICD10CM.member], { maxBuffer: 64 << 20 }).toString("utf8");
  await writeFile(CODES_FILE, text);
  console.log(`wrote ${CODES_FILE} (${text.split("\n").filter(Boolean).length} codes, ${ICD10CM.release})`);
}

/** Billable ICD-10-CM codes, stored without the dot (S134XXA). */
export async function loadIcd10cm(): Promise<Set<string>> {
  if (!existsSync(CODES_FILE)) throw new Error("ICD-10-CM list missing: run pnpm codes:fetch");
  const set = new Set<string>();
  for (const line of (await readFile(CODES_FILE, "utf8")).split("\n")) {
    const code = line.slice(0, 8).trim();
    if (code) set.add(code);
  }
  return set;
}

export const isRealCode = (codes: Set<string>, code: string) => codes.has(code.replace(".", "").toUpperCase());
