/** Fade only the viewport fringe; readable cards don't move under the pointer. */
export function workspaceEdgeOpacity(
  top: number,
  bottom: number,
  viewportTop: number,
  viewportHeight: number,
): string {
  const depth = Math.min(bottom - viewportTop, viewportTop + viewportHeight - top);
  if (depth <= 0 || viewportHeight <= 0) return "0";
  // Very small cards can reach full opacity too. Keep readable content visible
  // when it first enters, and let the material settle in as the user scrolls.
  const distance = Math.min(72, Math.max(28, viewportHeight * 0.105), Math.max(1, bottom - top));
  const t = Math.min(1, depth / distance);
  return (0.58 + 0.42 * t * t * (3 - 2 * t)).toFixed(3);
}
