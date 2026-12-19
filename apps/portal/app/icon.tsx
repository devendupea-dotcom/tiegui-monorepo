import { renderTieGuiIcon } from "./_components/tiegui-icon";

export const runtime = "nodejs";
export const size = { width: 64, height: 64 };
export const contentType = "image/png";
export const alt = "TieGui Solutions";

export default async function Icon() {
  return renderTieGuiIcon(size.width, 14);
}
