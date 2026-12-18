export interface MercadoPagoEnv {
  MP_ACCESS_TOKEN?: string;
}

export interface MercadoPagoOrder {
  id?: string;
  status?: string;
  status_detail?: string;
  external_reference?: string;
  total_amount?: string | number;
  currency?: string;
  checkout_url?: string;
  expiration_time?: string;
  [key: string]: unknown;
}

interface MercadoPagoError {
  message?: string;
  error?: string;
  cause?: Array<{ description?: string; code?: string }>;
}

async function mercadoPagoRequest<T>(
  env: MercadoPagoEnv,
  path: string,
  init: RequestInit = {}
): Promise<T> {
  if (!env.MP_ACCESS_TOKEN) {
    throw new Error("MERCADOPAGO_NOT_CONFIGURED");
  }

  const headers = new Headers(init.headers);
  headers.set("Authorization", "Bearer " + env.MP_ACCESS_TOKEN);
  headers.set("Content-Type", "application/json");
  headers.set("Accept", "application/json");

  const response = await fetch("https://api.mercadopago.com" + path, {
    ...init,
    headers
  });

  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const error = payload as MercadoPagoError | null;
    const detail = error?.cause?.map(item => item.description ?? item.code).filter(Boolean).join("; ");
    console.error("Mercado Pago API error", response.status, error?.error, detail ?? error?.message);
    throw new Error("MERCADOPAGO_REQUEST_FAILED");
  }

  return payload as T;
}

export async function createMercadoPagoOrder(
  env: MercadoPagoEnv,
  input: {
    paymentIntentId: string;
    externalReference: string;
    returnBaseUrl: string;
  }
): Promise<MercadoPagoOrder> {
  const makeReturnUrl = (result: "success" | "failure" | "pending"): string => {
    const url = new URL(input.returnBaseUrl);
    url.searchParams.set("mp_payment", result);
    url.searchParams.set("payment_id", input.paymentIntentId);
    return url.toString();
  };

  const body = {
    type: "online",
    processing_mode: "manual",
    capture_mode: "automatic_async",
    total_amount: "1400.00",
    external_reference: input.externalReference,
    description: "Inscripción a sala privada Free Fire - Salas Argentina",
    expiration_time: "PT15M",
    config: {
      online: {
        success_url: makeReturnUrl("success"),
        failure_url: makeReturnUrl("failure"),
        pending_url: makeReturnUrl("pending"),
        auto_return: "approved"
      }
    }
  };

  return mercadoPagoRequest<MercadoPagoOrder>(env, "/v1/orders", {
    method: "POST",
    headers: {
      "X-Idempotency-Key": input.paymentIntentId
    },
    body: JSON.stringify(body)
  });
}

export async function getMercadoPagoOrder(
  env: MercadoPagoEnv,
  orderId: string
): Promise<MercadoPagoOrder> {
  return mercadoPagoRequest<MercadoPagoOrder>(
    env,
    "/v1/orders/" + encodeURIComponent(orderId),
    { method: "GET" }
  );
}

export async function verifyMercadoPagoWebhookSignature(
  signatureHeader: string | null,
  requestId: string | null,
  dataId: string | null,
  secret: string | undefined
): Promise<boolean> {
  if (!signatureHeader || !requestId || !dataId || !secret) return false;

  const fields = new Map<string, string>();
  for (const part of signatureHeader.split(",")) {
    const separator = part.indexOf("=");
    if (separator < 0) continue;
    fields.set(part.slice(0, separator).trim(), part.slice(separator + 1).trim());
  }

  const timestamp = fields.get("ts");
  const receivedSignature = fields.get("v1")?.toLowerCase();
  if (!timestamp || !receivedSignature || !/^[a-f0-9]{64}$/.test(receivedSignature)) return false;

  const manifest = "id:" + dataId.toLowerCase() + ";request-id:" + requestId + ";ts:" + timestamp + ";";
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const digest = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(manifest));
  const expectedSignature = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");

  let difference = expectedSignature.length ^ receivedSignature.length;
  for (let index = 0; index < expectedSignature.length; index += 1) {
    difference |= expectedSignature.charCodeAt(index) ^ (receivedSignature.charCodeAt(index) || 0);
  }
  return difference === 0;
}
