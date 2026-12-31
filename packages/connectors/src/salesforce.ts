import { DEFAULT_RETRY, send, type Reply, type RetryPolicy } from "./http.js";
import { API_VERSION } from "./salesforce-objects.js";
import {
  CaseSystemError, documentHash, noteHash, type CaseRecord, type CaseSystem, type CaseSystemAdmin, type DocumentInput,
  type NoteInput, type Tally, type WriteMode, type WriteResult,
} from "./types.js";

export interface TokenSource { current(): Promise<string>; renew(): Promise<string> }
export interface SalesforceOptions { baseUrl: string; tokens: TokenSource; mode?: WriteMode; retry?: RetryPolicy; label?: string }

type SfError = { errorCode?: string; message?: string };
type SubResult = { referenceId: string; httpStatusCode: number; body: unknown };
type Row = Record<string, unknown> & { Id: string };

const DATA = `/services/data/v${API_VERSION}`;
const TRANSIENT = new Set(["REQUEST_LIMIT_EXCEEDED", "SERVER_UNAVAILABLE", "UNABLE_TO_LOCK_ROW"]);
const errorsOf = (body: unknown): SfError[] => (Array.isArray(body) ? (body as SfError[]) : []);
const subResults = (body: unknown): SubResult[] => (body as { compositeResponse?: SubResult[] } | null)?.compositeResponse ?? [];

export function isTransient(r: Reply): boolean {
  if (r.status === 429 || r.status >= 500) return true;
  const codes = [...errorsOf(r.body), ...subResults(r.body).flatMap((s) => errorsOf(s.body))];
  return codes.some((e) => TRANSIENT.has(e.errorCode ?? ""));
}

