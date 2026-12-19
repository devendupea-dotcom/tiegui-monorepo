import { renderTieGuiIcon } from "../../_components/tiegui-icon";

export const dynamic = "force-static";
export const dynamicParams = false;

const sizes = [180, 192, 512];

export function generateStaticParams() {
  return sizes.map((pixels) => ({ file: `${pixels}.png` }));
}

export async function GET(_request: Request, { params }: { params: Promise<{ file: string }> }) {
  const { file } = await params;
  const pixels = sizes.find((size) => file === `${size}.png`);
  if (!pixels) return new Response(null, { status: 404 });
  return renderTieGuiIcon(pixels);
}
