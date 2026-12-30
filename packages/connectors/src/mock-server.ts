import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { sha256 } from "./types.js";

/** MOCK case system. Not any real product: it stands in for case systems this project has no access to. */
interface Item { id: string; sourceRef: string; title?: string; body?: string; file?: string }
interface MockCase { caseRef: string; status: string; incidentDate: string | null; clientName: string; clientDob: string | null; documents: Item[]; notes: Item[] }

export async function readBody(req: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  return Buffer.concat(chunks);
}

export async function listen(server: Server, port = 0): Promise<{ url: string; close: () => Promise<void> }> {
  await new Promise<void>((ok, fail) => { server.once("error", fail); server.listen(port, "127.0.0.1", ok); });
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    close: () => new Promise((ok) => { server.close(() => ok()); server.closeAllConnections(); }),
  };
}

export function startMockServer(port = 0) {
  const cases = new Map<string, MockCase>();
  const seen = new Map<string, { hash: string; id: string }>();
  let next = 1;
  const server = createServer(async (req, res) => {
    const reply = (status: number, body: unknown) => {
      res.writeHead(status, { "content-type": "application/json", "x-mock-case-system": "true" });
      res.end(JSON.stringify(body));
    };
    try {
      const raw = await readBody(req);
      const [root, ref, kind] = new URL(req.url ?? "/", "http://mock").pathname.split("/").filter(Boolean).map(decodeURIComponent);
      if (root !== "cases" || !ref) return reply(404, { error: "NOT_FOUND" });
      if (!kind && req.method === "PUT") {
        const old = cases.get(ref);
        cases.set(ref, { documents: [], notes: [], ...old, ...JSON.parse(raw.toString()), caseRef: ref });
        return reply(200, { ok: true });
      }
      const c = cases.get(ref);
      if (!c) return reply(404, { error: "NOT_FOUND" });
      if (!kind && req.method === "GET") return reply(200, c);
      if (!kind && req.method === "DELETE") { cases.delete(ref); return reply(200, { ok: true }); }
      if (req.method !== "POST" || (kind !== "documents" && kind !== "notes")) return reply(404, { error: "NOT_FOUND" });
      const header = req.headers["idempotency-key"];
      const key = typeof header === "string" ? `${ref}/${kind}/${header}` : null;
      const hash = sha256(raw);
      const before = key ? seen.get(key) : undefined;
      if (before) return before.hash === hash ? reply(200, { id: before.id, replayed: true }) : reply(422, { error: "KEY_REUSED" });
      const id = `mock-${next++}`;
      c[kind].push({ ...JSON.parse(raw.toString()), id });
      if (key) seen.set(key, { hash, id });
      return reply(201, { id, replayed: false });
    } catch {
      return reply(400, { error: "BAD_REQUEST" });
    }
  });
  return listen(server, port);
}
