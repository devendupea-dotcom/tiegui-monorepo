export const healthAreas = ["messaging", "notifications", "payments", "intake", "calendar", "automations"] as const;
export type HealthArea = typeof healthAreas[number];
export type HealthStatus = "healthy" | "warning" | "critical" | "unknown";

export type HealthMonitor = {
  area: HealthArea;
  status: HealthStatus;
  count: number;
  detail: string;
  href: string | null;
  lastRunAt: string | null;
};

export type HealthIssue = {
  id: string;
  area: HealthArea;
  status: HealthStatus;
  title: string;
  detail: string;
  occurredAt: string;
  retryable: boolean;
  href: string | null;
};

export type HealthReport = {
  checkedAt: string;
  monitors: HealthMonitor[];
  issues: HealthIssue[];
  history: HealthIssue[];
};
