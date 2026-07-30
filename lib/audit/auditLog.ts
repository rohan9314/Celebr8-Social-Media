import { prisma } from "@/lib/db";

export type AuditSource = "system" | "slack" | "zoho" | "web" | "worker";

const SENSITIVE_KEYS = [
  "token",
  "refreshToken",
  "accessToken",
  "apiKey",
  "authorization",
  "secret",
  "password",
  "encryptedRefreshToken",
  "encryptedAccessToken",
];

function redact(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redact);
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEYS.some((s) => k.toLowerCase().includes(s.toLowerCase()))) {
        out[k] = "[REDACTED]";
      } else {
        out[k] = redact(v);
      }
    }
    return out;
  }
  return value;
}

export async function writeAuditEvent(input: {
  eventType: string;
  source: AuditSource;
  organizationId?: string;
  initiativeId?: string;
  contentBriefId?: string;
  contentVersionId?: string;
  actorUserId?: string;
  actorExternalId?: string;
  metadata?: Record<string, unknown>;
}) {
  return prisma.auditEvent.create({
    data: {
      eventType: input.eventType,
      source: input.source,
      organizationId: input.organizationId,
      initiativeId: input.initiativeId,
      contentBriefId: input.contentBriefId,
      contentVersionId: input.contentVersionId,
      actorUserId: input.actorUserId,
      actorExternalId: input.actorExternalId,
      metadataJson: JSON.stringify(redact(input.metadata ?? {})),
    },
  });
}

export async function listAuditEvents(initiativeId: string) {
  return prisma.auditEvent.findMany({
    where: { initiativeId },
    orderBy: { createdAt: "asc" },
  });
}
