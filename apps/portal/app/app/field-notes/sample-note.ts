// Generate a page, not scan results. The reader receives pixels just like a phone upload.
export async function sampleNote() {
  const page = document.createElement("canvas");
  page.width = 1450;
  page.height = 930;
  const ctx = page.getContext("2d");
  if (!ctx) throw new Error("Canvas unavailable");
  ctx.fillStyle = "#fffef8";
  ctx.fillRect(0, 0, page.width, page.height);
  ctx.fillStyle = "#122833";
  ctx.font = "bold 55px Arial, sans-serif";
  ctx.fillText("Site visit   /   Kitchen addition", 80, 100);
  ctx.fillStyle = "#163649";
  ctx.font = "46px Arial, sans-serif";
  [
    "Customer: Elena Parker",
    "Project: Outdoor seating wall",
    "Quantity: 24 linear ft",
    "Unit price: $85.00",
    "Material: Charcoal concrete block",
    "Labor: Build the wall and install capstones",
    "Follow up: Confirm color before ordering",
  ].forEach((line, index) => ctx.fillText(line, 80, 212 + index * 97));
  const blob = await new Promise<Blob | null>((resolve) =>
    page.toBlob(resolve, "image/png"),
  );
  if (!blob) throw new Error("Page unavailable");
  return new File([blob], "seating-wall.png", { type: "image/png" });
}
