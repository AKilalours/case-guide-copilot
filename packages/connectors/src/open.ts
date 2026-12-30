import type { RetryPolicy } from "./http.js";
import { MockCaseSystem } from "./mock-adapter.js";
import { loadSession, refresh, type Session } from "./salesforce-auth.js";
import { SalesforceCaseSystem, type TokenSource } from "./salesforce.js";
import type { CaseSystem, CaseSystemAdmin, WriteMode } from "./types.js";

/** Plain data, so it can be handed to the sender process. It never holds a real token. */
export interface AdapterSpec {
  adapter: "mock" | "salesforce";
  baseUrl: string;
  mode?: WriteMode;
  retry?: RetryPolicy;
  label?: string;
  /** Only for the local stand-in used in tests. The real org reads the saved sign-in instead. */
  standInToken?: string;
}

export function storedTokens(): TokenSource {
  let s: Session | undefined;
  const load = async () => (s ??= await loadSession());
  return { current: async () => (await load()).accessToken, renew: async () => (s = await refresh(await load())).accessToken };
}

export function openAdapter(spec: AdapterSpec): CaseSystem & CaseSystemAdmin {
  if (spec.adapter === "mock") return new MockCaseSystem(spec);
  const t = spec.standInToken;
  return new SalesforceCaseSystem({ ...spec, tokens: t ? { current: async () => t, renew: async () => t } : storedTokens() });
}
