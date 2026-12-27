import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";

/**
 * Local model through Ollama only. No hosted API is ever called.
 * Responses are cached by prompt hash so a rerun gives the same answers.
 */
export interface LlmOptions {
  model: string;
  host: string;
  cacheDir?: string;
}
export const DEFAULT_LLM: LlmOptions = {
  model: process.env.CGC_OLLAMA_MODEL ?? "qwen2.5:7b",
  host: process.env.CGC_OLLAMA_HOST ?? "http://127.0.0.1:11434",
};

export class LocalModel {
  calls = 0;
  constructor(private readonly opts: LlmOptions) {}

  /** `extra` adds Ollama options (context size, output cap); without it the cache key is the PR B one. */
  async json<T>(prompt: string, schema: z.ZodType<T, z.ZodTypeDef, unknown>, extra?: Record<string, number>): Promise<T | undefined> {
    this.calls++;
    const keyText = extra ? `${this.opts.model}\n${JSON.stringify(extra)}\n${prompt}` : `${this.opts.model}\n${prompt}`;
    const key = createHash("sha256").update(keyText).digest("hex").slice(0, 32);
    const file = this.opts.cacheDir ? join(this.opts.cacheDir, `${key}.json`) : undefined;
    let raw: string | undefined;
    if (file) raw = await readFile(file, "utf8").catch(() => undefined);
    if (raw === undefined) {
      const res = await fetch(`${this.opts.host}/api/generate`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ model: this.opts.model, prompt, format: "json", stream: false, options: { temperature: 0, seed: 1, ...extra } }),
      });
      if (!res.ok) throw new Error(`Ollama returned ${res.status}. Is "ollama serve" running with ${this.opts.model} pulled?`);
      raw = ((await res.json()) as { response: string }).response;
      if (file && this.opts.cacheDir) {
        await mkdir(this.opts.cacheDir, { recursive: true });
        await writeFile(file, raw);
      }
    }
    try {
      const parsed = schema.safeParse(JSON.parse(raw));
      return parsed.success ? parsed.data : undefined;
    } catch {
      return undefined;
    }
  }
}

const Repair = z.object({
  code: z.string().nullable().optional(),
  units: z.number().int().nullable().optional(),
  date: z.string().nullable().optional(),
  amount: z.string().nullable().optional(),
});
export type Repair = z.infer<typeof Repair>;

/** Read one line the rules could not parse (usually OCR damage). */
export function repairLine(m: LocalModel, expect: "diagnosis" | "procedure" | "bill_line", line: string) {
  const what = {
    diagnosis: 'the ICD-10-CM code at the start of the line. The rest of the line is the code description and can help you read a damaged code. Rules: never change a digit; OCR may print S as $, § or 5, the dot as - or ,, and may double or drop a letter X; injury codes (S, T) always end with a 7th character A, D or S. Return {"code": "<code or null>"}',
    procedure: 'a 5-digit CPT procedure code and optional unit count written like x2. Return {"code": "<code or null>", "units": <number or null>}',
    bill_line: 'a bill row: service date (MM/DD/YYYY), 5-digit CPT code, units and dollar amount. Return {"date": "...", "code": "...", "units": <number>, "amount": "$0.00"}',
  }[expect];
  const prompt = `This line comes from an OCR scan of a medical record and may contain OCR errors.\nLine: "${line}"\nExtract ${what}. Copy values only if they are readable in the line. Use null when unsure. Answer with JSON only.`;
  return m.json(prompt, Repair);
}

const Related = z.object({ related: z.boolean() });

/** Is a prior condition about a body part injured in this case? */
export async function isRelated(m: LocalModel, condition: string, injuries: string[]): Promise<boolean | undefined> {
  const prompt = `A personal-injury claim lists these injuries from the incident:\n${injuries.map((x) => `- ${x}`).join("\n")}\n\nThe patient's history also lists: "${condition}".\nIs this prior condition a pre-existing problem of the same body part or region as one of the injuries? Answer with JSON only: {"related": true} or {"related": false}.`;
  return (await m.json(prompt, Related))?.related;
}
