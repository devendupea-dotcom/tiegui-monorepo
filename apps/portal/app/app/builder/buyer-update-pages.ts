import type { Prisma } from "@prisma/client";
import { unreadBuyerUpdate } from "./dealer-queues";

export const buyerUpdatePageSize = 20;

export function getBuyerUpdateView(value: unknown): "all" | "review" {
  return value === "review" ? "review" : "all";
}

export function getBuyerUpdateWhere(
  projectId: string,
  view: ReturnType<typeof getBuyerUpdateView>,
): Prisma.BuyerJourneyUpdateWhereInput {
  return { buyerProjectId: projectId, ...(view === "review" ? unreadBuyerUpdate : {}) };
}

export function getBuyerUpdatePage(value: unknown, total: number) {
  const max = Math.max(1, Math.ceil(total / buyerUpdatePageSize));
  const requested = typeof value === "string" && /^[1-9]\d{0,8}$/.test(value) ? Number(value) : 1;
  const page = Math.min(requested, max);
  const skip = (page - 1) * buyerUpdatePageSize;
  return {
    page,
    max,
    skip,
    from: total === 0 ? 0 : skip + 1,
    through: Math.min(skip + buyerUpdatePageSize, total),
  };
}
