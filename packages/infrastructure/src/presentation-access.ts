import type pg from "pg";
import type { Principal } from "@tuyile/contracts";
import { AppError } from "@tuyile/core";

// Bind this request only. Never serialize the credential fingerprint into a job or session.
const grants = new WeakMap<Principal, string>();
export function presentationMcpPrincipal(
  principal: Principal,
  tokenHash: string,
) {
  const scoped = { ...principal };
  grants.set(scoped, tokenHash);
  return scoped;
}

export async function checkPresentationGrant(
  client: pg.PoolClient,
  principal: Principal,
) {
  const hash = grants.get(principal);
  if (!hash) return;
  const result = await client.query(
    `SELECT 1 FROM external_agent_tokens WHERE user_id=$1 AND workspace_id=$2
       AND token_hash=$3 AND project_id IS NULL AND execution_version=$4
       AND 'presentations:manage'=ANY(scopes) AND expires_at>clock_timestamp()`,
    [principal.id, principal.workspaceId, hash, principal.executionVersion],
  );
  if (!result.rowCount)
    throw new AppError("EXTERNAL_AGENT_PERMISSION_REQUIRED", 403);
}
