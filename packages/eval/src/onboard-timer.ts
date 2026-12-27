/**
 * pnpm onboard:start <family>   before opening the family's onboarding sample
 * pnpm onboard:stop <family>    when its source profile is done
 *
 * Records wall-clock onboarding time per source in results/onboarding-times.json
 * (docs/eval-plan-layouts.md). Onboarding is AI-assisted: profiles are written with an AI coding tool.
 */
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { ROOT } from "./paths.js";

const [cmd, family] = process.argv.slice(2);
if (!["start", "stop"].includes(cmd ?? "") || !family || !/^[A-Z]$/.test(family)) {
  console.error("usage: pnpm onboard:start <A|B|C|D>  /  pnpm onboard:stop <A|B|C|D>");
  process.exit(2);
}
const file = join(ROOT, "results", "onboarding-times.json");
const times: Record<string, { start: string; stop?: string; minutes?: number; assisted: string }> = existsSync(file) ? JSON.parse(await readFile(file, "utf8")) : {};
const now = new Date();
if (cmd === "start") {
  if (times[family]) {
    console.error(`family ${family} was already started at ${times[family]!.start}; times are not reset.`);
    process.exit(1);
  }
  times[family] = { start: now.toISOString(), assisted: "AI-assisted (AI coding tool)" };
} else {
  const t = times[family];
  if (!t) {
    console.error(`family ${family} was never started.`);
    process.exit(1);
  }
  if (t.stop) {
    console.error(`family ${family} already stopped at ${t.stop}.`);
    process.exit(1);
  }
  t.stop = now.toISOString();
  t.minutes = Math.round(((now.getTime() - Date.parse(t.start)) / 60000) * 10) / 10;
}
await mkdir(join(ROOT, "results"), { recursive: true });
await writeFile(file, JSON.stringify(times, null, 2) + "\n");
console.log(cmd === "start" ? `family ${family}: started ${now.toISOString()}` : `family ${family}: ${times[family]!.minutes} minutes`);
