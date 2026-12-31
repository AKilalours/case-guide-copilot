import { createServer } from "node:http";
import { listen, readBody } from "./mock-server.js";

/**
 * What happens to one request:
 * pass; drop-response (the target does the work, the reply is lost); refuse (never reaches the target);
 * kill-before (sender dies, nothing sent on); kill-stored (stored, sender dies before the reply);
 * kill-replied (sender dies right after the reply is sent).
 */
export type Fault = "pass" | "drop-response" | "refuse" | "kill-before" | "kill-stored" | "kill-replied";
export interface Refusal { status: number; body: unknown }
export interface FaultPlan { fault: (request: number, write: number | null) => Fault; refusal: Refusal; kill?: () => Promise<void> }

const SKIP = new Set(["host", "connection", "content-length", "transfer-encoding", "accept-encoding", "keep-alive"]);

/** A local proxy in front of a case system that injects faults. Listens on this machine only. */
export async function startFaultProxy(upstream: string, plan: FaultPlan) {
  const counts = { requests: 0, writes: 0, faults: {} as Partial<Record<Fault, number>> };
  const server = createServer(async (req, res) => {
    try {
      const body = await readBody(req);
      const isWrite = req.method === "POST";
      const fault = plan.fault(++counts.requests, isWrite ? ++counts.writes : null);
      counts.faults[fault] = (counts.faults[fault] ?? 0) + 1;
      if (fault === "kill-before") { await plan.kill?.(); res.destroy(); return; }
      if (fault === "refuse") {
        res.writeHead(plan.refusal.status, { "content-type": "application/json" }).end(JSON.stringify(plan.refusal.body));
        return;
      }
      const headers = Object.fromEntries(Object.entries(req.headers).filter(([k, v]) => !SKIP.has(k) && typeof v === "string")) as Record<string, string>;
      const up = await fetch(`${upstream}${req.url}`, { method: req.method!, headers, redirect: "error", ...(body.length ? { body: new Uint8Array(body) } : {}) });
      const out = Buffer.from(await up.arrayBuffer());
      if (fault === "kill-stored") await plan.kill?.();
      if (fault === "kill-stored" || fault === "drop-response") { res.destroy(); return; }
      res.writeHead(up.status, { "content-type": up.headers.get("content-type") ?? "application/json" });
      res.end(out, () => { if (fault === "kill-replied") void plan.kill?.(); });
    } catch {
      res.destroy();
    }
  });
  return { ...(await listen(server)), counts };
}
