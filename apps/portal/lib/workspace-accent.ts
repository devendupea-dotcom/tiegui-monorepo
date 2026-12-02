export const workspaceAccents = ["orange", "red", "gold", "ocean", "forest", "iris"] as const;
export type WorkspaceAccent = (typeof workspaceAccents)[number];

export const defaultWorkspaceAccent: WorkspaceAccent = "orange";

export function parseWorkspaceAccent(value: unknown): WorkspaceAccent {
  return workspaceAccents.find((accent) => accent === value) ?? defaultWorkspaceAccent;
}

export function workspaceAccentStorageKey(accountId: string) {
  return `tiegui-workspace-accent:${encodeURIComponent(accountId)}`;
}
