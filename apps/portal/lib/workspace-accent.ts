export const workspaceAccents = ["gold", "ocean", "forest", "iris"] as const;
export type WorkspaceAccent = (typeof workspaceAccents)[number];

export function parseWorkspaceAccent(value: unknown): WorkspaceAccent {
  return workspaceAccents.find((accent) => accent === value) ?? "gold";
}

export function workspaceAccentStorageKey(accountId: string) {
  return `tiegui-workspace-accent:${encodeURIComponent(accountId)}`;
}
