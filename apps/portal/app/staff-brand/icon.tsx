import { ImageResponse } from "next/og";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

export const runtime = "nodejs";
export const size = { width: 64, height: 64 };
export const contentType = "image/png";
export const alt = "TieGui Solutions";

export default async function Icon() {
  const artwork = await readFile(join(process.cwd(), "public/brand/tiegui-logo.png"));
  return new ImageResponse(
    <div style={{ display: "flex", width: "100%", height: "100%", position: "relative", overflow: "hidden", borderRadius: 14, background: "#001b14" }}>
      {/* The original website artwork is framed exactly like the app mark. */}
      <img alt="" src={`data:image/png;base64,${artwork.toString("base64")}`} width={192} height={128} style={{ position: "absolute", left: -64, top: -10 }} />
    </div>,
    size,
  );
}
