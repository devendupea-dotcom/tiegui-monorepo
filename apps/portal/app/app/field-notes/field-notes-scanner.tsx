"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { useLocale } from "next-intl";
import type {
  FieldNoteMaterial,
  FieldNoteMeasurement,
  ParsedFieldNotes,
} from "@/lib/field-notes";
import { createEmptyParsedFieldNotes, parseFieldNotesPhone } from "@/lib/field-notes";
import { buildWorkspaceHref } from "@/lib/workspace-tools";
import {
  isScanPhoto,
  prepareScanPhoto,
  readPrintedPhoto,
} from "@/lib/scan-photo";
import { parsePrintedNotes, lineTotalCents } from "@/lib/printed-field-notes";
import { sampleNote } from "./sample-note";
import { isDefinitiveFieldNoteSaveRejection } from "./save-recovery";
import styles from "./photo-notes.module.css";

type FieldNotesScannerProps = {
  orgId: string;
  orgName: string;
  internalUser: boolean;
  mobile: boolean;
  linked: {
    leadId: string;
    id: string;
    name: string;
    phoneE164: string | null;
    email: string | null;
    addressLine: string | null;
  } | null;
  practice: boolean;
  cloud: boolean;
};

type ParseResponse = {
  ok?: boolean;
  data?: ParsedFieldNotes;
  error?: string;
} | null;

type SaveResponse = {
  ok?: boolean;
  leadId?: string;
  estimateId?: string;
  redirectTo?: string;
  saveMode?: "lead" | "estimate";
  error?: string;
} | null;

function createEmptyMeasurement(): FieldNoteMeasurement {
  return {
    label: "",
    value: "",
    unit: "",
    notes: "",
  };
}

function createEmptyMaterial(): FieldNoteMaterial {
  return {
    name: "",
    quantity: "",
    unit: "",
    notes: "",
  };
}

function renderMeasurement(
  row: FieldNoteMeasurement,
  emptyLabel: string,
): string {
  const base = [
    row.label,
    row.value && `${row.value}${row.unit ? ` ${row.unit}` : ""}`.trim(),
  ]
    .filter(Boolean)
    .join(": ");
  return row.notes ? `${base} (${row.notes})` : base || emptyLabel;
}

function renderMaterial(row: FieldNoteMaterial, emptyLabel: string): string {
  const quantity = [row.quantity, row.unit].filter(Boolean).join(" ");
  const base = [row.name, quantity].filter(Boolean).join(" - ");
  return row.notes ? `${base} (${row.notes})` : base || emptyLabel;
}