export const soql = (value: string) => `'${value.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;
const get = (row: Row, path: string): unknown => path.split(".").reduce<unknown>((o, k) => (o as Record<string, unknown> | null)?.[k], row);
const str = (row: Row, path: string) => { const v = get(row, path); return v === null || v === undefined ? null : String(v); };

/**
 * Salesforce test org. Each write inserts a record whose Idempotency_Key__c is unique, so Salesforce itself
 * refuses a second copy. A document and its file go in one all-or-none request, so a refused record also
 * rolls back the file: there is never a second file, or a record without one.
 */
export class SalesforceCaseSystem implements CaseSystem, CaseSystemAdmin {
  readonly label: string;
  constructor(private readonly o: SalesforceOptions) { this.label = o.label ?? "Salesforce test org"; }

  async call(method: string, path: string, body?: unknown): Promise<Reply> {
    const once = (token: string) => send(`${this.o.baseUrl}${path}`, {
      method,
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }, this.o.retry ?? DEFAULT_RETRY, isTransient);
    const r = await once(await this.o.tokens.current());
    return r.status === 401 ? once(await this.o.tokens.renew()) : r;
  }
  private fail(errors: SfError[], status: number): never {
    const e = errors.find((x) => x.errorCode && x.errorCode !== "PROCESSING_HALTED") ?? errors[0];
    throw new CaseSystemError(`${this.label}: ${e?.errorCode ?? "ERROR"}${e?.message ? ` (${e.message.slice(0, 200)})` : ""}`, e?.errorCode ?? "ERROR", status);
  }
  private async ok(method: string, path: string, body?: unknown): Promise<unknown> {
    const r = await this.call(method, path, body);
    if (r.status >= 400) this.fail(errorsOf(r.body), r.status);
    return r.body;
  }
  async query(q: string): Promise<Row[]> {
    const rows: Row[] = [];
    let path: string | undefined = `${DATA}/query?q=${encodeURIComponent(q)}`;
    while (path) {
      const page = (await this.ok("GET", path)) as { records: Row[]; nextRecordsUrl?: string };
      rows.push(...page.records);
      path = page.nextRecordsUrl;
    }
    return rows;
  }

  private async write(object: string, fields: Record<string, unknown>, key: string, hash: string, file?: Record<string, unknown>): Promise<WriteResult> {
    const blind = this.o.mode === "blind";
    const compositeRequest = [
      { method: "POST", url: `${DATA}/sobjects/${object}`, referenceId: "record",
        body: { ...fields, Payload_Hash__c: hash, ...(blind ? {} : { Idempotency_Key__c: key }) } },
      ...(file ? [{ method: "POST", url: `${DATA}/sobjects/ContentVersion`, referenceId: "file", body: { ...file, FirstPublishLocationId: "@{record.id}" } }] : []),
    ];
    const reply = await this.call("POST", `${DATA}/composite`, { allOrNone: true, compositeRequest });
    if (reply.status >= 400) this.fail(errorsOf(reply.body), reply.status);
    const results = subResults(reply.body);
    if (results.length === compositeRequest.length && results.every((r) => r.httpStatusCode < 300))
      return { id: (results[0]!.body as { id: string }).id, replayed: false };
    const errors = results.flatMap((r) => errorsOf(r.body));
    if (blind || !errors.some((e) => e.errorCode === "DUPLICATE_VALUE")) this.fail(errors, results.find((r) => r.httpStatusCode >= 400)?.httpStatusCode ?? reply.status);
    const [held] = await this.query(`SELECT Id, Payload_Hash__c FROM ${object} WHERE Idempotency_Key__c = ${soql(key)}`);
    if (!held) this.fail(errors, 409);
    if (held.Payload_Hash__c !== hash) throw new CaseSystemError(`${this.label}: key already used for different content`, "KEY_REUSED", 422);
    return { id: held.Id, replayed: true };
  }

  attachDocument(caseRef: string, d: DocumentInput, key: string) {
    return this.write("Case_Document__c",
      { Matter__r: { Matter_Number__c: caseRef }, Source_Ref__c: d.sourceRef, Title__c: d.title.slice(0, 255) }, key, documentHash(d),
      { Title: d.title.slice(0, 255), PathOnClient: d.fileName, VersionData: d.content.toString("base64") });
  }
  addNote(caseRef: string, n: NoteInput, key: string) {
    if (n.body.length > 32_768) throw new CaseSystemError("note is longer than 32,768 characters", "TOO_LONG");
    return this.write("Case_Note__c", { Matter__r: { Matter_Number__c: caseRef }, Source_Ref__c: n.sourceRef, Body__c: n.body }, key, noteHash(n));
  }

  private children = (object: string, fields: string, caseRef: string) =>
    this.query(`SELECT Id, Source_Ref__c${fields} FROM ${object} WHERE Matter__r.Matter_Number__c = ${soql(caseRef)}`);

  async fetchCase(caseRef: string): Promise<CaseRecord> {
    const [m] = await this.query(`SELECT Id, Status__c, Incident_Date__c, Client__r.Name, Client__r.Date_of_Birth__c FROM Matter__c WHERE Matter_Number__c = ${soql(caseRef)}`);
    if (!m) throw new CaseSystemError(`${this.label}: NOT_FOUND`, "NOT_FOUND", 404);
    const [docs, notes] = await Promise.all([this.children("Case_Document__c", ", Title__c", caseRef), this.children("Case_Note__c", ", Body__c", caseRef)]);
    return {
      caseRef, status: str(m, "Status__c") ?? "", incidentDate: str(m, "Incident_Date__c"),
      client: { name: str(m, "Client__r.Name") ?? "", dob: str(m, "Client__r.Date_of_Birth__c") },
      documents: docs.map((d) => ({ id: d.Id, sourceRef: str(d, "Source_Ref__c") ?? "", title: str(d, "Title__c") ?? "" })),
      notes: notes.map((n) => ({ id: n.Id, sourceRef: str(n, "Source_Ref__c") ?? "", body: str(n, "Body__c") ?? "" })),
    };
  }

  async seedCase(c: Parameters<CaseSystemAdmin["seedCase"]>[0]) {
    const upsert = (object: string, field: string, body: unknown) => this.ok("PATCH", `${DATA}/sobjects/${object}/${field}/${encodeURIComponent(c.caseRef)}`, body);
    await upsert("Case_Contact__c", "Contact_Ref__c", { Name: c.clientName, Date_of_Birth__c: c.clientDob });
    await upsert("Matter__c", "Matter_Number__c", { Status__c: c.status, Incident_Date__c: c.incidentDate, Client__r: { Contact_Ref__c: c.caseRef } });
  }

  /** Files linked to these documents: one row per file. */
  private async files(docIds: string[]): Promise<Row[]> {
    const rows: Row[] = [];
    for (let i = 0; i < docIds.length; i += 200)
      rows.push(...await this.query(`SELECT Id, ContentDocumentId, LinkedEntityId FROM ContentDocumentLink WHERE LinkedEntityId IN (${docIds.slice(i, i + 200).map(soql).join(",")})`));
    return rows;
  }
  async tally(caseRef: string): Promise<Tally> {
    const [docs, notes] = await Promise.all([this.children("Case_Document__c", "", caseRef), this.children("Case_Note__c", "", caseRef)]);
    const t: Tally = { records: {}, files: {} };
    for (const r of [...docs, ...notes]) { const s = str(r, "Source_Ref__c") ?? ""; t.records[s] = (t.records[s] ?? 0) + 1; }
    const bySf = new Map(docs.map((d) => [d.Id, str(d, "Source_Ref__c") ?? ""]));
    for (const f of await this.files([...bySf.keys()])) { const s = bySf.get(String(f.LinkedEntityId)) ?? ""; t.files[s] = (t.files[s] ?? 0) + 1; }
    return t;
  }
  async removeCase(caseRef: string) {
    const [docs, notes] = await Promise.all([this.children("Case_Document__c", "", caseRef), this.children("Case_Note__c", "", caseRef)]);
    const files = [...new Set((await this.files(docs.map((d) => d.Id))).map((f) => String(f.ContentDocumentId)))];
    const matters = await this.query(`SELECT Id FROM Matter__c WHERE Matter_Number__c = ${soql(caseRef)}`);
    const contacts = await this.query(`SELECT Id FROM Case_Contact__c WHERE Contact_Ref__c = ${soql(caseRef)}`);
    for (const ids of [files, docs.map((d) => d.Id), notes.map((n) => n.Id), matters.map((m) => m.Id), contacts.map((m) => m.Id)])
      for (let i = 0; i < ids.length; i += 100) {
        const out = (await this.ok("DELETE", `${DATA}/composite/sobjects?ids=${ids.slice(i, i + 100).join(",")}&allOrNone=false`)) as { success: boolean; errors: { statusCode?: string }[] }[];
        const bad = out.find((x) => !x.success);
        if (bad) throw new CaseSystemError(`${this.label}: could not delete test records (${bad.errors[0]?.statusCode ?? "ERROR"})`, "CLEANUP_FAILED");
      }
  }
}
