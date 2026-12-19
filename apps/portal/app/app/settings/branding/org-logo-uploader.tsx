"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";

type OrgLogoUploaderProps = {
  orgId: string;
  disabled?: boolean;
};

type SignedUrlResponse = {
  ok?: boolean;
  url?: string | null;
  error?: string;
} | null;

export default function OrgLogoUploader({
  orgId,
  disabled,
}: OrgLogoUploaderProps) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [previewError, setPreviewError] = useState(false);
  const uploadLock = useRef(false);
  const hintId = useId();

  const refreshSignedUrl = useCallback(
    async (signal?: AbortSignal) => {
      try {
        setPreviewError(false);
        const res = await fetch(
          `/api/branding/logo/signed-url?orgId=${encodeURIComponent(orgId)}`,
          {
            method: "GET",
            signal,
          },
        );
        const data = (await res.json().catch(() => null)) as SignedUrlResponse;
        if (!res.ok || !data?.ok) {
          throw new Error(data?.error || "Couldn't load logo preview.");
        }
        setLogoUrl(typeof data.url === "string" ? data.url : null);
      } catch {
        if (signal?.aborted) return;
        setLogoUrl(null);
        setPreviewError(true);
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [orgId],
  );

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setLogoUrl(null);
    setSelectedFile(null);
    setSuccess(null);
    setError(null);
    void refreshSignedUrl(controller.signal);
    return () => controller.abort();
  }, [refreshSignedUrl]);

  useEffect(() => {
    if (!selectedFile) {
      setPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(selectedFile);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [selectedFile]);

  async function handleUpload(file: File) {
    if (disabled || uploadLock.current) return;
    uploadLock.current = true;
    setUploading(true);
    setError(null);
    setSuccess(null);

    try {
      const formData = new FormData();
      formData.set("orgId", orgId);
      formData.set("logo", file);

      const attachResponse = await fetch("/api/branding/logo", {
        method: "POST",
        body: formData,
      });

      const attached = (await attachResponse.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
      } | null;

      if (!attachResponse.ok || !attached?.ok) {
        throw new Error(attached?.error || "Couldn't save logo.");
      }

      if (fileRef.current) {
        fileRef.current.value = "";
      }
      setSelectedFile(null);
      setSuccess("Logo updated.");
      await refreshSignedUrl();
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't upload logo.");
    } finally {
      uploadLock.current = false;
      setUploading(false);
    }
  }

  return (
    <div
      className="auth-form workspace-logo-uploader"
      style={{ marginTop: 12 }}
    >
      {previewUrl || logoUrl ? (
        <div className="surface-preview-card workspace-logo-preview">
          <strong>{previewUrl ? "Ready to upload" : "Current logo"}</strong>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={previewUrl || logoUrl || ""}
            alt={previewUrl ? "Selected logo preview" : "Organization logo"}
            onError={() => setPreviewError(true)}
          />
        </div>
      ) : (
        <p className="muted" style={{ marginTop: 0 }}>
          {loading
            ? "Loading your logo…"
            : previewError
              ? "Logo preview is unavailable. Your saved logo has not been changed."
              : "Add your logo to make invoices feel like your business."}
        </p>
      )}

      <label>
        Upload logo (PNG/JPG/WebP)
        <input
          ref={fileRef}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          aria-describedby={hintId}
          disabled={disabled || uploading}
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            const issue = !file
              ? null
              : file.size <= 0
                ? "Choose an image that isn't empty."
                : !["image/png", "image/jpeg", "image/webp"].includes(
                      file.type.toLowerCase(),
                    )
                  ? "Choose a PNG, JPG, or WebP image."
                  : file.size > 2 * 1024 * 1024
                    ? "Logo must be 2MB or smaller."
                    : null;
            setSelectedFile(issue ? null : file || null);
            if (issue) event.currentTarget.value = "";
            setError(issue);
            setSuccess(null);
          }}
        />
      </label>
      <p id={hintId} className="muted workspace-upload-hint">
        PNG, JPG, or WebP · Up to 2MB. Preview your logo before saving.
      </p>

      <button
        className="btn primary"
        type="button"
        disabled={disabled || uploading || !selectedFile}
        onClick={() => {
          if (!selectedFile) return;
          void handleUpload(selectedFile);
        }}
      >
        {uploading ? "Saving logo…" : "Save logo"}
      </button>
      {selectedFile && !uploading ? (
        <button
          className="btn secondary"
          type="button"
          onClick={() => {
            setSelectedFile(null);
            if (fileRef.current) fileRef.current.value = "";
            setError(null);
          }}
        >
          Cancel selection
        </button>
      ) : null}

      {success ? (
        <p className="form-status" role="status">
          {success}
        </p>
      ) : null}
      {error ? (
        <p className="form-status" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
