"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { isPasswordWithinPolicy, MIN_PASSWORD_LENGTH, PASSWORD_POLICY_MESSAGE } from "@/lib/password-policy";

export default function ResetPasswordForm({ token }: { token: string }) {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [status, setStatus] = useState<string | null>(token ? null : "This reset link is missing a token. Request a new link below.");
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;

    if (!isPasswordWithinPolicy(password)) {
      setStatus(PASSWORD_POLICY_MESSAGE);
      return;
    }
    if (password !== confirm) {
      setStatus("Passwords do not match.");
      return;
    }

    setSubmitting(true);
    setStatus("Resetting password…");

    try {
      const response = await fetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token, password }),
      });
      const data = (await response.json()) as { ok?: boolean; error?: string };
      if (!response.ok || !data.ok) {
        setStatus(data.error || "This reset link is invalid or expired.");
        setSubmitting(false);
        return;
      }

      setStatus("Password reset. Redirecting to login…");
      setTimeout(() => router.push("/login"), 900);
    } catch {
      setStatus("Something went wrong. Please try again.");
      setSubmitting(false);
    }
  };

  return (
    <main className="page auth-surface">
      <section className="auth-card">
        <h1>Reset password</h1>
        <p className="muted">Choose a new password, then sign in for a quick tour of the app.</p>

        <form onSubmit={handleSubmit} className="auth-form">
          <label>
            New password
            <input
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder={`${MIN_PASSWORD_LENGTH} characters minimum`}
              autoComplete="new-password"
              required
              disabled={!token || submitting}
            />
          </label>
          <label>
            Confirm password
            <input
              type="password"
              value={confirm}
              onChange={(event) => setConfirm(event.target.value)}
              placeholder="Repeat your password"
              autoComplete="new-password"
              required
              disabled={!token || submitting}
            />
          </label>

          <button className="btn primary" type="submit" disabled={!token || submitting}>
            Reset password
          </button>

          {status && <p className="form-status" role="status">{status}</p>}
        </form>

        <div className="auth-divider" />
        <p className="muted">Link expired or already used? <Link href="/forgot-password">Request a new reset link</Link>.</p>
        <Link className="btn secondary" href="/login">
          Back to login
        </Link>
      </section>
    </main>
  );
}
