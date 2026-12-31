import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, test, vi } from "vitest";
import { score } from "../src/fault-suite.js";
import { retryAfterMs, send } from "../src/http.js";
import { authorizeUrl, loadSession, pkce, refresh, salesforceOrigin } from "../src/salesforce-auth.js";
import { metadataFiles, OBJECTS, zip } from "../src/salesforce-objects.js";
import { assertTestOrg } from "../src/salesforce-setup.js";
import { isTransient, SalesforceCaseSystem, soql } from "../src/salesforce.js";
import { documentKey } from "../src/types.js";
import { startStandIn, TOKEN } from "./salesforce-stand-in.js";

afterEach(() => { vi.unstubAllGlobals(); });
const json = (status: number, body: unknown, headers = {}) => new Response(JSON.stringify(body), { status, headers });

describe("retries", () => {
  const policy = { attempts: 3, baseMs: 100, maxMs: 5000, timeoutMs: 1000 };
  test("waits as long as the server asks", async () => {
    const replies = [json(429, {}, { "retry-after": "2" }), json(200, { ok: true })];
    vi.stubGlobal("fetch", async () => replies.shift()!);
    const waits: number[] = [];
    const r = await send("http://x", { method: "POST" }, policy, undefined, async (ms) => { waits.push(ms); });
    expect([r.status, waits]).toEqual([200, [2000]]);
  });
  test("gives up after the last attempt", async () => {
    let calls = 0;
    vi.stubGlobal("fetch", async () => { calls++; throw new TypeError("lost"); });
    await expect(send("http://x", { method: "POST" }, policy, undefined, async () => {})).rejects.toMatchObject({ code: "UNAVAILABLE" });
    expect(calls).toBe(3);
  });
  test("reads both forms of Retry-After", () => {
    expect(retryAfterMs("3")).toBe(3000);
    expect(retryAfterMs("Thu, 01 Jan 1970 00:00:05 GMT", 1000)).toBe(4000);
    expect(retryAfterMs("soon")).toBeNull();
  });
});

describe("keys and counting", () => {
  const doc = { sourceRef: "a", title: "t", fileName: "f", content: Buffer.from("x") };
  test("the key is stable and changes with the content", () => {
    expect(documentKey("C", doc)).toBe(documentKey("C", { ...doc, content: Buffer.from("x") }));
    expect(documentKey("C", doc)).not.toBe(documentKey("C", { ...doc, content: Buffer.from("y") }));
    expect(documentKey("C", { ...doc, sourceRef: "ab", title: "c" })).not.toBe(documentKey("C", { ...doc, sourceRef: "a", title: "bc" }));
  });
  test("counts extra records, extra files and anything missing", () => {
    const d = (sourceRef: string) => ({ kind: "document" as const, caseRef: "C", sourceRef, title: "", fileName: "", contentBase64: "" });
    expect(score([d("a"), d("b"), d("c")], { records: { a: 3, b: 1 }, files: { a: 2 } })).toEqual({ duplicateRecords: 2, duplicateFiles: 1, missing: 2 });
  });
});

