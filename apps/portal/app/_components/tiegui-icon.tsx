import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";

export async function renderTieGuiIcon(pixels: number, borderRadius = 0) {
  const artwork = await readFile(join(process.cwd(), "public/brand/tiegui-logo.png"));
  // Scale the original 64px favicon crop. Home-screen icons keep a full, opaque square.
  return new ImageResponse(
    <div style={{ display: "flex", width: "100%", height: "100%", position: "relative", overflow: "hidden", borderRadius, background: "#001b14" }}>
      <img
        alt=""
        src={`data:image/png;base64,${artwork.toString("base64")}`}
        width={pixels * 3}
        height={pixels * 2}
        style={{ position: "absolute", left: -pixels, top: -10 * pixels / 64 }}
      />
    </div>,
    { width: pixels, height: pixels },
  );
}
