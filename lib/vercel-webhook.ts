import { createHmac, timingSafeEqual } from "node:crypto";

const ETATS_PAR_EVENEMENT: Record<string, "queued" | "ready" | "error"> = {
  "deployment.created": "queued",
  "deployment.ready": "ready",
  "deployment.succeeded": "ready",
  "deployment.error": "error",
  "deployment.canceled": "error",
};

export type EvenementDeploiementVercel = {
  event_id: string;
  event_type: string;
  project_id: string;
  deployment_id: string;
  status: "queued" | "ready" | "error";
  target: string | null;
  created_at: string;
};

export function verifierSignatureWebhookVercel(
  secret: string,
  rawBody: Uint8Array,
  signature: string | null,
): boolean {
  if (
    Buffer.byteLength(secret) < 32 ||
    !signature ||
    !/^[0-9a-f]{40}$/i.test(signature)
  ) return false;

  const attendue = createHmac("sha1", secret).update(rawBody).digest();
  const recue = Buffer.from(signature, "hex");
  return recue.length === attendue.length && timingSafeEqual(attendue, recue);
}

export function normaliserEvenementDeploiementVercel(
  value: unknown,
): { type: "ignore" } | { type: "invalid" } | { type: "deployment"; event: EvenementDeploiementVercel } {
  if (!value || typeof value !== "object" || Array.isArray(value)) return { type: "invalid" };

  const webhook = value as {
    id?: unknown;
    type?: unknown;
    createdAt?: unknown;
    payload?: {
      project?: { id?: unknown } | null;
      deployment?: { id?: unknown; target?: unknown } | null;
    } | null;
  };
  if (
    typeof webhook.type !== "string" ||
    !Object.hasOwn(ETATS_PAR_EVENEMENT, webhook.type)
  ) {
    return { type: "ignore" };
  }

  const projectId = webhook.payload?.project?.id;
  const deploymentId = webhook.payload?.deployment?.id;
  if (
    typeof webhook.id !== "string" ||
    !/^[A-Za-z0-9_.:-]{1,200}$/.test(webhook.id) ||
    typeof projectId !== "string" ||
    !/^[A-Za-z0-9_.:-]{1,200}$/.test(projectId) ||
    typeof deploymentId !== "string" ||
    !/^[A-Za-z0-9_.:-]{1,200}$/.test(deploymentId) ||
    typeof webhook.createdAt !== "number" ||
    !Number.isSafeInteger(webhook.createdAt) ||
    webhook.createdAt < 0 ||
    !Number.isFinite(new Date(webhook.createdAt).getTime())
  ) return { type: "invalid" };

  const target = webhook.payload?.deployment?.target;
  if (
    target !== undefined &&
    target !== null &&
    (typeof target !== "string" || target.length > 40)
  ) {
    return { type: "invalid" };
  }

  return {
    type: "deployment",
    event: {
      event_id: webhook.id,
      event_type: webhook.type,
      project_id: projectId,
      deployment_id: deploymentId,
      status: ETATS_PAR_EVENEMENT[webhook.type],
      target: typeof target === "string" ? target : null,
      created_at: new Date(webhook.createdAt).toISOString(),
    },
  };
}
