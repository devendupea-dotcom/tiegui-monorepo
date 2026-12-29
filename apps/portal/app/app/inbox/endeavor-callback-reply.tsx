"use client";

import { useState, type FormEvent } from "react";
import { fromZonedTime } from "date-fns-tz";

export default function EndeavorCallbackReply({ leadId }: { leadId: string }) {
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const localTime = form.get("callbackTime");
    if (typeof localTime !== "string" || !localTime) return;
    const time = fromZonedTime(localTime, "America/Los_Angeles");
    if (!Number.isFinite(time.getTime())) return;
    setPending(true);
    setNotice("");
    try {
      const response = await fetch("/api/inbox/endeavor-callback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ leadId, staff: form.get("staff"), scheduledAt: time.toISOString() }),
      });
      const result = await response.json();
      setNotice(response.ok ? "Callback confirmation submitted." : result.error);
    } catch {
      setNotice("The text could not be confirmed. Check the thread.");
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={submit}>
      <p>Confirm a time the customer sent after requesting a callback.</p>
      <label>Caller <select name="staff"><option>Bruce</option><option>Geoff</option></select></label>
      <label>Callback time (Pacific) <input name="callbackTime" type="datetime-local" required /></label>
      <button type="submit" disabled={pending}>Text callback confirmation</button>
      {notice && <p role="status">{notice}</p>}
    </form>
  );
}
