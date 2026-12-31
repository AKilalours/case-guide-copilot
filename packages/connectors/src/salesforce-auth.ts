import { execFile } from "node:child_process";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { chmod, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { z } from "zod";
import { CaseSystemError } from "./types.js";

export const CALLBACK = "http://localhost:1717/callback";
/** Outside the repo, readable only by the owner. Never printed. */
export const SESSION_FILE = join(homedir(), ".config", "case-guide-copilot", "salesforce.json");

const Session = z.object({
  clientId: z.string(), loginUrl: z.string(), instanceUrl: z.string(), userId: z.string(),
  accessToken: z.string(), refreshToken: z.string(),
});
export type Session = z.infer<typeof Session>;
const TokenReply = z.object({ access_token: z.string(), instance_url: z.string(), id: z.string(), refresh_token: z.string().optional() });

/** Tokens only ever go to Salesforce over HTTPS. */
export function salesforceOrigin(url: string): string {
  const u = new URL(url.includes("://") ? url : `https://${url}`);
  if (u.protocol !== "https:" || u.port || u.username || !/(^|\.)salesforce\.com$/.test(u.hostname))
    throw new CaseSystemError("expected an https address ending in salesforce.com", "BAD_HOST");
  return u.origin;
}

async function save(s: Session, file: string) {
  await mkdir(dirname(file), { recursive: true, mode: 0o700 });
  const tmp = `${file}.${process.pid}`;
  await writeFile(tmp, JSON.stringify(s), { mode: 0o600 });
  await chmod(tmp, 0o600);
  await rename(tmp, file);
}

export async function loadSession(file = SESSION_FILE): Promise<Session> {
  let raw: string;
  try { raw = await readFile(file, "utf8"); } catch {
    throw new CaseSystemError("not signed in to the Salesforce test org: run pnpm connect salesforce:login", "NOT_SIGNED_IN");
  }
  return Session.parse(JSON.parse(raw));
}
export const signOut = (file = SESSION_FILE) => rm(file, { force: true });

async function token(loginUrl: string, params: Record<string, string>) {
  const res = await fetch(`${loginUrl}/services/oauth2/token`, { method: "POST", body: new URLSearchParams(params), redirect: "error" });
  const body = (await res.json().catch(() => ({}))) as { error?: unknown };
  if (!res.ok) {
    const code = /^[a-z_]{1,60}$/.test(String(body.error)) ? String(body.error) : "unknown";
    throw new CaseSystemError(`Salesforce refused the sign-in (${code})`, "SIGN_IN_FAILED", res.status);
  }
  return TokenReply.parse(body);
}

/** Gets a new access token. Salesforce may rotate the refresh token, so the newest one is saved. */
export async function refresh(s: Session, file = SESSION_FILE): Promise<Session> {
  const t = await token(s.loginUrl, { grant_type: "refresh_token", client_id: s.clientId, refresh_token: s.refreshToken });
  const next = { ...s, accessToken: t.access_token, instanceUrl: salesforceOrigin(t.instance_url), refreshToken: t.refresh_token ?? s.refreshToken };
  await save(next, file);
  return next;
}

export function pkce() {
  const verifier = randomBytes(48).toString("base64url");
  return { verifier, challenge: createHash("sha256").update(verifier).digest("base64url") };
}

export function authorizeUrl(loginUrl: string, clientId: string, challenge: string, state: string): string {
  const q = new URLSearchParams({
    response_type: "code", client_id: clientId, redirect_uri: CALLBACK, scope: "api refresh_token",
    code_challenge: challenge, code_challenge_method: "S256", state,
  });
  return `${loginUrl}/services/oauth2/authorize?${q}`;
}

const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/** Opens the browser. The user signs in on Salesforce's own page, and only a one-time code comes back here. */
export async function signIn(login: string, clientId: string): Promise<Session> {
  const loginUrl = salesforceOrigin(login);
  const { verifier, challenge } = pkce();
  const state = randomBytes(24).toString("base64url");
  const code = await new Promise<string>((ok, fail) => {
    const server = createServer((req, res) => {
      const u = new URL(req.url ?? "/", CALLBACK);
      if (u.pathname !== "/callback" || !same(u.searchParams.get("state") ?? "", state)) { res.writeHead(404).end(); return; }
      const c = u.searchParams.get("code");
      res.writeHead(200, { "content-type": "text/plain; charset=utf-8", connection: "close" });
      res.end(c ? "Signed in. You can close this tab." : "Sign-in was not completed. You can close this tab.");
      done(() => (c ? ok(c) : fail(new CaseSystemError("sign-in was not completed", "SIGN_IN_FAILED"))));
    });
    const timer = setTimeout(() => done(() => fail(new CaseSystemError("no sign-in within 5 minutes", "SIGN_IN_FAILED"))), 300_000);
    const done = (then: () => void) => { clearTimeout(timer); server.close(); then(); };
    server.once("error", (e) => done(() => fail(e)));
    server.listen(1717, "localhost", () => {
      const url = authorizeUrl(loginUrl, clientId, challenge, state);
      console.log(`Sign in on the Salesforce page in your browser. If it did not open, use this address:\n${url}`);
      execFile(process.platform === "darwin" ? "open" : "xdg-open", [url], () => {});
    });
  });
  const t = await token(loginUrl, { grant_type: "authorization_code", client_id: clientId, code, code_verifier: verifier, redirect_uri: CALLBACK });
  if (!t.refresh_token) throw new CaseSystemError("no refresh token: add the refresh_token scope to the External Client App", "SIGN_IN_FAILED");
  const s: Session = {
    clientId, loginUrl, instanceUrl: salesforceOrigin(t.instance_url), userId: new URL(t.id).pathname.split("/").pop()!,
    accessToken: t.access_token, refreshToken: t.refresh_token,
  };
  await save(s, SESSION_FILE);
  return s;
}