function getFieldNotesCopy(locale: string) {
  const isSpanish = locale.startsWith("es");
  if (isSpanish) {
    return {
      errors: {
        chooseFile: "Elige primero una imagen de las notas de campo.",
        analyze: "No se pudieron organizar las notas de campo.",
        saveBeforeScan: "Ejecuta el escaneo con IA antes de guardar.",
        saveReviewed: "No se pudieron guardar las notas revisadas.",
      },
      processing: {
        title: "Leyendo tus notas",
        previewAlt: "Vista previa de las notas de campo",
      },
      review: {
        title: "Tu proyecto, organizado",
        subtitle:
          "Verifica los detalles extraídos del trabajo antes de editar o guardar nada.",
        uploadedAlt: "Notas de campo subidas",
      },
      edit: {
        title: "Revisa y ajusta los detalles",
        subtitle:
          "Corrige cualquier cosa que el escaneo no capturó. Estos campos son la versión final que se guarda.",
        customerName: "Nombre del cliente",
        customerNamePlaceholder: "Maria Ramirez",
        projectType: "Tipo de proyecto",
        projectTypePlaceholder:
          "Limpieza de patio frontal y renovación de mulch",
        siteAddress: "Dirección del sitio",
        siteAddressPlaceholder: "123 Cedar Ave, Tacoma, WA",
        quoteAmount: "Monto cotizado",
        quoteAmountPlaceholder: "$4,850",
        timeline: "Cronograma",
        timelinePlaceholder:
          "Instalación de 2 días, el próximo viernes si se aprueba",
        followUp: "Seguimiento",
        followUpPlaceholder:
          "Llamar después de la aprobación de la HOA. Quiere otra opción de paver.",
        scopeOfWork: "Alcance del trabajo",
        scopeOfWorkPlaceholder:
          "Demoler el borde viejo, retirar escombros, reajustar el riego e instalar bark y edging de acero nuevos.",
        laborNotes: "Notas de mano de obra",
        laborNotesPlaceholder:
          "Se necesita cuadrilla de 3 personas, stump grinder y acceso al remolque por el callejón.",
      },
      measurements: {
        title: "Medidas",
        subtitle:
          "Mantén las dimensiones limpias para que la carpeta del trabajo arranque con datos útiles de campo.",
        add: "Agregar medida",
        label: "Etiqueta",
        labelPlaceholder: "Patio trasero",
        value: "Valor",
        valuePlaceholder: "860",
        unit: "Unidad",
        unitPlaceholder: "pies²",
        notes: "Notas",
        notesPlaceholder: "Incluye la franja lateral junto a la cerca",
        remove: "Quitar",
        empty: "Todavía no se capturaron medidas.",
      },
      materials: {
        title: "Materiales",
        subtitle:
          "Captura producto y cantidades antes de que se pierdan entre la visita al sitio y la cotización.",
        add: "Agregar material",
        material: "Material",
        materialPlaceholder: "Grava limpia 3/4",
        quantity: "Cantidad",
        quantityPlaceholder: "4",
        unit: "Unidad",
        unitPlaceholder: "yardas",
        notes: "Notas",
        notesPlaceholder: "Igualar el color existente",
        remove: "Quitar",
        empty: "Todavía no se capturaron materiales.",
      },
      save: {
        title: "Guarda el trabajo revisado",
        subtitle:
          "Guarda el cliente y las notas revisadas, o crea también un estimado editable. Verifica el monto antes de guardar; los precios faltantes quedan pendientes de revisión.",
        customerPhone: "Teléfono del cliente (opcional)",
        invalidPhone: "Escribe un teléfono válido o deja el campo en blanco.",
        customerPhonePlaceholder: "(206) 555-0100",
        customerEmail: "Email del cliente (opcional)",
        customerEmailPlaceholder: "cliente@ejemplo.com",
        savingLead: "Guardando lead...",
        saveLead: "Guardar como lead",
        savingEstimate: "Guardando borrador de estimado...",
        saveEstimate: "Guardar como borrador de estimado",
        successEstimate: "Borrador de estimado guardado",
        successLead: "Lead guardado",
        openCrmFolder: "Abrir lead",
        openEstimate: "Abrir estimado",
        scanAnother: "Escanear otra página",
      },
      general: {
        notCaptured: "No capturado",
      },
    };
  }

  return {
    errors: {
      chooseFile: "Choose a field-note image first.",
      analyze: "Could not organize the field notes.",
      saveBeforeScan: "Run the AI scan before saving.",
      saveReviewed: "Could not save the reviewed field notes.",
    },
    processing: {
      title: "Reading your notes",
      previewAlt: "Field notes preview",
    },
    review: {
      title: "Your project, organized",
      subtitle:
        "Sanity-check the extracted job details before you edit or save anything.",
      uploadedAlt: "Uploaded field notes",
    },
    edit: {
      title: "Review and refine the details",
      subtitle:
        "Clean up anything the scan missed. These fields are the final version that gets saved.",
      customerName: "Customer name",
      customerNamePlaceholder: "Maria Ramirez",
      projectType: "Project type",
      projectTypePlaceholder: "Front yard cleanup and mulch refresh",
      siteAddress: "Site address",
      siteAddressPlaceholder: "123 Cedar Ave, Tacoma, WA",
      quoteAmount: "Quote amount",
      quoteAmountPlaceholder: "$4,850",
      timeline: "Timeline",
      timelinePlaceholder: "2-day install, next Friday if approved",
      followUp: "Follow-up",
      followUpPlaceholder:
        "Call after HOA approval. Wants alternate paver option.",
      scopeOfWork: "Scope of work",
      scopeOfWorkPlaceholder:
        "Demo old bed edge, haul debris, reset drip, install fresh bark and steel edging.",
      laborNotes: "Labor notes",
      laborNotesPlaceholder:
        "Need 3-person crew, stump grinder, and trailer access in alley.",
    },
    measurements: {
      title: "Measurements",
      subtitle:
        "Keep dimensions clean so the job folder starts with usable field data.",
      add: "Add Measurement",
      label: "Label",
      labelPlaceholder: "Back yard",
      value: "Value",
      valuePlaceholder: "860",
      unit: "Unit",
      unitPlaceholder: "sqft",
      notes: "Notes",
      notesPlaceholder: "Includes side strip near fence",
      remove: "Remove",
      empty: "No measurements were captured yet.",
    },
    materials: {
      title: "Materials",
      subtitle:
        "Capture product and quantity notes before they get lost between site visit and quote.",
      add: "Add Material",
      material: "Material",
      materialPlaceholder: "3/4 clean gravel",
      quantity: "Quantity",
      quantityPlaceholder: "4",
      unit: "Unit",
      unitPlaceholder: "yards",
      notes: "Notes",
      notesPlaceholder: "Match existing color",
      remove: "Remove",
      empty: "No materials were captured yet.",
    },
    save: {
      title: "Save your reviewed work",
      subtitle:
        "Save the customer and reviewed notes, or also create an editable estimate. Check the quoted amount before saving; missing prices stay unpriced for your review.",
      customerPhone: "Customer phone (optional)",
      invalidPhone: "Enter a valid phone number or leave it blank.",
      customerPhonePlaceholder: "(206) 555-0100",
      customerEmail: "Customer email (optional)",
      customerEmailPlaceholder: "customer@example.com",
      savingLead: "Saving Lead...",
      saveLead: "Save as Lead",
      savingEstimate: "Saving Estimate Draft...",
      saveEstimate: "Save as Estimate Draft",
      successEstimate: "Estimate draft saved",
      successLead: "Lead saved",
      openCrmFolder: "Open Lead",
      openEstimate: "Open Estimate",
      scanAnother: "Scan Another Page",
    },
    general: {
      notCaptured: "Not captured",
    },
  };
}