describe("Salesforce adapter", () => {
  test("a repeated document leaves one record and one file, and values are escaped", async () => {
    const s = await startStandIn();
    try {
      const sf = new SalesforceCaseSystem({ baseUrl: s.url, tokens: { current: async () => TOKEN, renew: async () => TOKEN } });
      const caseRef = "C-O'Hara\\1";
      await sf.seedCase({ caseRef, status: "Open", incidentDate: "2026-01-02", clientName: "Sample", clientDob: "1980-01-01" });
      const doc = { sourceRef: "a", title: "T", fileName: "a.txt", content: Buffer.from("x") };
      const first = await sf.attachDocument(caseRef, doc, "k");
      expect(await sf.attachDocument(caseRef, doc, "k")).toEqual({ id: first.id, replayed: true });
      expect(await sf.tally(caseRef)).toEqual({ records: { a: 1 }, files: { a: 1 } });
      expect(await sf.fetchCase(caseRef)).toMatchObject({ status: "Open", client: { name: "Sample", dob: "1980-01-01" }, documents: [{ title: "T" }], notes: [] });
    } finally { await s.close(); }
  });
  test("renews an expired token once", async () => {
    const s = await startStandIn();
    try {
      let renewed = 0;
      const sf = new SalesforceCaseSystem({ baseUrl: s.url, tokens: { current: async () => "old", renew: async () => { renewed++; return TOKEN; } } });
      expect(await sf.query("SELECT Id FROM Matter__c WHERE Matter_Number__c = 'none'")).toEqual([]);
      expect(renewed).toBe(1);
    } finally { await s.close(); }
  });
  test("refuses an org that is not Developer Edition", async () => {
    vi.stubGlobal("fetch", async () => json(200, { records: [{ Id: "1", OrganizationType: "Enterprise Edition" }] }));
    const sf = new SalesforceCaseSystem({ baseUrl: "http://x", tokens: { current: async () => "t", renew: async () => "t" } });
    await expect(assertTestOrg(sf)).rejects.toMatchObject({ code: "NOT_A_TEST_ORG" });
  });
  test("knows which refusals are temporary, also inside a composite reply", () => {
    const r = (status: number, body: unknown) => ({ status, body, headers: new Headers() });
    expect(isTransient(r(403, [{ errorCode: "REQUEST_LIMIT_EXCEEDED" }]))).toBe(true);
    expect(isTransient(r(403, [{ errorCode: "INSUFFICIENT_ACCESS" }]))).toBe(false);
    expect(isTransient(r(200, { compositeResponse: [{ body: [{ errorCode: "UNABLE_TO_LOCK_ROW" }] }] }))).toBe(true);
    expect(isTransient(r(200, { compositeResponse: [{ body: [{ errorCode: "DUPLICATE_VALUE" }] }] }))).toBe(false);
  });
  test("escapes quotes and backslashes in queries", () => expect(soql("a'b\\c")).toBe("'a\\'b\\\\c'"));
});

describe("Salesforce sign-in", () => {
  test("tokens only go to salesforce.com over https", () => {
    expect(salesforceOrigin("my-org.develop.my.salesforce.com/")).toBe("https://my-org.develop.my.salesforce.com");
    for (const bad of ["http://a.salesforce.com", "https://salesforce.com.evil.example", "https://evilsalesforce.com", "https://u:p@a.salesforce.com"])
      expect(() => salesforceOrigin(bad)).toThrow();
  });
  test("asks with PKCE S256 and no secret", () => {
    const { verifier, challenge } = pkce();
    expect(challenge).toBe(createHash("sha256").update(verifier).digest("base64url"));
    const u = authorizeUrl("https://a.salesforce.com", "id", challenge, "st");
    expect(u).toContain("code_challenge_method=S256");
    expect(u).not.toContain(verifier);
    expect(u).not.toContain("secret");
  });
  test("saves a rotated refresh token in a file only the owner can read", async () => {
    const dir = await mkdtemp(join(tmpdir(), "cgc-"));
    try {
      const file = join(dir, "s.json");
      const old = { clientId: "c", loginUrl: "https://a.salesforce.com", instanceUrl: "https://a.salesforce.com", userId: "u", accessToken: "1", refreshToken: "r1" };
      vi.stubGlobal("fetch", async () => json(200, { access_token: "2", instance_url: "https://a.salesforce.com", id: "https://login.salesforce.com/id/o/u", refresh_token: "r2" }));
      await refresh(old, file);
      expect(await loadSession(file)).toMatchObject({ accessToken: "2", refreshToken: "r2" });
      expect((await stat(file)).mode & 0o777).toBe(0o600);
    } finally { await rm(dir, { recursive: true }); }
  });
});

test("the setup package is a valid zip that covers every object and field", async () => {
  const dir = await mkdtemp(join(tmpdir(), "cgc-"));
  try {
    await writeFile(join(dir, "p.zip"), zip(metadataFiles()));
    execFileSync("unzip", ["-q", "p.zip", "-d", "out"], { cwd: dir });
    const pkg = await readFile(join(dir, "out", "package.xml"), "utf8");
    const access = await readFile(join(dir, "out", "permissionsets", "Case_Guide_Test.permissionset"), "utf8");
    for (const o of OBJECTS) {
      expect(pkg).toContain(`<members>${o.name}</members>`);
      expect(await readFile(join(dir, "out", "objects", `${o.name}.object`), "utf8")).toContain("<sharingModel>ReadWrite</sharingModel>");
      for (const f of o.fields) expect(access).toContain(`<field>${o.name}.${f.name}</field>`);
    }
  } finally { await rm(dir, { recursive: true }); }
});
