export type WebPushPayload = {
  kind: "lead" | "message" | "booking" | "test";
  locale: "en" | "es";
  orgId: string;
  tag: string;
  notificationId?: string;
};

type PushTarget = Pick<WebPushPayload, "kind" | "orgId" | "notificationId">;

const copy = {
  en: {
    lead: "You have a new lead.",
    message: "You have a new message.",
    booking: "Your schedule has changed.",
    test: "Notifications are on.",
    update: "Open TieGui to see an update.",
  },
  es: {
    lead: "Tienes un nuevo cliente potencial.",
    message: "Tienes un mensaje nuevo.",
    booking: "Tu calendario ha cambiado.",
    test: "Las notificaciones están activadas.",
    update: "Abre TieGui para ver una actualización.",
  },
};

function pushTarget(value: unknown): PushTarget | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const { kind, orgId, notificationId } = value as Record<string, unknown>;
  if (kind !== "lead" && kind !== "message" && kind !== "booking" && kind !== "test") return null;
  if (typeof orgId !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(orgId)) return null;
  if (kind !== "test" && typeof notificationId === "string" && /^[a-f0-9]{64}$/.test(notificationId)) {
    return { kind, orgId, notificationId };
  }
  return { kind, orgId };
}

function readPayload(data: Pick<PushMessageData, "json"> | null): Partial<Record<keyof WebPushPayload, unknown>> {
  try {
    const value: unknown = data?.json();
    return value && typeof value === "object" && !Array.isArray(value) ? value : {};
  } catch {
    return {};
  }
}

export async function showWebPush(
  registration: Pick<ServiceWorkerRegistration, "showNotification">,
  data: Pick<PushMessageData, "json"> | null,
): Promise<void> {
  const payload = readPayload(data);
  const lang = payload.locale === "es" ? "es" : "en";
  const target = pushTarget(payload);
  const valid = target && payload.locale === lang &&
    typeof payload.tag === "string" && /^[a-zA-Z0-9_.:-]{1,160}$/.test(payload.tag);

  // Even an empty or malformed push must result in a user-visible notification.
  // Never forward arbitrary text, personal details, links or icons to the lock screen.
  const options: NotificationOptions = { lang, body: copy[lang].update };
  if (valid) {
    options.body = copy[lang][target.kind];
    options.data = target;
    options.tag = payload.tag as string;
    options.icon = "/app-icons/192.png";
  }
  await registration.showNotification("TieGui", options);
}

export async function openWebPush(
  clients: Pick<Clients, "matchAll" | "openWindow">,
  origin: string,
  data: unknown,
): Promise<void> {
  // Notifications can outlive a worker version. Revalidate at click time.
  const target = pushTarget(data);
  const destination = new URL("/app", origin);
  if (target?.notificationId) {
    destination.pathname = "/app/notifications/open/" + target.notificationId;
  } else if (target) {
    if (target.kind === "booking") destination.pathname = "/app/calendar";
    if (target.kind === "lead" || target.kind === "message") destination.pathname = "/app/inbox";
    destination.searchParams.set("orgId", target.orgId);
  }

  // Do not navigate another open tab: it may contain an unsaved draft.
  try {
    const windows = await clients.matchAll({ type: "window", includeUncontrolled: true });
    const matching = windows.find((client) => client.url === destination.href);
    if (matching) {
      await matching.focus();
      return;
    }
  } catch {
    // A matching tab may have closed between enumeration and focus.
  }
  await clients.openWindow(destination.href);
}

/** Read sync is optional and runs independently of notification navigation. */
export async function markWebPushRead(data: unknown, send: typeof fetch): Promise<void> {
  const notificationId = pushTarget(data)?.notificationId;
  if (!notificationId) return;
  try {
    await send("/api/notifications", {
      method: "POST",
      credentials: "same-origin",
      mode: "same-origin",
      redirect: "error",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: notificationId }),
      signal: AbortSignal.timeout(8000),
    });
  } catch {
    // Offline or signed-out sessions can still open the authenticated destination.
  }
}
