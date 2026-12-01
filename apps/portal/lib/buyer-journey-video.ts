import "server-only";
import type { Prisma } from "@prisma/client";
import { AppApiError } from "@/lib/app-api-permissions";
import { normalizeEnvValue } from "@/lib/env";
import { prisma } from "@/lib/prisma";

export const privateVideoPartSize = 1024 * 1024;
const maxVideoSize = 12 * privateVideoPartSize;
const workspaceLimit = 128 * privateVideoPartSize;
const formats = new Set(["video/mp4", "video/quicktime", "video/webm"]);
const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const validId = (value: unknown): value is string =>
  typeof value === "string" && uuid.test(value);

export function useDatabaseJourneyVideo(orgId: string) {
  return orgId === normalizeEnvValue(process.env.ENDEAVOR_ORG_ID);
}

export async function preparePrivateJourneyVideo(
  project: { id: string; orgId: string },
  input: Record<string, unknown>,
) {
  const { id, type, size } = input;
  if (
    !validId(id) ||
    typeof type !== "string" ||
    !formats.has(type) ||
    typeof size !== "number" ||
    !Number.isSafeInteger(size) ||
    size < 1 ||
    size > maxVideoSize
  )
    throw new AppApiError("Choose an MP4, MOV, or WebM clip up to 12 MB.", 400);
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext(${`journey-video:${project.orgId}`})::bigint)`;
    await tx.$executeRaw`DELETE FROM "BuyerJourneyVideo" v USING "BuyerProject" p
      WHERE v."buyerProjectId" = p.id AND p."orgId" = ${project.orgId}
        AND v."createdAt" < NOW() - INTERVAL '24 hours'
        AND NOT EXISTS (SELECT 1 FROM "BuyerJourneyUpdate" e WHERE e.id = v.id AND e."buyerProjectId" = p.id)
        AND NOT EXISTS (SELECT 1 FROM "BuyerJourneyUpdate" e WHERE e."videoKey" = ('db:' || v.id))`;
    const existing = await tx.buyerJourneyVideo.findUnique({ where: { id } });
    if (existing) {
      if (
        existing.buyerProjectId !== project.id ||
        existing.size !== size ||
        existing.contentType !== type
      )
        throw new AppApiError(
          "This upload doesn't match the earlier file. Select it again.",
          409,
        );
    } else {
      const registered = await tx.buyerJourneyUpdate.findUnique({
        where: { id },
        select: { id: true },
      });
      if (registered)
        throw new AppApiError("This update was already published.", 409);
      const reserved = await tx.buyerJourneyVideo.aggregate({
        where: { buyerProject: { orgId: project.orgId } },
        _sum: { size: true },
      });
      if ((reserved._sum.size || 0) + size > workspaceLimit)
        throw new AppApiError(
          "Private clip storage for this workspace is full. Contact TieGui before adding more clips.",
          409,
        );
      await tx.buyerJourneyVideo.create({
        data: { id, buyerProjectId: project.id, contentType: type, size },
      });
    }
    return { mode: "chunks", chunkSize: privateVideoPartSize };
  });
}

async function lockVideo(
  tx: Prisma.TransactionClient,
  id: string,
  projectId: string,
) {
  const rows = await tx.$queryRaw<
    { id: string }[]
  >`SELECT id FROM "BuyerJourneyVideo" WHERE id=${id} AND "buyerProjectId"=${projectId} FOR UPDATE`;
  if (!rows.length) throw new AppApiError("Private upload not found.", 404);
  return tx.buyerJourneyVideo.findUniqueOrThrow({ where: { id } });
}

function hasVideoHeader(type: string, data: Buffer) {
  if (type === "video/webm")
    return data.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]));
  const atom = data.toString("ascii", 4, 8);
  return (
    atom === "ftyp" ||
    (type === "video/quicktime" &&
      ["wide", "moov", "mdat", "free"].includes(atom))
  );
}

export async function savePrivateJourneyVideoPart(
  projectId: string,
  id: string | null,
  partValue: string | null,
  bytes: Buffer,
) {
  const part = partValue === null ? NaN : Number(partValue);
  if (!validId(id) || !Number.isSafeInteger(part) || part < 0 || part >= 12)
    throw new AppApiError("Invalid video part.", 400);
  await prisma.$transaction(async (tx) => {
    const video = await lockVideo(tx, id, projectId);
    const remaining = video.size - part * privateVideoPartSize;
    if (
      remaining <= 0 ||
      bytes.length !== Math.min(privateVideoPartSize, remaining) ||
      (part === 0 && !hasVideoHeader(video.contentType, bytes))
    )
      throw new AppApiError(
        "The video part has the wrong length or format.",
        400,
      );
    if (video.sealedAt) {
      const stored = await tx.buyerJourneyVideoChunk.findUnique({
        where: { videoId_part: { videoId: id, part } },
      });
      if (stored?.data.equals(bytes)) return;
      throw new AppApiError(
        "This clip is already published and can't be changed.",
        409,
      );
    }
    await tx.buyerJourneyVideoChunk.upsert({
      where: { videoId_part: { videoId: id, part } },
      create: { videoId: id, part, data: bytes },
      update: { data: bytes },
    });
  });
}

export async function sealPrivateJourneyVideo(projectId: string, id: string) {
  return prisma.$transaction(async (tx) => {
    const video = await lockVideo(tx, id, projectId);
    if (!video.sealedAt) {
      const parts = await tx.buyerJourneyVideoChunk.count({
        where: { videoId: id },
      });
      if (parts !== Math.ceil(video.size / privateVideoPartSize))
        throw new AppApiError(
          "The video upload isn't complete. Try again.",
          400,
        );
      await tx.buyerJourneyVideo.update({
        where: { id },
        data: { sealedAt: new Date() },
      });
    }
    return { videoKey: `db:${id}`, videoType: video.contentType };
  });
}

export function parsePrivateVideoRange(value: string | null, size: number) {
  if (!value) return { start: 0, end: size - 1, partial: false };
  const match = /^bytes=(\d*)-(\d*)$/i.exec(value.trim());
  if (!match || (!match[1] && !match[2])) return null;
  let start: number;
  let end: number;
  if (!match[1]) {
    const suffix = Number(match[2]);
    if (!Number.isSafeInteger(suffix) || suffix < 1) return null;
    start = Math.max(0, size - suffix);
    end = size - 1;
  } else {
    start = Number(match[1]);
    const requestedEnd = match[2] ? Number(match[2]) : size - 1;
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(requestedEnd))
      return null;
    end = Math.min(size - 1, requestedEnd);
  }
  return start >= size || end < start ? null : { start, end, partial: true };
}

export async function privateJourneyVideoResponse(
  projectId: string,
  updateId: string,
  range: string | null,
  head = false,
) {
  if (!validId(updateId)) return null;
  const record = await prisma.buyerJourneyUpdate.findFirst({
    where: {
      id: updateId,
      buyerProjectId: projectId,
      videoKey: `db:${updateId}`,
      kind: { in: ["STAFF", "ADVANCED"] },
    },
    select: { id: true },
  });
  if (!record) return null;
  const video = await prisma.buyerJourneyVideo.findFirst({
    where: { id: updateId, buyerProjectId: projectId, sealedAt: { not: null } },
    select: { size: true, contentType: true },
  });
  if (!video) throw new AppApiError("Video not found.", 404);
  const headers = new Headers({
    "Accept-Ranges": "bytes",
    "Cache-Control": "private, no-store",
    "Referrer-Policy": "no-referrer",
    "Content-Type": video.contentType,
    "X-Content-Type-Options": "nosniff",
  });
  const bounds = parsePrivateVideoRange(range, video.size);
  if (!bounds) {
    headers.set("Content-Range", `bytes */${video.size}`);
    return new Response(null, { status: 416, headers });
  }
  headers.set("Content-Length", String(bounds.end - bounds.start + 1));
  if (bounds.partial)
    headers.set(
      "Content-Range",
      `bytes ${bounds.start}-${bounds.end}/${video.size}`,
    );
  let position = bounds.start;
  const stream = head
    ? null
    : new ReadableStream<Uint8Array>({
        async pull(controller) {
          if (position > bounds.end) {
            controller.close();
            return;
          }
          const part = Math.floor(position / privateVideoPartSize);
          const chunk = await prisma.buyerJourneyVideoChunk.findUniqueOrThrow({
            where: { videoId_part: { videoId: updateId, part } },
            select: { data: true },
          });
          const offset = position % privateVideoPartSize;
          const data = chunk.data.subarray(
            offset,
            offset + bounds.end - position + 1,
          );
          if (!data.length)
            throw new Error("Private video part couldn't be read.");
          position += data.length;
          controller.enqueue(new Uint8Array(data));
        },
      });
  return new Response(stream, { status: bounds.partial ? 206 : 200, headers });
}
