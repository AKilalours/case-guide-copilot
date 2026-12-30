import { API_VERSION, metadataFiles, PERMISSION_SET, zip } from "./salesforce-objects.js";
import { soql, type SalesforceCaseSystem, type TokenSource } from "./salesforce.js";
import { CaseSystemError } from "./types.js";

/** Refuses to touch anything but a free Developer Edition org. */
export async function assertTestOrg(sf: SalesforceCaseSystem): Promise<void> {
  const [org] = await sf.query("SELECT Id, OrganizationType FROM Organization");
  if (org?.OrganizationType !== "Developer Edition")
    throw new CaseSystemError(`this org is "${String(org?.OrganizationType)}", not a Developer Edition test org, so nothing was changed`, "NOT_A_TEST_ORG");
}

type Deploy = { id: string; deployResult: { done: boolean; status: string; details?: { componentFailures?: { fullName: string; problem: string }[] } } };

/** Creates the four custom objects and a permission set, then gives the signed-in user access. Safe to repeat. */
export async function setUpOrg(sf: SalesforceCaseSystem, baseUrl: string, tokens: TokenSource, userId: string): Promise<void> {
  await assertTestOrg(sf);
  const form = new FormData();
  form.append("json", new Blob([JSON.stringify({ deployOptions: { singlePackage: true, rollbackOnError: true, checkOnly: false } })], { type: "application/json" }));
  form.append("file", new Blob([new Uint8Array(zip(metadataFiles()))], { type: "application/zip" }), "deploy.zip");
  const url = `${baseUrl}/services/data/v${API_VERSION}/metadata/deployRequest`;
  const res = await fetch(url, { method: "POST", body: form, headers: { authorization: `Bearer ${await tokens.current()}` }, redirect: "error" });
  if (!res.ok) throw new CaseSystemError(`Salesforce refused the setup: ${(await res.text()).slice(0, 300)}`, "SETUP_FAILED", res.status);
  const { id } = (await res.json()) as Deploy;
  for (let i = 0; i < 100; i++) {
    await new Promise((r) => setTimeout(r, 3000));
    const { deployResult: d } = (await sf.call("GET", `/services/data/v${API_VERSION}/metadata/deployRequest/${id}?includeDetails=true`)).body as Deploy;
    if (!d.done) continue;
    if (d.status !== "Succeeded")
      throw new CaseSystemError(`setup ${d.status}: ${(d.details?.componentFailures ?? []).slice(0, 5).map((f) => `${f.fullName}: ${f.problem}`).join("; ")}`, "SETUP_FAILED");
    const [set] = await sf.query(`SELECT Id FROM PermissionSet WHERE Name = ${soql(PERMISSION_SET)}`);
    if (!set) throw new CaseSystemError("permission set not found after setup", "SETUP_FAILED");
    const held = await sf.query(`SELECT Id FROM PermissionSetAssignment WHERE PermissionSetId = ${soql(set.Id)} AND AssigneeId = ${soql(userId)}`);
    if (!held.length) {
      const r = await sf.call("POST", `/services/data/v${API_VERSION}/sobjects/PermissionSetAssignment`, { PermissionSetId: set.Id, AssigneeId: userId });
      if (r.status >= 400) throw new CaseSystemError(`could not grant access: ${JSON.stringify(r.body).slice(0, 300)}`, "SETUP_FAILED", r.status);
    }
    return;
  }
  throw new CaseSystemError("setup did not finish within 5 minutes", "SETUP_FAILED");
}
