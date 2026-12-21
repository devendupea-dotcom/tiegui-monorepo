"use client";

import DailyCreateButton from "./daily-create-button";
import { QUICK_ADD_LEAD_EVENT } from "@/lib/workspace-quick-add";
import { buildWorkspaceHref } from "@/lib/workspace-tools";

import Link from "next/link";
import { useLocale } from "next-intl";
import { useEffect, useId, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import type { CalendarAccessRole } from "@prisma/client";
import {
  DEFAULT_CALENDAR_TIMEZONE,
  formatDateTimeForDisplay,
  toUtcFromLocalDateTime,
} from "@/lib/calendar/dates";
import { normalizeManualLeadPhone } from "@/lib/phone";
import { trapDialogFocus } from "@/lib/dialog-focus";
import { validateImageUpload } from "@/lib/image-upload-validation";
import { fitPhotoForDirectUpload } from "@/lib/direct-photo-upload";

type SaveAttempt = { key: string; body?: string; scheduledStartAt?: string | null };

// Keep personal details and files in memory. A tab reload only needs an opaque token
// to ask whether the original request committed.
function readPendingKey(slot: string) {
  try {
    const key = sessionStorage.getItem(slot);
    return key && /^[a-f0-9-]{32,36}$/.test(key) ? key : null;
  } catch { return null; }
}

function rememberPendingKey(slot: string, key: string) {
  try { sessionStorage.setItem(slot, key); } catch { /* Private storage may be unavailable. */ }
}

function forgetPendingKey(slot: string, key: string) {
  try {
    if (sessionStorage.getItem(slot) === key) sessionStorage.removeItem(slot);
  } catch { /* In-memory retry still works. */ }
}

type QuickPhoto = { key: string; file: File };
type SavedQuickLead = { id: string; key: string; href: string; bookedLabel: string | null };
const MAX_QUICK_PHOTOS = 5;

type QuickAddLeadButtonProps = {
  accountId: string;
  defaultOrgId: string | null;
  internalUser: boolean;
  calendarAccessRole: CalendarAccessRole;
  label?: string;
  compactLabel?: string;
  dailyMenu?: boolean;
  workspaceRoles?: { orgId: string; role: CalendarAccessRole; allowWorkerLeadCreate: boolean }[];
  className?: string;
};

type PossibleCustomerMatch = {
  id: string;
  name: string;
  phoneE164: string | null;
  email: string | null;
  addressLine: string | null;
};

type LeadCreateResult = {
  ok?: boolean;
  error?: string;
  lead?: { id: string };
  possibleMatches?: PossibleCustomerMatch[];
};

function toPacificIsoString(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }

  const [date, timeWithMaybeSeconds] = trimmed.split("T");
  const time = (timeWithMaybeSeconds || "").slice(0, 5);
  if (
    !date ||
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    !/^\d{2}:\d{2}$/.test(time)
  ) {
    return null;
  }

  try {
    return toUtcFromLocalDateTime({
      date,
      time,
      timeZone: DEFAULT_CALENDAR_TIMEZONE,
    }).toISOString();
  } catch {
    return null;
  }
}

type LeadMatchLookupResult = {
  ok?: boolean;
  error?: string;
  matches?: PossibleCustomerMatch[];
};

const SOURCE_OPTIONS = [
  { value: "ORGANIC", label: "Organic" },
  { value: "REFERRAL", label: "Referral" },
  { value: "WALKIN", label: "Walk-in" },
  { value: "REPEAT", label: "Repeat" },
  { value: "UNKNOWN", label: "Unknown" },
] as const;

function toLocalInputValue(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  const hours = String(date.getHours()).padStart(2, "0");
  const minutes = String(date.getMinutes()).padStart(2, "0");
  return `${year}-${month}-${day}T${hours}:${minutes}`;
}

function fromIsoToLocalInput(value: string | null): string {
  if (!value) return "";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return "";
  }
  return toLocalInputValue(parsed);
}

export default function QuickAddLeadButton({
  defaultOrgId,
  internalUser,
  calendarAccessRole,
  workspaceRoles,
  ...button
}: QuickAddLeadButtonProps) {
  // The layout persists across workspace switches. Only mount the form and its
  // event/query listeners for the currently selected, permitted workspace.
  const resolvedOrgId = useSearchParams().get("orgId")?.trim() || defaultOrgId || "";
  const selected = workspaceRoles?.find(({ orgId }) => orgId === resolvedOrgId);
  const selectedRole = workspaceRoles ? selected?.role : calendarAccessRole;
  const canInvoice = internalUser || selectedRole === "OWNER" || selectedRole === "ADMIN";
  const canOpen = Boolean(resolvedOrgId) && (canInvoice || selectedRole === "WORKER");
  if (!canOpen) {
    return null;
  }
  if (!canInvoice && selected?.allowWorkerLeadCreate === false) {
    return button.dailyMenu
      ? <DailyCreateButton key={resolvedOrgId} orgId={resolvedOrgId} canAddLead={false} />
      : null;
  }
  return <QuickAddLeadForm key={JSON.stringify([button.accountId, resolvedOrgId])} {...button} resolvedOrgId={resolvedOrgId} canInvoice={canInvoice} />;
}