export default function FieldNotesScanner({
  orgId,
  orgName,
  internalUser,
  mobile,
  linked,
  practice,
  cloud,
}: FieldNotesScannerProps) {
  const locale = useLocale();
  const copy = useMemo(() => getFieldNotesCopy(locale), [locale]);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const cameraButtonRef = useRef<HTMLButtonElement>(null);
  const scanButtonRef = useRef<HTMLButtonElement>(null);
  const reviewRef = useRef<HTMLHeadingElement>(null);
  const resultRef = useRef<HTMLAnchorElement>(null);
  const saveFormRef = useRef<HTMLFormElement>(null);
  const [focusTarget, setFocusTarget] = useState<
    "photo" | "review" | "result" | "start" | "recovery" | null
  >(null);
  const requestLock = useRef(false);
  const scanController = useRef<AbortController | null>(null);
  const saveAttempt = useRef<{
    body: string;
    key: string;
    mode: "lead" | "estimate";
  } | null>(null);
  const recoveryRef = useRef<HTMLHeadingElement>(null);
  const [saveUnconfirmed, setSaveUnconfirmed] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [processing, setProcessing] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);
  const [parsedData, setParsedData] = useState<ParsedFieldNotes | null>(null);

  const [phone, setPhone] = useState(linked?.phoneE164 || "");
  const [email, setEmail] = useState(linked?.email || "");
  const [sample, setSample] = useState(false);
  const [scanHint, setScanHint] = useState("");
  const [savingMode, setSavingMode] = useState<"lead" | "estimate" | null>(
    null,
  );
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savedLeadId, setSavedLeadId] = useState<string | null>(null);
  const [savedRedirectTo, setSavedRedirectTo] = useState<string | null>(null);
  const [savedMode, setSavedMode] = useState<"lead" | "estimate" | null>(null);
  const spanish = locale.startsWith("es");

  useEffect(() => {
    if (!focusTarget) return;
    const target =
      focusTarget === "review"
        ? reviewRef.current
        : focusTarget === "result"
          ? resultRef.current
          : focusTarget === "photo"
            ? scanButtonRef.current
            : focusTarget === "recovery"
              ? recoveryRef.current
              : cameraButtonRef.current;
    target?.focus();
    setFocusTarget(null);
  }, [focusTarget]);

  useEffect(
    () => () => {
      scanController.current?.abort();
    },
    [],
  );

  function selectFile(file: File | null, isSample = false) {
    if (requestLock.current) return;
    resetParsedState();
    setSample(isSample);
    setScanHint("");
    const issue = file && !isScanPhoto(file);
    if (issue) {
      setSelectedFile(null);
      setParseError(
        spanish
          ? "Elige una foto JPG, PNG, WebP o HEIC de hasta 25 MB."
          : "Choose a JPG, PNG, WebP, or HEIC photo up to 25 MB.",
      );
      return;
    }
    setSelectedFile(file);
    if (file) setFocusTarget("photo");
  }

  useEffect(() => {
    if (!selectedFile) {
      setPreviewUrl(null);
      return;
    }

    const nextPreviewUrl = URL.createObjectURL(selectedFile);
    setPreviewUrl(nextPreviewUrl);

    return () => {
      URL.revokeObjectURL(nextPreviewUrl);
    };
  }, [selectedFile]);

  const paused = Boolean(savingMode);
  const reviewReady = Boolean(parsedData) && !processing && !savedLeadId;

  function startOver() {
    if (requestLock.current) return;
    setSelectedFile(null);
    setPhone(linked?.phoneE164 || "");
    setEmail(linked?.email || "");
    setSample(false);
    setScanHint("");
    resetParsedState();
    setFocusTarget("start");
  }

  function resetSaveState() {
    saveAttempt.current = null;
    setSaveUnconfirmed(false);
    setSaveError(null);
    setSavedLeadId(null);
    setSavedRedirectTo(null);
    setSavedMode(null);
  }

  function resetParsedState() {
    setParsedData(null);
    setParseError(null);
    resetSaveState();
  }

  function updateParsedField<K extends keyof ParsedFieldNotes>(
    field: K,
    value: ParsedFieldNotes[K],
  ) {
    setParsedData((current) => {
      const next = current ? { ...current } : createEmptyParsedFieldNotes();
      next[field] = value;
      return next;
    });
  }

  function updateMeasurement(
    index: number,
    field: keyof FieldNoteMeasurement,
    value: string,
  ) {
    setParsedData((current) => {
      const base = current ? { ...current } : createEmptyParsedFieldNotes();
      const nextMeasurements = [...base.measurements];
      const existing = nextMeasurements[index] || createEmptyMeasurement();
      nextMeasurements[index] = {
        ...existing,
        [field]: value,
      };
      base.measurements = nextMeasurements;
      return base;
    });
  }

  function updateMaterial(
    index: number,
    field: keyof FieldNoteMaterial,
    value: string,
  ) {
    setParsedData((current) => {
      const base = current ? { ...current } : createEmptyParsedFieldNotes();
      const nextMaterials = [...base.materials];
      const existing = nextMaterials[index] || createEmptyMaterial();
      nextMaterials[index] = {
        ...existing,
        [field]: value,
      };
      base.materials = nextMaterials;
      return base;
    });
  }

  function addMeasurementRow() {
    setParsedData((current) => {
      const base = current ? { ...current } : createEmptyParsedFieldNotes();
      base.measurements = [...base.measurements, createEmptyMeasurement()];
      return base;
    });
  }

  function addMaterialRow() {
    setParsedData((current) => {
      const base = current ? { ...current } : createEmptyParsedFieldNotes();
      base.materials = [...base.materials, createEmptyMaterial()];
      return base;
    });
  }

  function removeMeasurementRow(index: number) {
    setParsedData((current) => {
      if (!current) return current;
      return {
        ...current,
        measurements: current.measurements.filter(
          (_, rowIndex) => rowIndex !== index,
        ),
      };
    });
  }

  function removeMaterialRow(index: number) {
    setParsedData((current) => {
      if (!current) return current;
      return {
        ...current,
        materials: current.materials.filter(
          (_, rowIndex) => rowIndex !== index,
        ),
      };
    });
  }

  function review(data: ParsedFieldNotes, hint = "") {
    setScanHint(hint);
    setParsedData(
      linked
        ? {
            ...data,
            customer_name: linked.name,
            site_address: data.site_address || linked.addressLine || "",
          }
        : data,
    );
    setParseError(null);
    setFocusTarget("review");
  }

  async function handleAnalyze(local = sample || !cloud) {
    if (requestLock.current) return;
    if (!selectedFile) {
      setParseError(copy.errors.chooseFile);
      return;
    }

    requestLock.current = true;
    const controller = new AbortController();
    let timedOut = false;
    const timeout = window.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, 60_000);
    scanController.current = controller;
    setProcessing(true);
    setParseError(null);
    resetSaveState();

    try {
      if (local) {
        const text = await readPrintedPhoto(
          selectedFile,
          controller.signal,
        ).catch(() => {
          throw new Error(
            spanish
              ? "Prueba una foto JPG o escribe los detalles."
              : "Try a JPG photo or enter the details below.",
          );
        });
        controller.signal.throwIfAborted();
        if (!/[a-zA-Z]{3}/.test(text))
          throw new Error(
            spanish
              ? "No se pudo leer. Prueba otra foto."
              : "No clear text found. Try a brighter, closer photo or enter the details.",
          );
        const { data, quantity, unit, rate } = parsePrintedNotes(text);
        const total =
          rate && quantity
            ? lineTotalCents(quantity, (rate / 100).toFixed(2))
            : null;
        if (total) data.quote_amount = (total / 100).toFixed(2);
        review(
          data,
          total && rate
            ? quantity +
                " " +
                unit +
                " × $" +
                (rate / 100).toFixed(2) +
                " = $" +
                (total / 100).toFixed(2)
            : spanish
              ? "Comprueba el texto y los precios."
              : "Check the printed text and prices before saving.",
        );
        return;
      }
      const photo = await prepareScanPhoto(selectedFile).catch(() => {
        throw new Error(
          spanish
            ? "No se pudo abrir esta foto. Toma otra o elige una imagen JPG."
            : "This photo couldn’t be opened. Take another photo or choose a JPG.",
        );
      });
      controller.signal.throwIfAborted();
      const formData = new FormData();
      formData.set("image", photo);
      formData.set("orgId", orgId);

      const response = await fetch("/api/ai/parse-field-notes", {
        method: "POST",
        body: formData,
        signal: controller.signal,
      });

      const payload = (await response
        .json()
        .catch(() => null)) as ParseResponse;
      if (!response.ok || !payload?.ok || !payload.data) {
        throw new Error(payload?.error || copy.errors.analyze);
      }

      review(payload.data);
    } catch (error) {
      if (controller.signal.aborted && !timedOut) {
        setFocusTarget(parsedData ? "review" : "photo");
        return;
      }
      setFocusTarget(parsedData ? "review" : "photo");
      setParseError(
        timedOut
          ? locale.startsWith("es")
            ? "El análisis tardó demasiado. Tu foto sigue aquí; vuelve a intentarlo."
            : "The scan took too long. Your photo is still here; please try again."
          : error instanceof Error
            ? error.message
            : copy.errors.analyze,
      );
    } finally {
      window.clearTimeout(timeout);
      requestLock.current = false;
      scanController.current = null;
      setProcessing(false);
    }
  }

  async function handleSave(mode: "lead" | "estimate", recover = false) {
    if (requestLock.current || savedLeadId || saveUnconfirmed !== recover)
      return;
    if (
      !recover &&
      saveFormRef.current &&
      !saveFormRef.current.reportValidity()
    )
      return;
    if (!parsedData) {
      setSaveError(copy.errors.saveBeforeScan);
      return;
    }
    const priorAttempt = saveAttempt.current;
    if (recover && !priorAttempt) return;
    const body =
      recover && priorAttempt
        ? priorAttempt.body
        : JSON.stringify({
            orgId,
            mode,
            linkedLeadId: linked?.leadId,
            phone,
            email,
            data: parsedData,
          });
    if (saveAttempt.current?.body !== body) {
      saveAttempt.current = {
        body,
        mode,
        key:
          typeof crypto !== "undefined" &&
          typeof crypto.randomUUID === "function"
            ? crypto.randomUUID()
            : `scan-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`,
      };
    }
    const attempt = saveAttempt.current;
    if (!attempt) return;

    requestLock.current = true;
    setSavingMode(attempt.mode);
    setSaveError(null);
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 20_000);
    try {
      const response = await fetch("/api/ai/field-notes/save", {
        method: "POST",
        signal: controller.signal,
        headers: {
          "content-type": "application/json",
          "idempotency-key": attempt.key,
        },
        body: attempt.body,
      });
      const payload = (await response.json().catch(() => null)) as SaveResponse;
      if (
        !response.ok &&
        payload?.ok === false &&
        isDefinitiveFieldNoteSaveRejection(response.status)
      ) {
        // A rejection on retry does not prove the earlier unconfirmed request failed.
        if (recover && response.status !== 422 && response.status !== 400) {
          setSaveError(payload.error || copy.errors.saveReviewed);
          return;
        }
        resetSaveState();
        setSaveError(payload.error || copy.errors.saveReviewed);
        setFocusTarget("review");
        return;
      }
      if (
        !response.ok ||
        !payload?.ok ||
        !payload.leadId ||
        !payload.redirectTo ||
        (attempt.mode === "estimate" && !payload.estimateId)
      ) {
        throw new Error("Unconfirmed save");
      }
      setSaveUnconfirmed(false);
      setSavedLeadId(payload.leadId);
      setSavedRedirectTo(
        buildWorkspaceHref(payload.redirectTo, { orgId, mobile }),
      );
      setSavedMode(payload.saveMode || attempt.mode);
      setFocusTarget("result");
    } catch {
      setSaveUnconfirmed(true);
      setFocusTarget("recovery");
    } finally {
      window.clearTimeout(timeout);
      requestLock.current = false;
      setSavingMode(null);
    }
  }

  return (
    <div className={styles.page} data-photo-notes>
      <header className={`${styles.heading} workspace-glass-heading`}>
        <div className={styles.eyebrow}>
          <span className={styles.dot} aria-hidden="true" />
          {spanish ? "HERRAMIENTAS DE OBRA" : "FIELD TOOLS"}
        </div>
        {linked && (
          <Link
            className={styles.quiet}
            href={buildWorkspaceHref("/app/customers/" + linked.id, {
              orgId,
              mobile,
            })}
          >
            ← {linked.name}
          </Link>
        )}
        <h1>{spanish ? "Notas de obra" : "Photo notes"}</h1>
        <p>
          {spanish
            ? "Convierte una foto en un lead o un estimado."
            : "Turn a photo of your notes into a lead or estimate."}
        </p>
        {linked && (
          <strong>
            {spanish ? "Se guardará en " : "Saving to "}
            {linked.name}
          </strong>
        )}
        {internalUser ? <p className={styles.workspace}>{orgName}</p> : null}
      </header>

      {parseError ? (
        <p className={styles.error} role="alert">
          {parseError}
        </p>
      ) : null}

      {!reviewReady && !savedLeadId ? (
        <section
          className={styles.surface}
          data-workspace-fade
          aria-label={spanish ? "Foto de las notas" : "Notes photo"}
          onDragOver={(event) => event.preventDefault()}
          onDrop={(event) => {
            event.preventDefault();
            const file = event.dataTransfer.files[0];
            if (file) selectFile(file);
          }}
        >
          {[
            { ref: cameraInputRef, camera: true },
            { ref: fileInputRef, camera: false },
          ].map(({ ref, camera }) => (
            <input
              key={String(camera)}
              ref={ref}
              type="file"
              hidden
              accept={
                camera
                  ? "image/*"
                  : "image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif"
              }
              capture={camera ? "environment" : undefined}
              onChange={(event) => {
                const file = event.currentTarget.files?.[0];
                if (file) selectFile(file);
                event.currentTarget.value = "";
              }}
            />
          ))}

          {processing ? (
            <>
              <div className={styles.status} role="status">
                <span className={styles.spinner} aria-hidden="true" />
                <div>
                  <h2>{copy.processing.title}</h2>
                  <p>
                    {spanish
                      ? "Podrás corregir todo antes de guardar."
                      : "You can correct anything before saving."}
                  </p>
                </div>
              </div>
              <button
                className={styles.quiet}
                type="button"
                onClick={() => {
                  scanController.current?.abort();
                }}
              >
                {spanish ? "Cancelar lectura" : "Cancel scan"}
              </button>
            </>
          ) : selectedFile ? (
            <>
              {previewUrl ? (
                <Image
                  className={styles.preview}
                  src={previewUrl}
                  alt={copy.processing.previewAlt}
                  width={800}
                  height={530}
                  unoptimized
                />
              ) : null}
              {cloud && !sample && (
                <button
                  className={styles.secondary}
                  type="button"
                  onClick={() => void handleAnalyze(true)}
                >
                  {spanish
                    ? "Leer texto impreso en el dispositivo"
                    : "Read printed notes on device"}
                </button>
              )}
              <p className={styles.fileName}>{selectedFile.name}</p>
              <div className={styles.actions}>
                <button
                  ref={scanButtonRef}
                  className={styles.primary}
                  type="button"
                  onClick={() => void handleAnalyze()}
                >
                  {sample || !cloud
                    ? spanish
                      ? "Leer texto impreso"
                      : "Read printed notes"
                    : spanish
                      ? "Leer notas"
                      : "Read notes"}
                </button>
                <button
                  className={styles.quiet}
                  type="button"
                  onClick={startOver}
                >
                  {spanish ? "Quitar foto" : "Remove photo"}
                </button>
              </div>
            </>
          ) : (
            <>
              <div className={styles.captureIntro}>
                <span className={styles.icon} aria-hidden="true">
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.65"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d="M8 5 9.5 3h5L16 5h3a2 2 0 0 1 2 2v12H3V7a2 2 0 0 1 2-2h3Z"
                    />
                    <circle cx="12" cy="12" r="3.5" />
                  </svg>
                </span>
                <div>
                  <h2>{spanish ? "Agrega una foto" : "Add a photo"}</h2>
                  <p>
                    {spanish
                      ? "Incluye toda la página con buena luz."
                      : "Use good light and get the whole page in frame."}
                  </p>
                </div>
              </div>
              <div className={styles.actions}>
                <button
                  ref={cameraButtonRef}
                  className={styles.primary}
                  type="button"
                  onClick={() => cameraInputRef.current?.click()}
                >
                  {spanish ? "Tomar foto" : "Take photo"}
                </button>
                <button
                  className={styles.secondary}
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                >
                  {spanish ? "Elegir foto" : "Choose photo"}
                </button>
              </div>
              {practice && (
                <button
                  type="button"
                  className={styles.secondary}
                  onClick={() =>
                    void sampleNote()
                      .then((file) => selectFile(file, true))
                      .catch(() => setParseError(copy.errors.chooseFile))
                  }
                >
                  {spanish ? "Usar nota de ejemplo" : "Use Elena’s site note"}
                </button>
              )}
              <p className={styles.hint}>
                {spanish
                  ? "También puedes arrastrar una foto aquí. Hasta 25 MB."
                  : "You can also drop a photo here. Up to 25 MB."}
              </p>
            </>
          )}
          {!processing && selectedFile && (
            <button
              type="button"
              className={styles.quiet}
              onClick={() => review(createEmptyParsedFieldNotes())}
            >
              {spanish ? "Escribir detalles" : "Enter details by hand"}
            </button>
          )}
        </section>
      ) : null}

      {saveUnconfirmed && !savedLeadId ? (
        <section
          className={styles.surface}
          aria-labelledby="field-note-save-recovery"
        >
          <h2 id="field-note-save-recovery" ref={recoveryRef} tabIndex={-1}>
            {spanish ? "Guardado sin confirmar" : "Save not confirmed"}
          </h2>
          <p role="status">
            {spanish
              ? "Es posible que ya se haya guardado. Comprueba la solicitud original antes de iniciar otra."
              : "This may already be saved. Check the original request before starting a new one."}
          </p>
          {saveError ? (
            <p role="alert" className={styles.error}>
              {saveError}
            </p>
          ) : null}
          <button
            className={styles.primary}
            type="button"
            disabled={Boolean(savingMode)}
            onClick={() => {
              if (saveAttempt.current)
                void handleSave(saveAttempt.current.mode, true);
            }}
          >
            {savingMode
              ? spanish
                ? "Comprobando…"
                : "Checking…"
              : spanish
                ? "Comprobar guardado"
                : "Check original save"}
          </button>
        </section>
      ) : null}

      {reviewReady && parsedData && !saveUnconfirmed ? (
        <fieldset
          className={`field-notes-review-fields ${styles.review}`}
          disabled={paused}
        >
          <section className={styles.surface} data-workspace-fade>
            <div className={styles.sectionHead}>
              <span className={styles.eyebrow}>
                {spanish ? "REVISIÓN" : "REVIEW"}
              </span>
              {scanHint && <strong>{scanHint}</strong>}
              <h2 ref={reviewRef} tabIndex={-1}>
                {spanish ? "Revisa tus notas" : "Check your notes"}
              </h2>
              <p>
                {spanish
                  ? "Corrige lo necesario. Nada se guarda hasta que tú lo decidas."
                  : "Fix anything the scan missed. Nothing is saved until you choose."}
              </p>
            </div>
            {previewUrl ? (
              <details className={styles.photoDetails}>
                <summary>
                  {spanish ? "Ver foto original" : "View original photo"}
                </summary>
                <Image
                  className={styles.preview}
                  src={previewUrl}
                  alt={copy.review.uploadedAlt}
                  width={800}
                  height={530}
                  unoptimized
                />
                <button
                  className={styles.quiet}
                  type="button"
                  onClick={() => {
                    if (
                      window.confirm(
                        spanish
                          ? "¿Volver a leer la foto y reemplazar estas notas?"
                          : "Read the photo again and replace these notes?",
                      )
                    )
                      void handleAnalyze();
                  }}
                >
                  {spanish ? "Volver a leer" : "Scan again"}
                </button>
              </details>
            ) : null}
            <button
              type="button"
              className={styles.quiet}
              onClick={() => {
                if (
                  window.confirm(
                    spanish
                      ? "¿Descartar estas notas y agregar otra foto?"
                      : "Discard these notes and add another photo?",
                  )
                )
                  startOver();
              }}
            >
              {spanish ? "Cambiar foto" : "Change photo"}
            </button>

            <form
              className="auth-form"
              style={{ marginTop: 14 }}
              onSubmit={(event) => event.preventDefault()}
            >
              <div className="grid two-col">
                <label>
                  {copy.edit.customerName}
                  <input
                    readOnly={Boolean(linked)}
                    value={parsedData.customer_name}
                    onChange={(event) =>
                      updateParsedField(
                        "customer_name",
                        event.currentTarget.value,
                      )
                    }
                    placeholder={copy.edit.customerNamePlaceholder}
                  />
                </label>

                <label>
                  {copy.edit.projectType}
                  <input
                    value={parsedData.project_type}
                    onChange={(event) =>
                      updateParsedField(
                        "project_type",
                        event.currentTarget.value,
                      )
                    }
                    placeholder={copy.edit.projectTypePlaceholder}
                  />
                </label>
              </div>

              <div className="grid two-col">
                <label>
                  {copy.edit.siteAddress}
                  <input
                    value={parsedData.site_address}
                    onChange={(event) =>
                      updateParsedField(
                        "site_address",
                        event.currentTarget.value,
                      )
                    }
                    placeholder={copy.edit.siteAddressPlaceholder}
                  />
                </label>

                <label>
                  {copy.edit.quoteAmount}
                  <input
                    value={parsedData.quote_amount}
                    onChange={(event) =>
                      updateParsedField(
                        "quote_amount",
                        event.currentTarget.value,
                      )
                    }
                    placeholder={copy.edit.quoteAmountPlaceholder}
                  />
                </label>
              </div>

              <div className="grid two-col">
                <label>
                  {copy.edit.timeline}
                  <input
                    value={parsedData.timeline}
                    onChange={(event) =>
                      updateParsedField("timeline", event.currentTarget.value)
                    }
                    placeholder={copy.edit.timelinePlaceholder}
                  />
                </label>

                <label>
                  {copy.edit.followUp}
                  <textarea
                    value={parsedData.follow_up}
                    onChange={(event) =>
                      updateParsedField("follow_up", event.currentTarget.value)
                    }
                    rows={3}
                    placeholder={copy.edit.followUpPlaceholder}
                  />
                </label>
              </div>

              <label>
                {copy.edit.scopeOfWork}
                <textarea
                  value={parsedData.scope_of_work}
                  onChange={(event) =>
                    updateParsedField(
                      "scope_of_work",
                      event.currentTarget.value,
                    )
                  }
                  rows={5}
                  placeholder={copy.edit.scopeOfWorkPlaceholder}
                />
              </label>

              <label>
                {copy.edit.laborNotes}
                <textarea
                  value={parsedData.labor_notes}
                  onChange={(event) =>
                    updateParsedField("labor_notes", event.currentTarget.value)
                  }
                  rows={4}
                  placeholder={copy.edit.laborNotesPlaceholder}
                />
              </label>
            </form>
          </section>

          <details
            className={styles.surface}
            data-workspace-fade
            open={parsedData.measurements.length > 0 || undefined}
          >
            <summary className={styles.sectionSummary}>
              {copy.measurements.title}{" "}
              <span>{parsedData.measurements.length}</span>
            </summary>
            <div className={styles.rowActions}>
              <button
                className="btn secondary"
                type="button"
                onClick={addMeasurementRow}
              >
                {copy.measurements.add}
              </button>
            </div>

            {parsedData.measurements.length > 0 ? (
              <div className="field-notes-line-list">
                {parsedData.measurements.map((row, index) => (
                  <div
                    key={`measurement-${index}`}
                    className="field-notes-line-item"
                  >
                    <div className="grid two-col">
                      <label>
                        {copy.measurements.label}
                        <input
                          value={row.label}
                          onChange={(event) =>
                            updateMeasurement(
                              index,
                              "label",
                              event.currentTarget.value,
                            )
                          }
                          placeholder={copy.measurements.labelPlaceholder}
                        />
                      </label>
                      <label>
                        {copy.measurements.value}
                        <input
                          value={row.value}
                          onChange={(event) =>
                            updateMeasurement(
                              index,
                              "value",
                              event.currentTarget.value,
                            )
                          }
                          placeholder={copy.measurements.valuePlaceholder}
                        />
                      </label>
                    </div>

                    <div className="grid two-col">
                      <label>
                        {copy.measurements.unit}
                        <input
                          value={row.unit}
                          onChange={(event) =>
                            updateMeasurement(
                              index,
                              "unit",
                              event.currentTarget.value,
                            )
                          }
                          placeholder={copy.measurements.unitPlaceholder}
                        />
                      </label>
                      <label>
                        {copy.measurements.notes}
                        <input
                          value={row.notes}
                          onChange={(event) =>
                            updateMeasurement(
                              index,
                              "notes",
                              event.currentTarget.value,
                            )
                          }
                          placeholder={copy.measurements.notesPlaceholder}
                        />
                      </label>
                    </div>

                    <div className="field-notes-line-footer">
                      <span className="muted">
                        {renderMeasurement(row, copy.general.notCaptured)}
                      </span>
                      <button
                        className="btn secondary"
                        type="button"
                        onClick={() => removeMeasurementRow(index)}
                      >
                        {copy.measurements.remove}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="field-notes-empty">
                <p>{copy.measurements.empty}</p>
              </div>
            )}
          </details>

          <details
            className={styles.surface}
            data-workspace-fade
            open={parsedData.materials.length > 0 || undefined}
          >
            <summary className={styles.sectionSummary}>
              {copy.materials.title} <span>{parsedData.materials.length}</span>
            </summary>
            <div className={styles.rowActions}>
              <button
                className="btn secondary"
                type="button"
                onClick={addMaterialRow}
              >
                {copy.materials.add}
              </button>
            </div>

            {parsedData.materials.length > 0 ? (
              <div className="field-notes-line-list">
                {parsedData.materials.map((row, index) => (
                  <div
                    key={`material-${index}`}
                    className="field-notes-line-item"
                  >
                    <div className="grid two-col">
                      <label>
                        {copy.materials.material}
                        <input
                          value={row.name}
                          onChange={(event) =>
                            updateMaterial(
                              index,
                              "name",
                              event.currentTarget.value,
                            )
                          }
                          placeholder={copy.materials.materialPlaceholder}
                        />
                      </label>
                      <label>
                        {copy.materials.quantity}
                        <input
                          value={row.quantity}
                          onChange={(event) =>
                            updateMaterial(
                              index,
                              "quantity",
                              event.currentTarget.value,
                            )
                          }
                          placeholder={copy.materials.quantityPlaceholder}
                        />
                      </label>
                    </div>

                    <div className="grid two-col">
                      <label>
                        {copy.materials.unit}
                        <input
                          value={row.unit}
                          onChange={(event) =>
                            updateMaterial(
                              index,
                              "unit",
                              event.currentTarget.value,
                            )
                          }
                          placeholder={copy.materials.unitPlaceholder}
                        />
                      </label>
                      <label>
                        {copy.materials.notes}
                        <input
                          value={row.notes}
                          onChange={(event) =>
                            updateMaterial(
                              index,
                              "notes",
                              event.currentTarget.value,
                            )
                          }
                          placeholder={copy.materials.notesPlaceholder}
                        />
                      </label>
                    </div>

                    <div className="field-notes-line-footer">
                      <span className="muted">
                        {renderMaterial(row, copy.general.notCaptured)}
                      </span>
                      <button
                        className="btn secondary"
                        type="button"
                        onClick={() => removeMaterialRow(index)}
                      >
                        {copy.materials.remove}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="field-notes-empty">
                <p>{copy.materials.empty}</p>
              </div>
            )}
          </details>

          <section className={styles.surface} data-workspace-fade>
            <div className={styles.sectionHead}>
              <span className={styles.eyebrow}>
                {spanish ? "GUARDAR" : "SAVE"}
              </span>
              <h2>{spanish ? "Guarda tus notas" : "Save your notes"}</h2>
              <p>
                {linked
                  ? spanish
                    ? "Se agregará a la ficha existente."
                    : "This adds notes to the existing lead. Estimates stay as drafts."
                  : spanish
                    ? "Solo necesitas el nombre del cliente para guardar las notas. Los estimados se guardan como borradores."
                    : "Only the customer’s name is needed to save notes. Estimates stay as drafts."}
              </p>
            </div>

            <form
              ref={saveFormRef}
              className="auth-form"
              style={{ marginTop: 14 }}
              onSubmit={(event) => event.preventDefault()}
            >
              <div className="grid two-col">
                <label>
                  {copy.save.customerPhone}
                  <input
                    type="tel"
                    autoComplete="tel"
                    readOnly={Boolean(linked)}
                    value={phone}
                    onChange={(event) => {
                      const input = event.currentTarget;
                      input.setCustomValidity(
                        parseFieldNotesPhone(input.value) === undefined
                          ? copy.save.invalidPhone
                          : "",
                      );
                      setPhone(input.value);
                      resetSaveState();
                    }}
                    placeholder={linked ? "—" : copy.save.customerPhonePlaceholder}
                  />
                </label>

                <label>
                  {copy.save.customerEmail}
                  <input
                    type="email"
                    autoComplete="email"
                    readOnly={Boolean(linked)}
                    value={email}
                    onChange={(event) => {
                      setEmail(event.currentTarget.value);
                      resetSaveState();
                    }}
                    placeholder={copy.save.customerEmailPlaceholder}
                  />
                </label>
              </div>

              <div className={styles.actions}>
                <button
                  className={styles.primary}
                  type="button"
                  disabled={
                    processing || Boolean(savingMode) || Boolean(savedLeadId)
                  }
                  onClick={() => {
                    void handleSave("lead");
                  }}
                >
                  {savingMode === "lead"
                    ? copy.save.savingLead
                    : linked
                      ? spanish
                        ? "Guardar en el lead"
                        : "Save to lead"
                      : copy.save.saveLead}
                </button>

                <button
                  className={styles.secondary}
                  type="button"
                  onClick={() => void handleSave("estimate")}
                  disabled={
                    processing || Boolean(savingMode) || Boolean(savedLeadId)
                  }
                >
                  {savingMode === "estimate"
                    ? copy.save.savingEstimate
                    : copy.save.saveEstimate}
                </button>
              </div>
              {saveError ? (
                <p className="form-status" role="alert">
                  {saveError}
                </p>
              ) : null}
            </form>
          </section>
        </fieldset>
      ) : null}
      {savedLeadId && savedRedirectTo ? (
        <section
          className={styles.surface}
          data-workspace-fade
          aria-label={spanish ? "Notas guardadas" : "Saved notes"}
        >
          <p className={styles.eyebrow} role="status">
            {spanish ? "GUARDADO" : "SAVED"}
          </p>
          <h2>
            {savedMode === "estimate"
              ? copy.save.successEstimate
              : linked
                ? spanish
                  ? "Notas guardadas"
                  : "Notes saved"
                : copy.save.successLead}
          </h2>
          <div className={styles.actions}>
            <Link
              ref={resultRef}
              className={styles.primary}
              href={savedRedirectTo}
            >
              {savedMode === "estimate"
                ? copy.save.openEstimate
                : copy.save.openCrmFolder}
            </Link>
            <button
              className={styles.secondary}
              type="button"
              onClick={startOver}
            >
              {copy.save.scanAnother}
            </button>
          </div>
        </section>
      ) : null}
    </div>
  );
}
