"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { validateImageUpload } from "@/lib/image-upload-validation";

type JobPhotoUploaderProps = {
  jobId: string;
  uploadPath?: string;
  onUploaded?: () => void;
  onBusyChange?: (busy: boolean) => void;
};

type ApiResponse = {
  ok?: boolean;
  error?: string;
} | null;

type SignUploadResponse = {
  ok?: boolean;
  uploadUrl?: string;
  photoId?: string;
  error?: string;
} | null;

const maxDirectPhotoBytes = 3 * 1024 * 1024;

async function fitPhotoForDirectUpload(file: File) {
  if (file.size <= maxDirectPhotoBytes) return file;
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const scale = Math.min(
      1,
      1600 / Math.max(image.naturalWidth, image.naturalHeight),
    );
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Photo preview unavailable.");
    context.fillStyle = "white";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const jpeg = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", 0.82),
    );
    if (!jpeg?.size || jpeg.size > maxDirectPhotoBytes)
      throw new Error("Photo could not be resized.");
    return new File([jpeg], `${file.name.replace(/\.[^.]+$/, "")}.jpg`, {
      type: "image/jpeg",
    });
  } catch {
    throw new Error(
      "This photo is too large for direct upload. Choose a smaller photo or a JPG copy.",
    );
  } finally {
    URL.revokeObjectURL(url);
  }
}

export default function JobPhotoUploader({
  jobId,
  uploadPath,
  onUploaded,
  onBusyChange,
}: JobPhotoUploaderProps) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement | null>(null);
  const uploadLock = useRef(false);
  const uploadKey = useRef<string | null>(null);
  const uploadedPhotoId = useRef<string | null>(null);
  const endpoint =
    uploadPath || `/api/jobs/${encodeURIComponent(jobId)}/photos`;
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [caption, setCaption] = useState("");
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [phase, setPhase] = useState("");

  async function attachUploadedPhoto(photoId: string) {
    setPhase("Saving photo to this job...");
    const attachResponse = await fetch(endpoint, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(uploadKey.current ? { "Idempotency-Key": uploadKey.current } : {}),
      },
      body: JSON.stringify({
        photoId,
        caption: caption.trim() || null,
      }),
    });

    const attached = (await attachResponse
      .json()
      .catch(() => null)) as ApiResponse;
    if (!attachResponse.ok || !attached?.ok) {
      throw new Error(attached?.error || "Couldn't save photo.");
    }
  }

  async function uploadViaSignedUrl(file: File) {
    if (uploadedPhotoId.current) {
      return attachUploadedPhoto(uploadedPhotoId.current);
    }
    setPhase("Preparing upload...");
    const signResponse = await fetch("/api/photos/sign-upload", {
      method: "POST",
      signal: AbortSignal.timeout(15_000),
      headers: {
        "content-type": "application/json",
      },
      body: JSON.stringify({
        leadId: jobId,
        contentType: file.type,
        sizeBytes: file.size,
        originalName: file.name,
      }),
    });

    const signed = (await signResponse
      .json()
      .catch(() => null)) as SignUploadResponse;
    if (
      !signResponse.ok ||
      !signed?.ok ||
      !signed.uploadUrl ||
      !signed.photoId
    ) {
      throw new Error(signed?.error || "Couldn't start photo upload.");
    }

    setPhase("Uploading photo...");
    const uploadResponse = await fetch(signed.uploadUrl, {
      method: "PUT",
      headers: { "content-type": file.type },
      body: file,
      signal: AbortSignal.timeout(90_000),
    }).catch(() => {
      throw new Error("Photo upload to storage failed.");
    });

    if (!uploadResponse.ok) {
      throw new Error("Photo upload to storage failed.");
    }

    if (uploadPath) uploadedPhotoId.current = signed.photoId;
    await attachUploadedPhoto(signed.photoId);
  }

  async function uploadDirectly(file: File) {
    if (uploadPath && file.size > maxDirectPhotoBytes)
      setPhase("Resizing photo for upload...");
    const directFile = uploadPath ? await fitPhotoForDirectUpload(file) : file;
    setPhase("Uploading photo directly...");
    const formData = new FormData();
    formData.set("photoFile", directFile);
    if (caption.trim()) {
      formData.set("caption", caption.trim());
    }

    const uploadResponse = await fetch(endpoint, {
      method: "POST",
      headers: uploadKey.current
        ? { "Idempotency-Key": uploadKey.current }
        : undefined,
      body: formData,
    });

    const uploaded = (await uploadResponse
      .json()
      .catch(() => null)) as ApiResponse;
    if (!uploadResponse.ok || !uploaded?.ok) {
      throw new Error(uploaded?.error || "Couldn't upload photo.");
    }
  }

  async function handleUpload(file: File) {
    if (uploadLock.current) return;
    const issue = validateImageUpload(file, "job-photo");
    if (issue) {
      setError(
        issue === "size"
          ? "Choose a photo up to 12 MB."
          : "Choose a non-empty JPG, PNG, WebP, HEIC, or HEIF photo.",
      );
      return;
    }
    if (uploadPath && !uploadKey.current)
      uploadKey.current = crypto.randomUUID();
    uploadLock.current = true;
    onBusyChange?.(true);
    setUploading(true);
    setError(null);
    setSuccess(null);

    try {
      try {
        await uploadViaSignedUrl(file);
      } catch (signedUploadError) {
        const message =
          signedUploadError instanceof Error ? signedUploadError.message : "";
        const canFallback =
          message.includes("Object storage is unavailable") ||
          message.includes("Couldn't start photo upload.") ||
          message.includes("Photo upload to storage failed.");

        if (!canFallback) {
          throw signedUploadError;
        }

        await uploadDirectly(file);
      }

      setCaption("");
      if (fileRef.current) {
        fileRef.current.value = "";
      }
      setSelectedFile(null);
      setSuccess("Photo uploaded.");
      onUploaded?.();
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't upload photo.");
    } finally {
      uploadLock.current = false;
      onBusyChange?.(false);
      setPhase("");
      setUploading(false);
    }
  }

  return (
    <div className="auth-form" aria-busy={uploading} style={{ marginTop: 12 }}>
      <label>
        Photo file
        <input
          ref={fileRef}
          name="photoFile"
          type="file"
          accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
          capture="environment"
          required
          disabled={uploading}
          onChange={(event) => {
            uploadKey.current = null;
            uploadedPhotoId.current = null;
            const file = event.currentTarget.files?.[0];
            const issue = file ? validateImageUpload(file, "job-photo") : null;
            setSelectedFile(issue ? null : file || null);
            setError(
              issue === "size"
                ? "Choose a photo up to 12 MB."
                : issue
                  ? "Choose a non-empty JPG, PNG, WebP, HEIC, or HEIF photo."
                  : null,
            );
            if (issue) event.currentTarget.value = "";
            setSuccess(null);
          }}
        />
      </label>
      <p className="muted photo-upload-hint">
        JPG, PNG, WebP, HEIC, HEIF · Up to 12 MB
      </p>

      <label>
        Caption (optional)
        <input
          value={caption}
          onChange={(event) => setCaption(event.target.value)}
          maxLength={200}
          placeholder="Before cleanup - front yard"
          disabled={uploading}
        />
      </label>

      <button
        className="btn primary"
        type="button"
        disabled={uploading || !selectedFile}
        onClick={() => {
          if (!selectedFile) return;
          void handleUpload(selectedFile);
        }}
      >
        {uploading ? phase || "Uploading..." : "Upload Photo"}
      </button>

      {uploading ? (
        <p className="form-status" role="status">
          {phase}
        </p>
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