function QuickAddLeadForm({
  accountId,
  resolvedOrgId,
  canInvoice,
  label = "Add Lead",
  compactLabel,
  dailyMenu = false,
  className,
}: Pick<QuickAddLeadButtonProps, "accountId" | "label" | "compactLabel" | "dailyMenu" | "className"> & {
  resolvedOrgId: string;
  canInvoice: boolean;
}) {
  const es = useLocale().startsWith("es");
  const router = useRouter();
  const searchParams = useSearchParams();

  const [open, setOpen] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const submitLock = useRef(false);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const saveSlot = "tiegui:pending-lead:" + JSON.stringify([accountId, resolvedOrgId]);
  const [unconfirmed, setUnconfirmed] = useState<SaveAttempt | null>(null);
  const [discardPrompt, setDiscardPrompt] = useState(false);
  const recoveryRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (open && unconfirmed) recoveryRef.current?.focus();
  }, [open, unconfirmed, discardPrompt]);
  const dialogTitle = useId();
  const formId = useId();
  const phoneHintId = useId();
  const advancedOptionsId = useId();
  const advancedButtonRef = useRef<HTMLButtonElement>(null);
  const duplicateChoiceRef = useRef<HTMLInputElement>(null);
  const nextAdvancedFocusRef = useRef<"choice" | "toggle" | null>(null);
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!open || !dialog) return;
    const explicitTrigger = returnFocusRef.current;
    const fallbackTrigger = triggerRef.current;
    const previous = document.activeElement;
    const returnFocus = explicitTrigger || (previous instanceof HTMLElement && previous !== document.body
      ? previous : null);
    dialog.showModal();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
      if (dialog.open) dialog.close();
      const candidate = [returnFocus, fallbackTrigger, document.querySelector<HTMLElement>("[data-mobile-quick-add]"), document.getElementById("workspace-content")]
        .find((element) => element?.isConnected && element.getClientRects().length);
      candidate?.focus({ preventScroll: true });
      returnFocusRef.current = null;
    };
  }, [open]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const emailInput = useRef<HTMLInputElement>(null);
  const [address, setAddress] = useState("");
  const [note, setNote] = useState("");
  const [pendingPhotos, setPendingPhotos] = useState<QuickPhoto[]>([]);
  const [photoMessage, setPhotoMessage] = useState<string | null>(null);
  const [photoProgress, setPhotoProgress] = useState<string | null>(null);
  const [savedLead, setSavedLead] = useState<SavedQuickLead | null>(null);
  const savedLeadRef = useRef<SavedQuickLead | null>(null);
  const photoStatusRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    if (savedLead) photoStatusRef.current?.focus();
  }, [savedLead]);
  const [sourceType, setSourceType] =
    useState<(typeof SOURCE_OPTIONS)[number]["value"]>("ORGANIC");
  const [sourceDetail, setSourceDetail] = useState("");
  const [showMoreFields, setShowMoreFields] = useState(false);
  const [scheduleNow, setScheduleNow] = useState(false);
  const [startLocal, setStartLocal] = useState("");
  const [durationMinutes, setDurationMinutes] = useState<30 | 60 | 90>(30);
  const [quickWorkerId, setQuickWorkerId] = useState("");
  const [lookupMatches, setPossibleMatches] = useState<
    PossibleCustomerMatch[]
  >([]);
  const [selectedMatchId, setSelectedMatchId] = useState<string>("");
  const [lookingUpMatches, setLookingUpMatches] = useState(false);
  const [advancedForceCreateOpen, setAdvancedForceCreateOpen] = useState(false);
  useEffect(() => {
    const target = nextAdvancedFocusRef.current;
    if (!open || !target) return;
    nextAdvancedFocusRef.current = null;
    const element =
      advancedForceCreateOpen && target === "choice"
        ? duplicateChoiceRef.current
        : advancedButtonRef.current;
    element?.focus({ preventScroll: true });
    element?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [open, advancedForceCreateOpen]);
  const [forceCreateDuplicate, setForceCreateDuplicate] = useState(false);
  const [confirmDuplicateCreate, setConfirmDuplicateCreate] = useState(false);
  const [suppressQuickAddAutoOpen, setSuppressQuickAddAutoOpen] =
    useState(false);
  const [toast, setToast] = useState<{ message: string; href: string } | null>(
    null,
  );

  const quickAddRequested = searchParams.get("quickAdd") === "1";

  function clearQuickAddParams() {
    // These parameters only seed the dialog. A route fetch on close can race the next tap.
    const url = new URL(window.location.href);
    for (const key of ["quickAdd", "quickStart", "quickDuration", "quickWorkerId"]) {
      url.searchParams.delete(key);
    }
    window.history.replaceState(null, "", url);
  }

  function primeFromQuery() {
    const quickStart = searchParams.get("quickStart")?.trim() || null;
    const quickDuration = Number.parseInt(
      searchParams.get("quickDuration") || "",
      10,
    );
    const queryWorkerId = searchParams.get("quickWorkerId")?.trim() || "";

    if (quickStart) {
      setScheduleNow(true);
      setStartLocal(fromIsoToLocalInput(quickStart));
    }

    if (quickDuration === 60 || quickDuration === 90) {
      setDurationMinutes(quickDuration);
    } else {
      setDurationMinutes(30);
    }

    setQuickWorkerId(queryWorkerId);
  }

  function resetDraft() {
    setSubmitting(false);
    setError(null);
    setName("");
    setPhone("");
    setEmail("");
    setAddress("");
    setNote("");
    setPendingPhotos([]);
    setPhotoMessage(null);
    setPhotoProgress(null);
    setSavedLead(null);
    savedLeadRef.current = null;
    setSourceType("ORGANIC");
    setSourceDetail("");
    setShowMoreFields(false);
    setScheduleNow(false);
    setStartLocal("");
    setDurationMinutes(30);
    setQuickWorkerId("");
    setPossibleMatches([]);
    setSelectedMatchId("");
    setLookingUpMatches(false);
    setAdvancedForceCreateOpen(false);
    setForceCreateDuplicate(false);
    setConfirmDuplicateCreate(false);
  }

  function openModal(trigger?: HTMLElement) {
    returnFocusRef.current = trigger ?? null;
    setSuppressQuickAddAutoOpen(false);
    setDiscardPrompt(false);
    setOpen(true);
    if (unconfirmed) return;
    resetDraft();
    const key = readPendingKey(saveSlot);
    if (key) {
      setUnconfirmed({ key });
      return;
    }
    if (quickAddRequested) {
      primeFromQuery();
    }
  }

  function closeModal() {
    setOpen(false);
    if (!unconfirmed || savedLeadRef.current) resetDraft();
    if (quickAddRequested) {
      setSuppressQuickAddAutoOpen(true);
      clearQuickAddParams();
    }
  }

  useEffect(() => {
    if (open) return;
    function openFromDock(event: Event) {
      const trigger = (event as CustomEvent<{trigger?: HTMLElement}>).detail?.trigger;
      openModal(trigger instanceof HTMLElement ? trigger : undefined);
    }
    window.addEventListener(QUICK_ADD_LEAD_EVENT, openFromDock);
    return () => window.removeEventListener(QUICK_ADD_LEAD_EVENT, openFromDock);
    // The modal already resets and reads current scheduling parameters when opened.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, quickAddRequested, searchParams, unconfirmed]);

  useEffect(() => {
    if (!quickAddRequested) {
      setSuppressQuickAddAutoOpen(false);
    }
  }, [quickAddRequested]);

  useEffect(() => {
    if (!quickAddRequested || open || suppressQuickAddAutoOpen) return;
    openModal();
    // We intentionally react only to query transitions.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quickAddRequested, open, suppressQuickAddAutoOpen]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 7000);
    return () => clearTimeout(timer);
  }, [toast]);

  const normalizedPhone = normalizeManualLeadPhone(phone);
  const invalidPhone = !!phone.trim() && !normalizedPhone;
  const phoneHint = es ? "Ingresa un teléfono válido o deja el campo vacío." : "Enter a valid phone number or leave it blank.";
  // A result for the previous number can outlive a keystroke or a slow lookup.
  const possibleMatches = normalizedPhone
    ? lookupMatches.filter(match => match.phoneE164 === normalizedPhone)
    : [];
  const duplicateConfirmationRequired =
    possibleMatches.length > 0 &&
    forceCreateDuplicate &&
    !confirmDuplicateCreate;
  const canSaveLead =
    Boolean(name.trim()) && !invalidPhone && !duplicateConfirmationRequired;
  const canSaveAndScheduleLead =
    canSaveLead && scheduleNow && Boolean(startLocal);

  useEffect(() => {
    if (!open || savedLead || unconfirmed) {
      return;
    }

    if (!normalizedPhone) {
      setLookingUpMatches(false);
      setPossibleMatches([]);
      setSelectedMatchId("");
      setAdvancedForceCreateOpen(false);
      setForceCreateDuplicate(false);
      setConfirmDuplicateCreate(false);
      return;
    }

    let cancelled = false;
    const controller = new AbortController();
    const timeoutId = setTimeout(async () => {
      const params = new URLSearchParams();
      params.set("phone", normalizedPhone);
      if (resolvedOrgId) {
        params.set("orgId", resolvedOrgId);
      }

      setLookingUpMatches(true);
      try {
        const response = await fetch(
          `/api/leads/matches?${params.toString()}`,
          {
            method: "GET",
            cache: "no-store",
            signal: controller.signal,
          },
        );
        const result = (await response
          .json()
          .catch(() => null)) as LeadMatchLookupResult | null;
        if (cancelled) {
          return;
        }
        if (!response.ok || !result?.ok) {
          setPossibleMatches([]);
          setSelectedMatchId("");
          setAdvancedForceCreateOpen(false);
          setForceCreateDuplicate(false);
          setConfirmDuplicateCreate(false);
          return;
        }

        const matches = result.matches || [];
        setPossibleMatches(matches);
        setSelectedMatchId((current) => {
          if (current && matches.some((match) => match.id === current)) {
            return current;
          }
          return matches[0]?.id || "";
        });
        if (matches.length === 0) {
          setAdvancedForceCreateOpen(false);
          setForceCreateDuplicate(false);
          setConfirmDuplicateCreate(false);
        }
      } catch {
        if (cancelled) {
          return;
        }
        setPossibleMatches([]);
        setSelectedMatchId("");
        setAdvancedForceCreateOpen(false);
        setForceCreateDuplicate(false);
        setConfirmDuplicateCreate(false);
      } finally {
        if (!cancelled) {
          setLookingUpMatches(false);
        }
      }
    }, 350);

    return () => {
      cancelled = true;
      controller.abort();
      clearTimeout(timeoutId);
    };
  }, [open, normalizedPhone, resolvedOrgId, savedLead, unconfirmed]);

  function pickPhotos(files: File[]) {
    if (submitLock.current || savedLeadRef.current) return;
    const invalid = files.some((file) =>
      validateImageUpload(file, "job-photo"),
    );
    const available = MAX_QUICK_PHOTOS - pendingPhotos.length;
    const valid = files.filter(
      (file) => !validateImageUpload(file, "job-photo"),
    );
    const additions = valid
      .slice(0, available)
      .map((file) => ({ key: crypto.randomUUID(), file }));
    setPendingPhotos((current) =>
      [...current, ...additions].slice(0, MAX_QUICK_PHOTOS),
    );
    setPhotoMessage(
      invalid
        ? "Choose non-empty JPG, PNG, WebP, HEIC or HEIF photos up to 12 MB each."
        : valid.length > available
          ? "You can add up to 5 photos here."
          : null,
    );
  }

  function finishSavedLead(lead: SavedQuickLead, openNow = false) {
    if (!mounted.current) return;
    forgetPendingKey(saveSlot, lead.key);
    closeModal();
    router.refresh();
    if (!openNow && lead.bookedLabel) {
      setToast({ message: es ? `Agendado para ${lead.bookedLabel}` : `Booked for ${lead.bookedLabel}`, href: lead.href });
    } else {
      router.push(lead.href);
    }
  }

  async function uploadQuickPhotos(lead: SavedQuickLead, photos: QuickPhoto[]) {
    let failure: unknown;
    for (const [index, photo] of photos.entries()) {
      if (!mounted.current) return;
      setPhotoProgress(es ? `Subiendo fotos… ${index + 1} de ${photos.length}` : `Adding photos… ${index + 1} of ${photos.length}`);
      try {
        const file = await fitPhotoForDirectUpload(photo.file);
        const body = new FormData();
        body.set("photoFile", file);
        const response = await fetch(
          `/api/jobs/${encodeURIComponent(lead.id)}/photos`,
          {
            method: "POST",
            headers: { "Idempotency-Key": photo.key, "X-TieGui-Actor": accountId },
            body,
            signal: AbortSignal.timeout(30_000),
          },
        );
        const result = await response.json().catch(() => null);
        if (!response.ok || result?.ok !== true)
          throw new Error("Photo not confirmed.");
        setPendingPhotos((current) =>
          current.filter((item) => item.key !== photo.key),
        );
      } catch (error) {
        failure ??= error;
      }
    }
    if (failure) throw failure;
    finishSavedLead(lead);
  }

  const photoRetryMessage = es
    ? "No se confirmaron todas las fotos. Vuelve a intentarlo o abre el lead guardado."
    : "Some photos weren’t confirmed. Retry or open the saved lead.";

  async function retryQuickPhotos() {
    const lead = savedLeadRef.current;
    if (!lead || submitLock.current || !pendingPhotos.length) return;
    submitLock.current = true;
    setSubmitting(true);
    setError(null);
    try {
      await uploadQuickPhotos(lead, pendingPhotos);
    } catch (uploadError) {
      setError(
        uploadError instanceof Error &&
          uploadError.message.includes("too large")
          ? uploadError.message
          : photoRetryMessage,
      );
    } finally {
      setPhotoProgress(null);
      submitLock.current = false;
      setSubmitting(false);
    }
  }

  async function submitLead() {
    if (submitLock.current || savedLeadRef.current || unconfirmed) return;

    if (!name.trim()) {
      setError(es ? "Se requiere un nombre." : "Name is required.");
      return;
    }

    if (invalidPhone) {
      setError(phoneHint);
      return;
    }

    if (emailInput.current && !emailInput.current.reportValidity()) return;

    if (scheduleNow && !startLocal) {
      setError("Choose a schedule date/time.");
      return;
    }

    const hasPossibleMatch = possibleMatches.length > 0;
    if (hasPossibleMatch && forceCreateDuplicate && !confirmDuplicateCreate) {
      setAdvancedForceCreateOpen(true);
      setError("Confirm duplicate creation before saving.");
      return;
    }

    const selectedLinkCustomerId = possibleMatches.find(match => match.id === selectedMatchId)?.id;

    const scheduledStartAt = scheduleNow
      ? toPacificIsoString(startLocal)
      : null;
    if (scheduleNow && !scheduledStartAt) {
      setError("Pick a valid Pacific Time start.");
      return;
    }

    const payload: Record<string, unknown> = {
      orgId: resolvedOrgId || undefined,
      name: name.trim(),
      phone: normalizedPhone,
      email: email.trim() || undefined,
      address: address.trim() || undefined,
      note: note.trim() || undefined,
      sourceType,
      sourceDetail: sourceDetail.trim() || undefined,
      scheduleNow,
      ignorePossibleMatch: hasPossibleMatch && forceCreateDuplicate,
    };

    if (hasPossibleMatch && !forceCreateDuplicate && selectedLinkCustomerId) {
      payload.linkCustomerId = selectedLinkCustomerId;
    }

    if (scheduleNow) {
      payload.schedule = {
        startAt: scheduledStartAt,
        durationMinutes,
        type: "JOB",
        status: "SCHEDULED",
        workerIds: quickWorkerId ? [quickWorkerId] : undefined,
      };
    }

    const key = crypto.randomUUID?.() ??
      Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, "0")).join("");
    await sendLead({ key, body: JSON.stringify(payload), scheduledStartAt });
  }

  async function sendLead(attempt: SaveAttempt) {
    if (submitLock.current || savedLeadRef.current) return;
    submitLock.current = true;
    setSubmitting(true);
    setError(null);
    rememberPendingKey(saveSlot, attempt.key);
    try {
      const headers = { "Idempotency-Key": attempt.key, "X-TieGui-Actor": accountId };
      const response = attempt.body
        ? await fetch("/api/leads", {
            method: "POST",
            headers: { ...headers, "content-type": "application/json", "X-TieGui-Review-Matches": "1" },
            body: attempt.body,
            signal: AbortSignal.timeout(20_000),
          })
        : await fetch(`/api/leads?orgId=${encodeURIComponent(resolvedOrgId)}`, {
            headers, cache: "no-store", signal: AbortSignal.timeout(15_000),
          });
      const result = (await response.json().catch(() => null)) as LeadCreateResult | null;
      if (!mounted.current) return;

      if (response.status === 409 && result?.possibleMatches?.length) {
        forgetPendingKey(saveSlot, attempt.key);
        setUnconfirmed(null);
        setPossibleMatches(result.possibleMatches);
        setSelectedMatchId(result.possibleMatches[0]?.id || "");
        setError(es ? "Revisa el cliente encontrado antes de guardar." : "Review the customer match before saving.");
        return;
      }

      if (!response.ok || !result?.ok || !result.lead?.id) {
        if (!unconfirmed && result?.ok === false && [400, 401, 403, 404, 422].includes(response.status)) {
          forgetPendingKey(saveSlot, attempt.key);
          setError(result.error || (es ? "No se pudo guardar el lead." : "Couldn’t save the lead."));
          return;
        }
        setUnconfirmed(attempt);
        if (!attempt.body && response.ok && result?.ok) {
          setError(es ? "Aún no hay confirmación. Vuelve a comprobarlo en unos segundos."
            : "No confirmation yet. Check again in a few seconds.");
        } else if (unconfirmed) {
          setError(es ? "No se pudo confirmar. Comprueba tu conexión y vuelve a intentarlo."
            : "Still unconfirmed. Check your connection and try again.");
        }
        return;
      }

      setUnconfirmed(null);
      const scheduledStartAt = attempt.scheduledStartAt;
      const route = `/app/jobs/${encodeURIComponent(result.lead.id)}`;
      const nextPath = pendingPhotos.length ? `${route}?tab=photos` : route;
      const bookedAt =
        scheduledStartAt ? new Date(scheduledStartAt) : null;
      const lead: SavedQuickLead = {
        id: result.lead.id,
        key: attempt.key,
        href: buildWorkspaceHref(nextPath, {
          orgId: resolvedOrgId,
          mobile: searchParams.get("mobile") === "1",
        }),
        bookedLabel: !scheduledStartAt
          ? null
          : bookedAt && !Number.isNaN(bookedAt.getTime())
            ? formatDateTimeForDisplay(bookedAt, {
                weekday: "short",
                hour: "numeric",
                minute: "2-digit",
              })
            : "scheduled time",
      };
      savedLeadRef.current = lead;
      if (pendingPhotos.length) {
        setSavedLead(lead);
        await uploadQuickPhotos(lead, pendingPhotos);
      } else {
        finishSavedLead(lead);
      }
    } catch (submitError) {
      if (!mounted.current) return;
      if (!savedLeadRef.current) {
        setUnconfirmed(attempt);
        if (unconfirmed) setError(es ? "Comprueba tu conexión y vuelve a intentarlo." : "Check your connection and try again.");
        return;
      }
      setError(
        submitError instanceof Error && submitError.message.includes("too large")
          ? submitError.message
          : photoRetryMessage,
      );
    } finally {
      setPhotoProgress(null);
      submitLock.current = false;
      setSubmitting(false);
    }
  }

  return (
    <>
      {dailyMenu ? (
        <DailyCreateButton orgId={resolvedOrgId} canInvoice={canInvoice} />
      ) : <button
        ref={triggerRef}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={compactLabel ? label : undefined}
        className={className || "btn primary portal-quick-add-btn"}
        onClick={(event) => openModal(event.currentTarget)}
      >
        {compactLabel ? (
          <>
            <span className="workspace-toolbar-label-full">{label}</span>
            <span className="workspace-toolbar-label-short">{compactLabel}</span>
          </>
        ) : label}
      </button>}

      {open ? (
        <dialog
          ref={dialogRef}
          className="quicklead-backdrop"
          aria-labelledby={dialogTitle}
          onKeyDown={(event) => {
            trapDialogFocus(event);
            if (event.key === "Escape") {
              event.preventDefault();
              event.stopPropagation();
              if (!submitting && !savedLeadRef.current) closeModal();
            }
          }}
          onCancel={(event) => {
            event.preventDefault();
            if (!submitting && !savedLeadRef.current) closeModal();
          }}
          onClick={(event) => {
            if (
              event.target === event.currentTarget &&
              !submitting &&
              !savedLeadRef.current
            )
              closeModal();
          }}
        >
          <div className="quicklead-modal">
            <form
              id={formId}
              className="auth-form quicklead-scroll"
              inert={submitting && !savedLead && !unconfirmed}
              onSubmit={(event) => {
                event.preventDefault();
                void submitLead();
              }}
            >
              <header>
                <h3 id={dialogTitle}>{unconfirmed
                  ? (es ? "Guardado sin confirmar" : "Save not confirmed")
                  : (es ? "Nuevo lead" : "New lead")}</h3>
                {!unconfirmed && !savedLead && <p className="muted">
                  {es ? "Solo necesitas un nombre. El teléfono y el correo son opcionales."
                    : "Only a name is required. Phone and email are optional."}
                </p>}
              </header>

              {unconfirmed ? (
                <p role="status" tabIndex={-1} ref={recoveryRef}>
                  {discardPrompt
                    ? (es ? "El lead anterior podría haberse guardado. Revisa tus leads antes de volver a ingresarlo."
                      : "Your last lead may already be saved. Check your leads before entering it again.")
                    : unconfirmed.body
                      ? (es ? "Puedes reintentar sin crear otro lead ni duplicar la cita. Mantén esta pestaña abierta para conservar los datos."
                        : "Retry safely without duplicating the lead or booking. Keep this tab open to retain your entries.")
                      : (es ? "Comprueba si se guardó el último lead. Tras recargar, los datos sin guardar y las fotos no se conservan."
                        : "Check whether your last lead was saved. Unsaved entries and photos aren’t kept after a reload.")}
                </p>
              ) : savedLead ? (
                <>
                  <p ref={photoStatusRef} tabIndex={-1} role="status">
                    {es ? "Lead guardado" : "Lead saved"}
                    {savedLead.bookedLabel
                      ? (es ? ` y agendado para ${savedLead.bookedLabel}` : ` and booked for ${savedLead.bookedLabel}`)
                      : ""}
                    .
                  </p>
                  {photoProgress ? <p role="status">{photoProgress}</p> : null}
                  {pendingPhotos.length ? (
                    <ul aria-label="Unconfirmed photos">
                      {pendingPhotos.map((photo) => (
                        <li key={photo.key}>{photo.file.name}</li>
                      ))}
                    </ul>
                  ) : null}
                </>
              ) : (
                <>
                  <label>
                    {es ? "Nombre" : "Name"}
                    <input
                      required
                      autoComplete="name"
                      value={name}
                      onChange={(event) => setName(event.target.value)}
                      placeholder="Jordan Lee"
                    />
                  </label>

                  <label>
                    {es ? "Teléfono (opcional)" : "Phone (optional)"}
                    <input
                      value={phone}
                      type="tel"
                      inputMode="tel"
                      autoComplete="tel"
                      aria-invalid={invalidPhone}
                      aria-describedby={invalidPhone ? phoneHintId : undefined}
                      onChange={(event) => {
                        const next = event.target.value;
                        if (normalizeManualLeadPhone(next) !== normalizedPhone) {
                          setPossibleMatches([]);
                          setSelectedMatchId("");
                          setAdvancedForceCreateOpen(false);
                          setForceCreateDuplicate(false);
                          setConfirmDuplicateCreate(false);
                          setError(null);
                        }
                        setPhone(next);
                      }}
                      placeholder="+12065550100"
                    />
                  </label>
                  {invalidPhone && <p id={phoneHintId} className="form-status">{phoneHint}</p>}

                  <label>
                    {es ? "Correo electrónico (opcional)" : "Email (optional)"}
                    <input
                      ref={emailInput}
                      type="email"
                      inputMode="email"
                      autoComplete="email"
                      maxLength={320}
                      value={email}
                      onChange={(event) => setEmail(event.target.value)}
                      placeholder="customer@email.com"
                    />
                  </label>

                  <details
                    className="quicklead-more"
                    open={showMoreFields}
                    onToggle={(event) =>
                      setShowMoreFields(
                        (event.currentTarget as HTMLDetailsElement).open,
                      )
                    }
                  >
                    <summary>{es ? "Más campos" : "More fields"}</summary>
                    <div className="quicklead-more-grid">
                      <label>
                        Note (optional)
                        <textarea
                          rows={3}
                          maxLength={4000}
                          value={note}
                          onChange={(event) => setNote(event.target.value)}
                          placeholder="Quick context for the crew"
                        />
                      </label>

                      <div className="quicklead-photo-picker">
                        <label>
                          Photos (optional)
                          <input
                            type="file"
                            accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif"
                            multiple
                            disabled={
                              submitting ||
                              pendingPhotos.length >= MAX_QUICK_PHOTOS
                            }
                            onChange={(event) => {
                              pickPhotos(
                                Array.from(event.currentTarget.files ?? []),
                              );
                              event.currentTarget.value = "";
                            }}
                          />
                        </label>
                        <p className="muted">
                          Take or choose up to 5 photos. They stay on this lead.
                        </p>
                        {pendingPhotos.length ? (
                          <ul aria-label="Selected photos">
                            {pendingPhotos.map((photo) => (
                              <li key={photo.key}>
                                <span>{photo.file.name}</span>
                                <button
                                  type="button"
                                  className="btn secondary"
                                  aria-label={`Remove ${photo.file.name}`}
                                  disabled={submitting}
                                  onClick={() => {
                                    setPendingPhotos((items) =>
                                      items.filter(
                                        (item) => item.key !== photo.key,
                                      ),
                                    );
                                    setPhotoMessage(null);
                                  }}
                                >
                                  Remove
                                </button>
                              </li>
                            ))}
                          </ul>
                        ) : null}
                        {photoMessage ? (
                          <p role="status">{photoMessage}</p>
                        ) : null}
                      </div>
                      <label>
                        Address (optional)
                        <input
                          value={address}
                          onChange={(event) => setAddress(event.target.value)}
                          placeholder="123 Main St"
                        />
                      </label>

                      <label>
                        Source
                        <select
                          value={sourceType}
                          onChange={(event) =>
                            setSourceType(
                              event.target
                                .value as (typeof SOURCE_OPTIONS)[number]["value"],
                            )
                          }
                        >
                          {SOURCE_OPTIONS.map((option) => (
                            <option key={option.value} value={option.value}>
                              {option.label}
                            </option>
                          ))}
                        </select>
                      </label>

                      <label>
                        Source detail (optional)
                        <input
                          value={sourceDetail}
                          onChange={(event) =>
                            setSourceDetail(event.target.value)
                          }
                          placeholder="Walked in after seeing truck wrap"
                        />
                      </label>
                    </div>
                  </details>

                  <label className="inline-toggle">
                    <input
                      type="checkbox"
                      checked={scheduleNow}
                      onChange={(event) => setScheduleNow(event.target.checked)}
                    />
                    {es ? "Agendar ahora" : "Schedule now"}
                  </label>

                  {scheduleNow ? (
                    <div className="quicklead-schedule-grid">
                      <label>
                        Start
                        <input
                          type="datetime-local"
                          value={startLocal}
                          onChange={(event) =>
                            setStartLocal(event.target.value)
                          }
                          step={1800}
                        />
                      </label>

                      <label>
                        Duration
                        <select
                          value={durationMinutes}
                          onChange={(event) => {
                            const value = Number.parseInt(
                              event.target.value,
                              10,
                            );
                            setDurationMinutes(
                              value === 60 || value === 90 ? value : 30,
                            );
                          }}
                        >
                          <option value={30}>30 min</option>
                          <option value={60}>60 min</option>
                          <option value={90}>90 min</option>
                        </select>
                      </label>
                    </div>
                  ) : null}

                  {lookingUpMatches && phone.trim() ? (
                    <p className="muted">
                      Checking for possible customer matches...
                    </p>
                  ) : null}

                  {possibleMatches.length > 0 ? (
                    <section className="quicklead-matches">
                      <p className="quicklead-matches-title">
                        Possible customer match
                      </p>
                      <p className="muted">
                        {forceCreateDuplicate
                          ? "This lead will use a new customer record."
                          : "Saving links this lead to the selected customer."}
                      </p>
                      <div className="quicklead-matches-list" role="radiogroup" aria-label="Customer to link">
                        {possibleMatches.map((match) => (
                          <label
                            key={match.id}
                            className="quicklead-match-item"
                          >
                            <input
                              type="radio"
                              name="selectedMatch"
                              checked={!forceCreateDuplicate && selectedMatchId === match.id}
                              disabled={forceCreateDuplicate || submitting}
                              onChange={() => setSelectedMatchId(match.id)}
                            />
                            <span>
                              <strong>{match.name}</strong>
                              <span>{match.phoneE164}</span>
                              <span>{match.email || "No email"}</span>
                            </span>
                          </label>
                        ))}
                      </div>
                      <button
                        type="button"
                        className="btn secondary"
                        ref={advancedButtonRef}
                        aria-expanded={advancedForceCreateOpen}
                        aria-controls={advancedOptionsId}
                        onClick={() => {
                          nextAdvancedFocusRef.current = advancedForceCreateOpen
                            ? "toggle"
                            : "choice";
                          if (advancedForceCreateOpen) {
                            setForceCreateDuplicate(false);
                            setConfirmDuplicateCreate(false);
                          }
                          setAdvancedForceCreateOpen(!advancedForceCreateOpen);
                        }}
                        disabled={submitting}
                      >
                        {advancedForceCreateOpen
                          ? "Hide separate customer options"
                          : "Not the same customer?"}
                      </button>
                      <div
                        id={advancedOptionsId}
                        hidden={!advancedForceCreateOpen}
                      >
                        {advancedForceCreateOpen ? (
                          <div className="quicklead-advanced-create">
                            <label className="inline-toggle">
                              <input
                                ref={duplicateChoiceRef}
                                type="checkbox"
                                checked={forceCreateDuplicate}
                                onChange={(event) => {
                                  const next = event.target.checked;
                                  setForceCreateDuplicate(next);
                                  if (!next) {
                                    setConfirmDuplicateCreate(false);
                                  }
                                }}
                              />
                              Create new customer instead of linking
                            </label>
                            {forceCreateDuplicate ? (
                              <>
                                <label className="inline-toggle">
                                  <input
                                    type="checkbox"
                                    checked={confirmDuplicateCreate}
                                    onChange={(event) =>
                                      setConfirmDuplicateCreate(
                                        event.target.checked,
                                      )
                                    }
                                  />
                                  I understand this may create duplicates.
                                </label>
                                {!confirmDuplicateCreate ? (
                                  <p className="muted">
                                    Confirm this is a separate customer before saving.
                                  </p>
                                ) : null}
                              </>
                            ) : null}
                          </div>
                        ) : null}
                      </div>
                    </section>
                  ) : null}
                </>
              )}
              {error ? (
                <p className="form-status" role="alert">
                  {error}
                </p>
              ) : null}
            </form>

            <div className="quicklead-footer">
              <div className="quicklead-actions">
                {unconfirmed ? (
                  <>
                    <button type="button" className="btn secondary" disabled={submitting}
                      onClick={() => discardPrompt ? setDiscardPrompt(false) : closeModal()}>
                      {discardPrompt ? (es ? "Volver" : "Back") : (es ? "Cerrar" : "Close")}
                    </button>
                    <button type="button" className="btn secondary" disabled={submitting} onClick={() => {
                      if (!discardPrompt) {
                        setDiscardPrompt(true);
                        setError(null);
                        return;
                      }
                      forgetPendingKey(saveSlot, unconfirmed.key);
                      setUnconfirmed(null);
                      setDiscardPrompt(false);
                      resetDraft();
                      if (quickAddRequested) primeFromQuery();
                    }}>
                      {discardPrompt ? (es ? "Descartar y continuar" : "Discard and continue") : (es ? "Otro lead" : "Start another lead")}
                    </button>
                    {!discardPrompt && (
                      <button type="button" className="btn primary" disabled={submitting} onClick={() => void sendLead(unconfirmed)}>
                        {submitting ? (es ? "Comprobando…" : "Checking…")
                          : unconfirmed.body ? (es ? "Reintentar" : "Retry save") : (es ? "Comprobar" : "Check save")}
                      </button>
                    )}
                  </>
                ) : savedLead ? (
                  <>
                    <button
                      type="button"
                      className="btn secondary"
                      disabled={submitting}
                      onClick={() => finishSavedLead(savedLead, true)}
                    >
                      {es ? "Abrir lead sin las fotos restantes" : "Open lead without remaining photos"}
                    </button>
                    <button
                      type="button"
                      className="btn primary"
                      disabled={submitting || !pendingPhotos.length}
                      onClick={() => void retryQuickPhotos()}
                    >
                      {submitting ? (es ? "Subiendo fotos…" : "Adding photos…") : (es ? "Reintentar fotos" : "Retry photos")}
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      className="btn secondary"
                      onClick={closeModal}
                      disabled={submitting}
                    >
                      {es ? "Cancelar" : "Cancel"}
                    </button>
                    <button
                      type="submit"
                      form={formId}
                      className={`btn ${canSaveAndScheduleLead ? "secondary" : "primary"}`}
                      disabled={submitting || !canSaveLead}
                    >
                      {submitting ? (es ? "Guardando…" : "Saving…") : possibleMatches.length > 0 && !forceCreateDuplicate
                        ? (es ? "Guardar y vincular" : "Save and link") : (es ? "Guardar lead" : "Save Lead")}
                    </button>
                    <button
                      type="button"
                      className={`btn ${canSaveAndScheduleLead ? "primary" : "secondary"}`}
                      disabled={submitting || !canSaveAndScheduleLead}
                      onClick={() => void submitLead()}
                    >
                      {submitting ? (es ? "Guardando…" : "Saving...") : (es ? "Guardar y agendar" : "Save + Schedule")}
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        </dialog>
      ) : null}

      {toast ? (
        <aside className="quicklead-toast" role="status" aria-live="polite">
          <p>{toast.message}</p>
          <div className="quicklead-toast-actions">
            <button
              type="button"
              className="btn secondary"
              onClick={() => setToast(null)}
            >
              {es ? "Cerrar" : "Dismiss"}
            </button>
            <Link className="btn primary" href={toast.href}>
              {es ? "Abrir trabajo" : "Open job"}
            </Link>
          </div>
        </aside>
      ) : null}
    </>
  );
}
