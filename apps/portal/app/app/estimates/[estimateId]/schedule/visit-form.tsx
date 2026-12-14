"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { buildWorkspaceHref } from "@/lib/workspace-tools";

export default function EstimateVisitForm({
  estimateId,
  visitJobId,
  orgId,
  mobile,
  timeZone,
  firstDate,
  defaultTime,
  defaultDuration,
  defaultWorkerId,
  workers,
}: {
  estimateId: string;
  visitJobId?: string;
  orgId: string;
  mobile: boolean;
  timeZone: string;
  firstDate: string;
  defaultTime: string;
  defaultDuration: number;
  defaultWorkerId: string;
  workers: { id: string; name: string }[];
}) {
  const router = useRouter();
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function schedule(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current) return;
    const form = new FormData(event.currentTarget);
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(
        `/api/estimates/${encodeURIComponent(estimateId)}/convert`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            visitJobId,
            visit: {
              date: form.get("date"),
              time: form.get("time"),
              durationMinutes: Number(form.get("durationMinutes")),
              workerId: form.get("workerId"),
            },
          }),
        },
      );
      const data = await response.json().catch(() => null);
      if (!response.ok || !data?.ok || !data.jobId) {
        throw new Error(
          data?.error || "Could not schedule the visit. Try again.",
        );
      }
      router.push(
        buildWorkspaceHref(`/app/jobs/records/${encodeURIComponent(data.jobId)}?scheduled=1`, { orgId, mobile }),
      );
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not schedule the visit.",
      );
      pending.current = false;
      setBusy(false);
    }
  }

  return (
    <form
      className="auth-form job-visit-form"
      onSubmit={schedule}
      aria-busy={busy}
    >
      <div className="job-visit-fields">
        <label>
          Visit date
          <input
            type="date"
            name="date"
            min={firstDate}
            required
            disabled={busy}
          />
        </label>
        <label>
          Start time
          <input
            type="time"
            name="time"
            defaultValue={defaultTime}
            required
            disabled={busy}
          />
        </label>
        <label>
          Duration
          <select
            name="durationMinutes"
            defaultValue={defaultDuration}
            disabled={busy}
          >
            {[15, 30, 60, 90, 120, 180, 240, 360, 480].map((minutes) => (
              <option key={minutes} value={minutes}>
                {minutes % 60 === 0 ? `${minutes / 60} hr` : `${minutes} min`}
              </option>
            ))}
          </select>
        </label>
        <label>
          Assigned to
          <select
            name="workerId"
            defaultValue={defaultWorkerId}
            required
            disabled={busy}
          >
            {workers.map((worker) => (
              <option key={worker.id} value={worker.id}>
                {worker.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      <p className="muted">
        Calendar time zone · {timeZone.replaceAll("_", " ")}
      </p>
      {error ? (
        <p className="form-status" role="alert">
          {error}
        </p>
      ) : null}
      <button
        type="submit"
        className="btn primary"
        disabled={busy || workers.length === 0}
      >
        {busy ? "Scheduling…" : "Schedule first visit"}
      </button>
    </form>
  );
}
