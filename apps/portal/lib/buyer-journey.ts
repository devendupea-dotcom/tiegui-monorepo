import "server-only";
import {
  CopyObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { BuyerProjectStage, Prisma } from "@prisma/client";
import { AppApiError } from "@/lib/app-api-permissions";
import {
  createBuyerProjectShareToken,
  nextBuyerProjectStage,
} from "@/lib/buyer-projects";
import { normalizeEnvValue } from "@/lib/env";
import { isEmailDeliveryConfigured, sendEmail } from "@/lib/mailer";
import { prisma } from "@/lib/prisma";
import { isR2Configured, requireR2 } from "@/lib/r2";
import { getConfiguredBaseUrl } from "@/lib/urls";

const videoTypes = new Set(["video/mp4", "video/quicktime", "video/webm"]);
const maxVideoBytes = 100 * 1024 * 1024;
const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const contactEmail = /^[^\s@,]+@[^\s@,]+\.[^\s@,]+$/;

function endeavorStorage(orgId: string) {
  if (orgId !== normalizeEnvValue(process.env.ENDEAVOR_ORG_ID)) return null;
  const url = normalizeEnvValue(process.env.ENDEAVOR_SUPABASE_URL)?.replace(
    /\/$/,
    "",
  );
  const key = normalizeEnvValue(process.env.ENDEAVOR_SUPABASE_SERVICE_ROLE_KEY);
  const bucket = normalizeEnvValue(
    process.env.ENDEAVOR_SUPABASE_STORAGE_BUCKET,
  );
  return url && key && bucket
    ? { base: `${url}/storage/v1`, key, bucket }
    : null;
}

async function storageRequest(
  config: NonNullable<ReturnType<typeof endeavorStorage>>,
  path: string,
  body?: object,
) {
  const response = await fetch(`${config.base}${path}`, {
    method: body ? "POST" : "GET",
    headers: {
      apikey: config.key,
      Authorization: `Bearer ${config.key}`,
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
    cache: "no-store",
  });
  if (!response.ok)
    throw new AppApiError(
      "Private video storage is unavailable or the upload is incomplete.",
      503,
    );
  return response.json();
}

async function requirePrivateBucket(
  config: NonNullable<ReturnType<typeof endeavorStorage>>,
) {
  const data = await storageRequest(
    config,
    `/bucket/${encodeURIComponent(config.bucket)}`,
  );
  if (data.public !== false)
    throw new AppApiError(
      "Progress videos require a private storage bucket.",
      503,
    );
}

function storageObject(
  config: NonNullable<ReturnType<typeof endeavorStorage>>,
  key: string,
) {
  return [config.bucket, ...key.split("/")].map(encodeURIComponent).join("/");
}

export function parseJourneyInput(input: Record<string, unknown>) {
  if (
    typeof input.id !== "string" ||
    !uuid.test(input.id) ||
    typeof input.stage !== "string" ||
    !Object.values(BuyerProjectStage).includes(input.stage as BuyerProjectStage)
  )
    throw new AppApiError("Invalid project update.", 400);
  const text = typeof input.text === "string" ? input.text.trim() : "";
  if (!text || text.length > 2000)
    throw new AppApiError(
      "Enter a project update up to 2,000 characters.",
      400,
    );
  return { id: input.id, stage: input.stage as BuyerProjectStage, text };
}

function videoPath(project: { id: string; orgId: string }, id: string) {
  if (!uuid.test(id)) throw new AppApiError("Invalid video upload.", 400);
  return `buyer-journey/${project.orgId}/${project.id}/${id}`;
}

export async function createJourneyUpload(
  project: { id: string; orgId: string },
  input: Record<string, unknown>,
) {
  const key = videoPath(project, String(input.id));
  if (
    await prisma.buyerJourneyUpdate.findUnique({
      where: { id: String(input.id) },
      select: { id: true },
    })
  )
    throw new AppApiError("This update was already published.", 409);
  const type = String(input.type);
  const size = Number(input.size);
  if (
    !videoTypes.has(type) ||
    !Number.isSafeInteger(size) ||
    size < 1 ||
    size > maxVideoBytes
  )
    throw new AppApiError(
      "Choose an MP4, MOV, or WebM video up to 100 MB.",
      400,
    );
  const storage = endeavorStorage(project.orgId);
  if (storage) {
    await requirePrivateBucket(storage);
    const data = await storageRequest(
      storage,
      `/object/upload/sign/${storageObject(storage, `${key}/published`)}`,
      {},
    );
    if (
      typeof data.url !== "string" ||
      !data.url.startsWith("/object/upload/sign/")
    )
      throw new AppApiError("Video upload could not be prepared.", 503);
    return { putUrl: `${storage.base}${data.url}` };
  }
  if (!isR2Configured())
    throw new AppApiError(
      "Private video storage isn't configured for this workspace. You can still post a written update.",
      503,
    );
  const { r2, bucket } = requireR2();
  const putUrl = await getSignedUrl(
    r2,
    new PutObjectCommand({
      Bucket: bucket,
      Key: `${key}/upload`,
      ContentType: type,
      ContentLength: size,
    }),
    {
      expiresIn: 600,
      signableHeaders: new Set(["content-type", "content-length"]),
    },
  );
  return { putUrl };
}

export async function finalizeJourneyUpload(
  project: { id: string; orgId: string },
  id: string,
) {
  const key = videoPath(project, id);
  const storage = endeavorStorage(project.orgId);
  if (storage) {
    await requirePrivateBucket(storage);
    const videoKey = `${key}/published`;
    const info = await storageRequest(
      storage,
      `/object/info/${storageObject(storage, videoKey)}`,
    );
    const size = Number(info.size ?? info.metadata?.size);
    const type = info.contentType ?? info.metadata?.mimetype;
    if (
      !Number.isSafeInteger(size) ||
      size < 1 ||
      size > maxVideoBytes ||
      !videoTypes.has(type)
    )
      throw new AppApiError(
        "The uploaded video is empty, oversized, or unsupported.",
        400,
      );
    return { videoKey, videoType: String(type) };
  }
  const { r2, bucket } = requireR2();
  const uploaded = await r2
    .send(new HeadObjectCommand({ Bucket: bucket, Key: `${key}/upload` }))
    .catch(() => null);
  if (
    !uploaded?.ContentLength ||
    uploaded.ContentLength > maxVideoBytes ||
    !uploaded.ContentType ||
    !videoTypes.has(uploaded.ContentType) ||
    !uploaded.ETag
  )
    throw new AppApiError(
      "The video upload is missing or invalid. Upload it again.",
      400,
    );
  const videoKey = `${key}/published`;
  await r2.send(
    new CopyObjectCommand({
      Bucket: bucket,
      Key: videoKey,
      CopySource: `${bucket}/${key}/upload`,
      CopySourceIfMatch: uploaded.ETag,
      MetadataDirective: "REPLACE",
      ContentType: uploaded.ContentType,
      CacheControl: "private, no-store",
    }),
  );
  return { videoKey, videoType: uploaded.ContentType };
}

export async function journeyVideoUrl(
  project: { id: string; orgId: string },
  updateId: string,
) {
  const update = await prisma.buyerJourneyUpdate.findFirst({
    where: {
      id: updateId,
      buyerProjectId: project.id,
      kind: { in: ["STAFF", "ADVANCED"] },
    },
    select: { videoKey: true, videoType: true },
  });
  if (!update?.videoKey) throw new AppApiError("Video not found.", 404);
  const storage = endeavorStorage(project.orgId);
  if (storage) {
    await requirePrivateBucket(storage);
    const data = await storageRequest(
      storage,
      `/object/sign/${storageObject(storage, update.videoKey)}`,
      { expiresIn: 300 },
    );
    if (
      typeof data.signedURL !== "string" ||
      !data.signedURL.startsWith("/object/sign/")
    )
      throw new AppApiError("Video not available.", 503);
    return `${storage.base}${data.signedURL}`;
  }
  const { r2, bucket } = requireR2();
  return getSignedUrl(
    r2,
    new GetObjectCommand({
      Bucket: bucket,
      Key: update.videoKey,
      ResponseContentType: update.videoType || "video/mp4",
      ResponseCacheControl: "private, no-store",
    }),
    { expiresIn: 300 },
  );
}

export async function writeJourneyUpdate(input: {
  projectId: string;
  update: ReturnType<typeof parseJourneyInput>;
  author: string;
  kind: "BUYER" | "STAFF";
  advance?: boolean;
  reviewId?: string;
  video?: { videoKey: string; videoType: string };
}) {
  const { projectId, update, author } = input;
  const kind = input.advance ? "ADVANCED" : input.kind;
  return prisma
    .$transaction(async (tx) => {
      const existing = await tx.buyerJourneyUpdate.findUnique({
        where: { id: update.id },
      });
      if (existing) {
        if (
          existing.buyerProjectId !== projectId ||
          existing.kind !== kind ||
          existing.stage !== update.stage ||
          existing.text !== update.text
        )
          throw new AppApiError(
            "This request was already used. Start a new update.",
            409,
          );
        return { row: existing, created: false };
      }
      const project = await tx.buyerProject.findUniqueOrThrow({
        where: { id: projectId },
      });
      if (input.advance) {
        const next = nextBuyerProjectStage(project.currentStage);
        const result = await tx.buyerProject.updateMany({
          where: {
            id: projectId,
            currentStage: update.stage,
            journeyCompletedAt: null,
          },
          data: next
            ? { currentStage: next }
            : { journeyCompletedAt: new Date() },
        });
        if (!result.count)
          throw new AppApiError(
            "The current step changed. Refresh the project before advancing it.",
            409,
          );
      }
      if (input.reviewId) {
        const reviewed = await tx.buyerJourneyUpdate.updateMany({
          where: {
            id: input.reviewId,
            buyerProjectId: projectId,
            kind: "BUYER",
            reviewedAt: null,
          },
          data: { reviewedBy: author, reviewedAt: new Date() },
        });
        if (!reviewed.count)
          throw new AppApiError("This buyer update is no longer pending.", 409);
      }
      const row = await tx.buyerJourneyUpdate.create({
        data: {
          ...update,
          buyerProjectId: projectId,
          author,
          kind,
          ...input.video,
          emailState: "PENDING",
        },
      });
      return { row, created: true };
    })
    .catch((error: unknown) => {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      )
        throw new AppApiError(
          "This update is already being saved. Refresh the project.",
          409,
        );
      throw error;
    });
}

export async function journeyOwnerEmails(orgId: string) {
  const owners = await prisma.organizationMembership.findMany({
    where: {
      organizationId: orgId,
      status: "ACTIVE",
      role: { in: ["OWNER", "ADMIN"] },
    },
    select: { user: { select: { email: true } } },
  });
  return [
    ...new Set(
      owners
        .map(({ user }) => user.email.trim().toLowerCase())
        .filter((email) => contactEmail.test(email)),
    ),
  ].sort();
}

export async function notifyJourneyUpdate(
  project: {
    id: string;
    orgId: string;
    email: string | null;
    org: { name: string };
  },
  update: { id: string; kind: string },
  actorId?: string,
) {
  const claimed = await prisma.buyerJourneyUpdate.updateMany({
    where: { id: update.id, buyerProjectId: project.id, emailState: "PENDING" },
    data: { emailState: "SENDING" },
  });
  if (!claimed.count) return;
  let emailState = "NOT_AVAILABLE";
  try {
    const baseUrl = getConfiguredBaseUrl();
    const recipients =
      update.kind === "BUYER"
        ? await journeyOwnerEmails(project.orgId)
        : project.email && contactEmail.test(project.email)
          ? [project.email]
          : [];
    if (baseUrl && recipients.length && isEmailDeliveryConfigured()) {
      let href = `${baseUrl}/app/builder/projects/${project.id}?orgId=${encodeURIComponent(project.orgId)}`;
      const buyerReported = update.kind === "BUYER";
      if (!buyerReported) {
        const { token, tokenHash } = createBuyerProjectShareToken();
        await prisma.buyerProjectShareLink.create({
          data: {
            orgId: project.orgId,
            buyerProjectId: project.id,
            tokenHash,
            createdByUserId: actorId,
            expiresAt: new Date(Date.now() + 30 * 86400 * 1000),
          },
        });
        href = `${baseUrl}/buyer-project/${token}`;
      }
      await sendEmail({
        to: recipients.join(","),
        subject: buyerReported
          ? "A homebuyer posted a milestone update"
          : `A project update from ${project.org.name}`,
        text: buyerReported
          ? `A buyer update is ready for staff review. Open the project: ${href}`
          : `Your builder posted an update. Open your private project room: ${href}\nThis link expires in 30 days.`,
        idempotencyKey: `buyer-journey/${update.id}`,
      });
      emailState = "SENT";
    }
  } catch {
    emailState = "FAILED";
  }
  await prisma.buyerJourneyUpdate.update({
    where: { id: update.id },
    data: { emailState },
  });
  return emailState;
}
