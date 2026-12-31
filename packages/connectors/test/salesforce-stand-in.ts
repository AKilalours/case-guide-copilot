import { createServer } from "node:http";
import { listen, readBody } from "../src/mock-server.js";
import { OBJECTS } from "../src/salesforce-objects.js";

/**
 * Local stand-in for the few Salesforce REST calls the adapter makes, written from the public docs. It lets CI
 * run the adapter without an account. It is not Salesforce, and passing here says nothing about a real org.
 */
type Rec = Record<string, unknown> & { Id: string };
class SfFail extends Error { constructor(readonly status: number, readonly code: string) { super(code); } }

const UNIQUE = new Map(OBJECTS.map((o) => [o.name, o.fields.filter((f) => f.xml.includes("<unique>")).map((f) => f.name)]));

export const TOKEN = "stand-in";

export function startStandIn() {
  let db = new Map<string, Rec[]>();
  let next = 1;
  const table = (n: string) => { if (!db.has(n)) db.set(n, []); return db.get(n)!; };
  const TARGET: Record<string, string> = { Matter__r: "Matter__c", Client__r: "Case_Contact__c" };
  const field = (r: Rec, path: string): unknown => {
    const [head, ...rest] = path.split(".");
    if (!rest.length) return r[head!] ?? null;
    const parent = table(TARGET[head!]!).find((x) => x.Id === r[head!.replace("__r", "__c")]);
    return parent ? field(parent, rest.join(".")) : null;
  };
  const insert = (object: string, body: Record<string, unknown>) => {
    const r: Rec = { Id: `${object}-${next++}` };
    for (const [k, v] of Object.entries(body)) {
      if (!k.endsWith("__r")) { r[k] = v; continue; }
      const [ext, value] = Object.entries(v as object)[0]!;
      const parent = table(TARGET[k]!).find((x) => x[ext] === value);
      if (!parent) throw new SfFail(400, "INVALID_FIELD");
      r[k.replace("__r", "__c")] = parent.Id;
    }
    for (const u of UNIQUE.get(object) ?? []) if (r[u] && table(object).some((x) => x[u] === r[u])) throw new SfFail(400, "DUPLICATE_VALUE");
    table(object).push(r);
    if (object === "ContentVersion") table("ContentDocumentLink").push({ Id: `link-${next++}`, ContentDocumentId: `file-${next++}`, LinkedEntityId: body.FirstPublishLocationId });
    return r.Id;
  };
  const error = (code: string) => [{ errorCode: code, message: code }];
  const route = (method: string, url: URL, body: unknown): [number, unknown] => {
    const path = url.pathname.replace(/^\/services\/data\/v[\d.]+/, "");
    if (method === "POST" && path === "/composite") {
      const { compositeRequest } = body as { compositeRequest: { url: string; referenceId: string; body: Record<string, unknown> }[] };
      const before = structuredClone(db);
      const ids: Record<string, string> = {};
      const out: { referenceId: string; httpStatusCode: number; body: unknown }[] = [];
      for (const s of compositeRequest) {
        try {
          const filled = JSON.parse(JSON.stringify(s.body).replace(/@\{(\w+)\.id\}/g, (_m, r: string) => ids[r]!)) as Record<string, unknown>;
          ids[s.referenceId] = insert(s.url.split("/").pop()!, filled);
          out.push({ referenceId: s.referenceId, httpStatusCode: 201, body: { id: ids[s.referenceId], success: true, errors: [] } });
        } catch (e) {
          if (!(e instanceof SfFail)) throw e;
          db = before;
          return [200, { compositeResponse: compositeRequest.map((x) => ({ referenceId: x.referenceId, httpStatusCode: 400, body: error(x === s ? e.code : "PROCESSING_HALTED") })) }];
        }
      }
      return [200, { compositeResponse: out }];
    }
    if (method === "GET" && path === "/query") {
      const m = /^SELECT (.+) FROM (\w+) WHERE ([\w.]+) (=|IN) (.+)$/.exec(url.searchParams.get("q")!);
      if (!m) return [400, error("MALFORMED_QUERY")];
      const wanted = [...m[5]!.matchAll(/'((?:[^'\\]|\\.)*)'/g)].map((x) => x[1]!.replace(/\\(.)/g, "$1"));
      const records = table(m[2]!).filter((r) => wanted.includes(String(field(r, m[3]!)))).map((r) => {
        const row: Record<string, unknown> = {};
        for (const f of m[1]!.split(", ")) {
          const [a, b] = f.split(".");
          if (b) row[a!] = { ...(row[a!] as object), [b]: field(r, f) }; else row[a!] = field(r, f);
        }
        return row;
      });
      return [200, { records, done: true }];
    }
    const up = /^\/sobjects\/(\w+)\/(\w+)\/(.+)$/.exec(path);
    if (method === "PATCH" && up) {
      const [, object, ext, value] = up;
      return [200, { id: insert(object!, { ...(body as object), [ext!]: decodeURIComponent(value!) }), success: true, created: true }];
    }
    if (method === "DELETE" && path === "/composite/sobjects") {
      const ids = url.searchParams.get("ids")!.split(",");
      for (const [k, rows] of db) db.set(k, rows.filter((r) => !ids.includes(r.Id) && !ids.includes(String(r.ContentDocumentId))));
      return [200, ids.map((id) => ({ id, success: true, errors: [] }))];
    }
    return [404, error("NOT_FOUND")];
  };
  const server = createServer(async (req, res) => {
    const raw = (await readBody(req)).toString();
    let out: [number, unknown];
    try {
      out = req.headers.authorization === `Bearer ${TOKEN}` ? route(req.method!, new URL(req.url!, "http://local"), raw ? JSON.parse(raw) : null) : [401, error("INVALID_SESSION_ID")];
    } catch (e) { out = e instanceof SfFail ? [e.status, error(e.code)] : [500, error("STAND_IN_BUG")]; }
    res.writeHead(out[0], { "content-type": "application/json" }).end(JSON.stringify(out[1]));
  });
  return listen(server);
}
