export interface MercadoPagoEnv {
  MP_ACCESS_TOKEN?: string;
}

export interface MercadoPagoPreference {
  id?: string;
  init_point?: string;
  external_reference?: string;
  expiration_date_to?: string;
  preference_expired?: boolean;
  [key: string]: unknown;
}

export interface MercadoPagoPayment {
  id?: string | number;
  status?: string;
  status_detail?: string;
  external_reference?: string;
  currency_id?: string;
  transaction_amount?: string | number;
  preference_id?: string;
  date_approved?: string | null;
  [key: string]: unknown;
}

interface MercadoPagoError {
  message?: string;
  error?: string;
  cause?: Array<{ description?: string; code?: string }>;
}

interface PreferenceSearchResponse {
  elements?: MercadoPagoPreference[];
}

interface PaymentSearchResponse {
  results?: MercadoPagoPayment[];
}

interface MercadoPagoCurrentUser {
  id?: number | string;
}

let cachedCollectorId: string | null = null;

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
    headers,
    signal: init.signal ?? AbortSignal.timeout(10_000)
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

function returnUrl(base: string, result: "success" | "failure" | "pending", paymentIntentId: string): string {
  const url = new URL(base);
  url.searchParams.set("mp_payment", result);
  // Mercado Pago appends its own payment_id to back_urls; use a private parameter name.
  url.searchParams.set("sa_payment_intent", paymentIntentId);
  return url.toString();
}

export async function createMercadoPagoPreference(
  env: MercadoPagoEnv,
  input: {
    paymentIntentId: string;
    externalReference: string;
    returnBaseUrl: string;
    expiresAt: string;
  }
): Promise<MercadoPagoPreference> {
  const body = {
    items: [{
      id: "salas-argentina-inscripcion",
      title: "Inscripción Salas Argentina - Free Fire SOLO",
      description: "Inscripción individual a una sala privada de hasta 48 jugadores.",
      quantity: 1,
      currency_id: "ARS",
      unit_price: 1400
    }],
    external_reference: input.externalReference,
    expires: true,
    expiration_date_from: new Date().toISOString(),
    expiration_date_to: input.expiresAt,
    back_urls: {
      success: returnUrl(input.returnBaseUrl, "success", input.paymentIntentId),
      failure: returnUrl(input.returnBaseUrl, "failure", input.paymentIntentId),
      pending: returnUrl(input.returnBaseUrl, "pending", input.paymentIntentId)
    },
    auto_return: "approved"
  };

  return mercadoPagoRequest<MercadoPagoPreference>(env, "/checkout/preferences", {
    method: "POST",
    body: JSON.stringify(body)
  });
}

export async function getMercadoPagoPreference(
  env: MercadoPagoEnv,
  preferenceId: string
): Promise<MercadoPagoPreference> {
  return mercadoPagoRequest<MercadoPagoPreference>(
    env,
    "/checkout/preferences/" + encodeURIComponent(preferenceId),
    { method: "GET" }
  );
}

export async function searchMercadoPagoPreferences(
  env: MercadoPagoEnv,
  externalReference: string
): Promise<MercadoPagoPreference[]> {
  const params = new URLSearchParams({
    external_reference: externalReference,
    limit: "10",
    offset: "0"
  });
  const result = await mercadoPagoRequest<PreferenceSearchResponse>(
    env,
    "/checkout/preferences/search?" + params.toString(),
    { method: "GET" }
  );
  return result.elements ?? [];
}

export async function getMercadoPagoPayment(
  env: MercadoPagoEnv,
  paymentId: string
): Promise<MercadoPagoPayment> {
  return mercadoPagoRequest<MercadoPagoPayment>(
    env,
    "/v1/payments/" + encodeURIComponent(paymentId),
    { method: "GET" }
  );
}

export async function getMercadoPagoCollectorId(env: MercadoPagoEnv): Promise<string> {
  if (cachedCollectorId) return cachedCollectorId;
  const user = await mercadoPagoRequest<MercadoPagoCurrentUser>(env, "/users/me", { method: "GET" });
  if (user.id === undefined || !/^\d+$/.test(String(user.id))) {
    throw new Error("MERCADOPAGO_COLLECTOR_ID_UNAVAILABLE");
  }
  cachedCollectorId = String(user.id);
  return cachedCollectorId;
}

export async function searchMercadoPagoPayments(
  env: MercadoPagoEnv,
  externalReference: string,
  collectorId: string
): Promise<MercadoPagoPayment[]> {
  const params = new URLSearchParams({
    external_reference: externalReference,
    "collector.id": collectorId,
    sort: "date_created",
    criteria: "desc",
    range: "date_created",
    begin_date: "NOW-3MONTHS",
    end_date: "NOW",
    limit: "10",
    offset: "0"
  });
  const result = await mercadoPagoRequest<PaymentSearchResponse>(
    env,
    "/v1/payments/search?" + params.toString(),
    { method: "GET" }
  );
  return result.results ?? [];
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
