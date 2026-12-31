import { DEFAULT_RETRY, send, type Reply, type RetryPolicy } from "./http.js";
import {
  CaseSystemError, type CaseRecord, type CaseSystem, type CaseSystemAdmin, type DocumentInput, type NoteInput,
  type Tally, type WriteMode, type WriteResult,
} from "./types.js";

type Raw = {
  status: string; incidentDate: string | null; clientName: string; clientDob: string | null;
  documents: { id: string; sourceRef: string; title: string; file?: string }[];
  notes: { id: string; sourceRef: string; body: string }[];
};

/** Talks to the MOCK server in this repo. */
export class MockCaseSystem implements CaseSystem, CaseSystemAdmin {
  readonly label = "MOCK case system";
  constructor(private readonly o: { baseUrl: string; mode?: WriteMode; retry?: RetryPolicy }) {}

  private async call(method: string, path: string, body?: unknown, key?: string): Promise<Reply> {
    const r = await send(`${this.o.baseUrl}${path}`, {
      method,
      headers: { "content-type": "application/json", ...(key && this.o.mode !== "blind" ? { "idempotency-key": key } : {}) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }, this.o.retry ?? DEFAULT_RETRY);
    if (r.status >= 400) {
      const code = (r.body as { error?: string } | null)?.error ?? "ERROR";
      throw new CaseSystemError(`${this.label}: ${code}`, code, r.status);
    }
    return r;
  }
  private path = (caseRef: string, kind = "") => `/cases/${encodeURIComponent(caseRef)}${kind}`;
  private raw = async (caseRef: string) => (await this.call("GET", this.path(caseRef))).body as Raw;

  async fetchCase(caseRef: string): Promise<CaseRecord> {
    const c = await this.raw(caseRef);
    return {
      caseRef, status: c.status, incidentDate: c.incidentDate, client: { name: c.clientName, dob: c.clientDob },
      documents: c.documents.map(({ id, sourceRef, title }) => ({ id, sourceRef, title })),
      notes: c.notes.map(({ id, sourceRef, body }) => ({ id, sourceRef, body })),
    };
  }
  async attachDocument(caseRef: string, d: DocumentInput, key: string): Promise<WriteResult> {
    const body = { sourceRef: d.sourceRef, title: d.title, fileName: d.fileName, file: d.content.toString("base64") };
    return (await this.call("POST", this.path(caseRef, "/documents"), body, key)).body as WriteResult;
  }
  async addNote(caseRef: string, n: NoteInput, key: string): Promise<WriteResult> {
    return (await this.call("POST", this.path(caseRef, "/notes"), n, key)).body as WriteResult;
  }

  async seedCase(c: Parameters<CaseSystemAdmin["seedCase"]>[0]) { await this.call("PUT", this.path(c.caseRef), c); }
  async removeCase(caseRef: string) { await this.call("DELETE", this.path(caseRef)); }
  async tally(caseRef: string): Promise<Tally> {
    const c = await this.raw(caseRef);
    const t: Tally = { records: {}, files: {} };
    for (const i of [...c.documents, ...c.notes]) t.records[i.sourceRef] = (t.records[i.sourceRef] ?? 0) + 1;
    for (const d of c.documents) if (d.file) t.files[d.sourceRef] = (t.files[d.sourceRef] ?? 0) + 1;
    return t;
  }
}
