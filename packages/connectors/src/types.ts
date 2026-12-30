import { createHash } from "node:crypto";

export interface CaseDocument { id: string; sourceRef: string; title: string }
export interface CaseNote { id: string; sourceRef: string; body: string }
export interface CaseRecord {
  caseRef: string;
  status: string;
  incidentDate: string | null;
  client: { name: string; dob: string | null };
  documents: CaseDocument[];
  notes: CaseNote[];
}

/** sourceRef names the item in our own records, for example "PI-001/doc-03". */
export interface DocumentInput { sourceRef: string; title: string; fileName: string; content: Buffer }
export interface NoteInput { sourceRef: string; body: string }

/** replayed: the target already held this write, so nothing new was created. */
export interface WriteResult { id: string; replayed: boolean }

/** What the rest of the app uses. Every write needs an idempotency key that is the same on every retry. */
export interface CaseSystem {
  readonly label: string;
  fetchCase(caseRef: string): Promise<CaseRecord>;
  attachDocument(caseRef: string, doc: DocumentInput, idempotencyKey: string): Promise<WriteResult>;
  addNote(caseRef: string, note: NoteInput, idempotencyKey: string): Promise<WriteResult>;
}

export interface Tally { records: Record<string, number>; files: Record<string, number> }

/** Setup and counting for tests. Not part of the app's interface. */
export interface CaseSystemAdmin {
  seedCase(c: { caseRef: string; status: string; incidentDate: string | null; clientName: string; clientDob: string | null }): Promise<void>;
  /** Records per source reference, and files per document source reference, as the target holds them. */
  tally(caseRef: string): Promise<Tally>;
  /** Deletes one case and everything attached to it. */
  removeCase(caseRef: string): Promise<void>;
}

/** blind exists only so the fault suite can show what happens without keys. */
export type WriteMode = "idempotent" | "blind";

export class CaseSystemError extends Error {
  constructor(message: string, readonly code: string, readonly status?: number) {
    super(message);
    this.name = "CaseSystemError";
  }
}

export const sha256 = (...parts: (string | Buffer)[]): string => {
  const h = createHash("sha256");
  for (const p of parts) {
    const b = typeof p === "string" ? Buffer.from(p) : p;
    h.update(`${b.length}:`).update(b);
  }
  return h.digest("hex");
};

export const documentHash = (d: DocumentInput) => sha256(d.sourceRef, d.title, d.fileName, d.content);
export const noteHash = (n: NoteInput) => sha256(n.sourceRef, n.body);

/** Built from the content, so a restarted sender gets the same key and an edited document gets a new one. */
export const documentKey = (caseRef: string, d: DocumentInput) => sha256("document", caseRef, documentHash(d));
export const noteKey = (caseRef: string, n: NoteInput) => sha256("note", caseRef, noteHash(n));
