const maxUpload = 4 * 1024 * 1024;

export function isScanPhoto(file: File) {
  return (
    file.size > 0 &&
    file.size <= 25 * 1024 * 1024 &&
    (/^image\/(jpeg|png|webp|heic|heif)$/i.test(file.type) ||
      (!file.type && /\.(jpe?g|png|webp|heic|heif)$/i.test(file.name)))
  );
}

// Decode once, respect orientation, flatten transparency and remove EXIF before upload.
async function photoCanvas(file: File, maxSide: number) {
  if (!isScanPhoto(file)) throw new Error("Invalid photo");
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const longest = Math.max(image.naturalWidth, image.naturalHeight);
    if (!longest) throw new Error("Cannot decode photo");
    const scale = Math.min(1, maxSide / longest);
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Cannot resize photo");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    return { canvas, ctx };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function prepareScanPhoto(file: File): Promise<File> {
  const { canvas } = await photoCanvas(file, 2560);
  for (const quality of [0.9, 0.78, 0.64]) {
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", quality),
    );
    if (blob && blob.size <= maxUpload) {
      return new File([blob], "field-notes.jpg", { type: "image/jpeg" });
    }
  }
  throw new Error("Cannot resize photo");
}

export async function readPrintedPhoto(file: File, signal: AbortSignal) {
  signal.throwIfAborted();
  const { canvas, ctx } = await photoCanvas(file, 2048);
  signal.throwIfAborted();
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const worker = new Worker("/scan/reader.js", { type: "module" });
  let stop: () => void = () => {};
  try {
    const text = await new Promise<string>((resolve, reject) => {
      const failed = () => reject(new Error("Reader unavailable"));
      stop = () => reject(signal.reason);
      signal.addEventListener("abort", stop, { once: true });
      worker.onmessage = ({ data }) =>
        typeof data?.text === "string" ? resolve(data.text.trim()) : failed();
      worker.onerror = failed;
      worker.onmessageerror = failed;
      worker.postMessage(pixels, [pixels.data.buffer]);
    });
    return text.slice(0, 8000);
  } finally {
    signal.removeEventListener("abort", stop);
    worker.terminate();
  }
}
