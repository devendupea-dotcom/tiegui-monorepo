import "server-only";
import { prisma } from "./prisma";
import { hashToken } from "./tokens";

type Incident = "STRIPE_EVENT" | "WEBSITE_INTAKE" | "CONSENT_DELAY" | "PUSH_SWEEP";
type Action = "PUSH_REQUEUED" | "CONSENT_RECOVERED";

// Monitoring must never change a successful webhook into a provider retry.
// Correlate redeliveries without retaining raw keys, addresses or event payloads.
export async function healthIncident(code: Incident, reference: string, failed: boolean) {
  try {
    const id = hashToken(JSON.stringify([code, reference]));
    const now = new Date();
    if (failed) {
      await prisma.systemHealthEvent.upsert({
        where: { id },
        create: { id, code },
        update: { lastSeenAt: now, resolvedAt: null },
      });
    } else {
      await prisma.systemHealthEvent.updateMany({
        where: { id, resolvedAt: null }, data: { resolvedAt: now, lastSeenAt: now },
      });
    }
  } catch {
    console.warn("Health event storage unavailable", code);
  }
}

export async function healthAction(code: Action, reference: string, operator: string) {
  try {
    await prisma.systemHealthEvent.create({
      data: { id: hashToken(JSON.stringify([code, reference, operator])), code, resolvedAt: new Date() },
    });
  } catch {
    console.warn("Health action log unavailable", code);
  }
}

export async function pruneHealthHistory() {
  const cutoff = new Date(Date.now() - 90 * 86_400_000);
  const old = await prisma.systemHealthEvent.findMany({
    where: { lastSeenAt: { lt: cutoff } }, orderBy: { lastSeenAt: "asc" }, take: 200, select: { id: true },
  });
  if (old.length) await prisma.systemHealthEvent.deleteMany({
    where: { id: { in: old.map(({ id }) => id) }, lastSeenAt: { lt: cutoff } },
  });
}

// For tasks without an existing InternalCronRunLog. Do not inspect or retain
// request/response bodies. A handler that never finishes is detected by age.
export async function trackMaintenance<T>(
  route: string, task: () => Promise<T>, succeeded: (result: T) => boolean = () => true,
) {
  const startedAt = new Date();
  let completed = false;
  try {
    const result = await task();
    completed = succeeded(result);
    return result;
  } finally {
    try {
      await prisma.internalCronRunLog.create({
        data: { route, startedAt, finishedAt: new Date(), status: completed ? "OK" : "ERROR" },
      });
    } catch {
      console.warn("Maintenance heartbeat unavailable", route);
    }
  }
}
