const maxDirectPhotoBytes = 3 * 1024 * 1024;

export async function fitPhotoForDirectUpload(file: File) {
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
