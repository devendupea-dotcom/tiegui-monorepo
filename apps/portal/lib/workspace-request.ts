// A member can select a workspace other than their default organization.
export function workspaceQuery(orgId: string, params: Record<string, string> = {}) {
  return new URLSearchParams({ ...params, orgId }).toString();
}

export function workspaceBody(orgId: string, fields: Record<string, unknown>) {
  return JSON.stringify({ ...fields, orgId });
}
