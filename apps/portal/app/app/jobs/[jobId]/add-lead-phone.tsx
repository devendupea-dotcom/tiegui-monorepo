"use client";

import { useLocale } from "next-intl";
import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";
import { normalizeManualLeadPhone } from "@/lib/phone";

export default function AddLeadPhone({ leadId }: { leadId: string }) {
  const es = useLocale().startsWith("es");
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const title = es ? "Agregar teléfono" : "Add phone";

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const phone = normalizeManualLeadPhone(String(new FormData(event.currentTarget).get("phone") || ""));
    if (!phone) {
      setError(es ? "Ingresa un número de teléfono válido." : "Enter a valid phone number.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/leads/${encodeURIComponent(leadId)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", "X-TieGui-Add-Phone": "1" },
        body: JSON.stringify({ phone }),
      });
      if (response.status === 409) {
        setError(es ? "Este contacto cambió. Actualiza la página." : "This contact changed. Refresh the page to review it.");
        return;
      }
      if (!response.ok || !(await response.json()).ok) throw new Error();
      dialog.current?.close();
      router.refresh();
    } catch {
      setError(es ? "No se pudo guardar el teléfono. Vuelve a intentarlo." : "Couldn’t save the number. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button className="btn secondary" type="button" aria-haspopup="dialog"
        onClick={() => { setError(""); dialog.current?.showModal(); }}>{title}</button>
      <dialog ref={dialog} className="lead-phone-dialog" aria-labelledby="lead-phone-title">
        <form onSubmit={save} className="stack-cell">
          <h2 id="lead-phone-title">{title}</h2>
          <label>
            {es ? "Número de teléfono" : "Phone number"}
            <input type="tel" name="phone" autoComplete="off" required maxLength={40}
              onChange={() => { if (error) setError(""); }} />
          </label>
          <p className="muted">{es ? "Guardar el número no envía mensajes." : "Saving the number won’t send a text."}</p>
          {error && <p role="alert">{error}</p>}
          <div className="phone-actions">
            <button className="btn primary" type="submit" disabled={busy}>{es ? "Guardar teléfono" : "Save phone"}</button>
            <button className="btn secondary" type="button" disabled={busy} onClick={() => dialog.current?.close()}>
              {es ? "Cancelar" : "Cancel"}
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}
