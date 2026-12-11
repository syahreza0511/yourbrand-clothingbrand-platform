import type { AuthError, User } from "@supabase/supabase-js";
import { createSupabaseServer } from "./supabase/server";

type Database = Awaited<ReturnType<typeof createSupabaseServer>>;
type Fields = Record<string, unknown>;
type Details = [status: number, message: string];

const privateHeaders = { "Cache-Control": "private, no-store" };
const uuidPattern = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const rpcErrors: Record<string, Details> = {
  AUTH_REQUIRED: [401, "Sign in to continue."],
  FORBIDDEN: [403, "This action requires an authorized operator."],
  INVALID_INPUT: [400, "Review the supplied information."],
  EMPTY_CART: [409, "Add an item before checking out."],
  ORDER_NOT_FOUND: [404, "Order not found."],
  QUOTE_NOT_FOUND: [404, "Checkout quote not found."],
  QUOTE_EXPIRED: [409, "This quote expired. Review a new quote before checking out."],
  CART_CHANGED: [409, "The cart changed. Review a new quote before checking out."],
  PRICE_CHANGED: [409, "The price changed. Review a new quote before checking out."],
  INSUFFICIENT_STOCK: [409, "There is not enough stock. Review your cart."],
  PAYMENT_CLOSED: [409, "This order can no longer accept this payment outcome."],
  PAYMENT_ATTEMPT_CHANGED: [409, "This payment attempt changed. Refresh the order and try again."],
  IDEMPOTENCY_CONFLICT: [409, "The request key belongs to a different operation."],
  PRODUCT_NOT_FOUND: [404, "Product variant not found."],
};
const authErrors: Record<string, Details> = {
  invalid_credentials: [401, "Check your email address and password."],
  email_not_confirmed: [403, "Confirm your email address before signing in."],
  weak_password: [400, "Choose a stronger password."],
  validation_failed: [400, "Review the supplied account details."],
  email_address_invalid: [400, "Enter a valid email address."],
  email_address_not_authorized: [503, "Email delivery is restricted in this deployment."],
  over_email_send_rate_limit: [429, "Wait before requesting another confirmation email."],
  over_request_rate_limit: [429, "Too many requests. Try again shortly."],
  signup_disabled: [403, "Account registration is unavailable."],
  anonymous_provider_disabled: [403, "Demo sign-in is unavailable."],
};

class StoreFailure extends Error {
  constructor(readonly status: number, readonly code: string, message: string) {
    super(message);
  }
}

function fail(status: number, code: string, message: string): never {
  throw new StoreFailure(status, code, message);
}

function json(value: unknown, status = 200) {
  return Response.json(value, { status, headers: privateHeaders });
}

function permittedOrigins(request: Request) {
  const names = [process.env.VERCEL_URL, process.env.VERCEL_PROJECT_PRODUCTION_URL];
  const urls = [process.env.YOURBRAND_SITE_URL, ...names.filter(Boolean).map(name => `https://${name}`)];
  const current = new URL(request.url);
  if (["localhost", "127.0.0.1", "[::1]"].includes(current.hostname)) urls.push(current.origin);
  return urls.flatMap(value => value ? [new URL(value).origin] : []);
}

function checkOrigin(request: Request) {
  const origin = request.headers.get("origin");
  const allowed = [new URL(request.url).origin, ...permittedOrigins(request)];
  if (request.headers.get("sec-fetch-site") === "cross-site" || (origin && !allowed.includes(origin))) {
    fail(403, "INVALID_ORIGIN", "This request must come from the storefront.");
  }
}

function confirmationURL(request: Request) {
  const allowed = permittedOrigins(request);
  const current = new URL(request.url).origin;
  const origin = allowed.includes(current) ? current : allowed[0];
  return origin ? new URL("/api/store/auth/confirm", origin).toString() : undefined;
}

async function fields(request: Request): Promise<Fields> {
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get("content-type") ?? "")) {
    fail(415, "JSON_REQUIRED", "Send this request as JSON.");
  }

  const reader = request.body?.getReader();
  if (!reader) fail(400, "INVALID_INPUT", "Send a JSON object.");
  let size = 0;
  let text = "";
  const decoder = new TextDecoder();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > 8192) {
      await reader.cancel();
      fail(413, "BODY_TOO_LARGE", "The request is too large.");
    }
    text += decoder.decode(value, { stream: true });
  }
  text += decoder.decode();

  try {
    const value = JSON.parse(text);
    if (value && typeof value === "object" && !Array.isArray(value)) return value;
  } catch {
    // Malformed JSON receives the same response as an invalid body shape.
  }
  fail(400, "INVALID_INPUT", "Send a valid JSON object.");
}

function textField(value: unknown, name: string, limit: number, min = 1) {
  const text = typeof value === "string" ? value.trim() : "";
  if (text.length < min || text.length > limit) fail(400, "INVALID_INPUT", `Check ${name}.`);
  return text;
}

function uuid(value: unknown, name: string) {
  if (typeof value !== "string" || !uuidPattern.test(value)) fail(400, "INVALID_INPUT", `Check ${name}.`);
  return value;
}

function keyFrom(request: Request) {
  const key = request.headers.get("idempotency-key");
  if (!key || !/^[a-zA-Z0-9:_-]{1,100}$/.test(key)) {
    fail(400, "INVALID_IDEMPOTENCY_KEY", "Use a valid Idempotency-Key header.");
  }
  return key;
}

function publicUser(user: User | null) {
  if (!user) return null;
  const email = user.email ?? "";
  const name = user.is_anonymous ? "Demo" :
    typeof user.user_metadata?.name === "string" ? user.user_metadata.name : email.split("@")[0];
  return { id: user.id, email, name };
}

function sessionMissing(error: AuthError) {
  return error.name === "AuthSessionMissingError" || error.status === 401 ||
    ["session_not_found", "bad_jwt", "refresh_token_not_found", "refresh_token_already_used"].includes(error.code ?? "");
}

async function getUser(database: Database) {
  const { data, error } = await database.auth.getUser();
  if (error && !sessionMissing(error)) fail(503, "AUTH_UNAVAILABLE", "The account service is temporarily unavailable.");
  return error ? null : data.user;
}

function rejectAuth(error: AuthError) {
  const code = error.code ?? "";
  const known = Object.hasOwn(authErrors, code) ? authErrors[code] : undefined;
  if (known) fail(known[0], code.toUpperCase(), known[1]);
  if (error.status === 429) fail(429, "RATE_LIMITED", "Too many requests. Try again shortly.");
  if (!error.status || error.status >= 500) fail(503, "AUTH_UNAVAILABLE", "The account service is temporarily unavailable.");
  fail(400, "ACCOUNT_REQUEST_FAILED", "The account request could not be completed.");
}

async function rpc(database: Database, name: string, parameters?: Fields) {
  const { data, error } = await database.rpc(name, parameters);
  if (!error) return data;
  const code = error.message;
  const known = Object.hasOwn(rpcErrors, code) ? rpcErrors[code] : undefined;
  if (known) fail(known[0], code, known[1]);
  console.error("Store API database error", { operation: name, code: error.code });
  fail(503, "STORE_UNAVAILABLE", "The store is temporarily unavailable.");
}

async function auth(request: Request, input: Fields) {
  const { action } = input;
  if (action !== "register" && action !== "login" && action !== "logout" && action !== "demo") {
    fail(400, "INVALID_INPUT", "Choose a supported account action.");
  }

  if (action === "logout") {
    const database = await createSupabaseServer();
    const { error } = await database.auth.signOut({ scope: "local" });
    if (error && !sessionMissing(error)) rejectAuth(error);
    return json({ user: null });
  }

  if (action === "demo") {
    if (process.env.NEXT_PUBLIC_YOURBRAND_DEMO_SIGN_INS !== "true") {
      fail(403, "DEMO_SIGN_IN_DISABLED", "Sign in with a confirmed email account.");
    }
    const database = await createSupabaseServer();
    const previous = await getUser(database);
    if (previous) return json({ user: publicUser(previous) });
    const { data, error } = await database.auth.signInAnonymously();
    if (error) rejectAuth(error);
    return json({ user: publicUser(data.user) });
  }

  const email = textField(input.email, "your email address", 254);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail(400, "INVALID_INPUT", "Enter a valid email address.");
  const password = input.password;
  if (typeof password !== "string" || !password.length || password.length > 128 ||
      (action === "register" && password.length < 8)) {
    fail(400, "INVALID_INPUT", action === "register" ? "Use at least eight characters for your password." : "Check your password.");
  }
  const name = action === "register" ? textField(input.name, "your name", 100) : undefined;
  const database = await createSupabaseServer();
  if (action === "register") {
    const { data, error } = await database.auth.signUp({
      email, password, options: { data: { name }, emailRedirectTo: confirmationURL(request) },
    });
    if (error) rejectAuth(error);
    return json({ user: data.session ? publicUser(data.user) : null, confirmationRequired: !data.session });
  }

  const { data, error } = await database.auth.signInWithPassword({ email, password });
  if (error) rejectAuth(error);
  return json({ user: publicUser(data.user) });
}

async function authenticatedClient() {
  const database = await createSupabaseServer();
  if (!await getUser(database)) fail(401, "AUTH_REQUIRED", "Sign in to continue.");
  return database;
}

export async function handleStore(request: Request, segments: string[]) {
  try {
    const route = `${request.method} ${segments.join("/")}`;
    const orderPath = segments[0] === "orders" && segments.length === 2;
    const orderAction = segments[0] === "orders" && segments.length === 3 ? segments[2] : null;
    if (request.method !== "GET") checkOrigin(request);

    if (route === "GET catalog") return json({ products: await rpc(await createSupabaseServer(), "store_catalog") });
    if (route === "GET session") return json({ user: publicUser(await getUser(await createSupabaseServer())) });
    if (route === "POST auth") return await auth(request, await fields(request));
    if (route === "GET cart") return json({ items: await rpc(await authenticatedClient(), "store_cart") });
    if (route === "PATCH cart") {
      const input = await fields(request);
      const skuId = textField(input.skuId, "the product variant", 80);
      if (!/^[A-Za-z0-9_-]+$/.test(skuId)) fail(400, "INVALID_INPUT", "Check the product variant.");
      if (typeof input.quantity !== "number" || !Number.isInteger(input.quantity) || input.quantity < 0 || input.quantity > 999) {
        fail(400, "INVALID_INPUT", "Choose a valid quantity.");
      }
      return json({ items: await rpc(await authenticatedClient(), "store_set_cart", { p_sku: skuId, p_quantity: input.quantity }) });
    }
    if (route === "POST quote") {
      const address = textField((await fields(request)).address, "your delivery address", 500);
      return json({ quote: await rpc(await authenticatedClient(), "store_quote", { p_address: address }) }, 201);
    }
    if (route === "GET orders") return json({ orders: await rpc(await authenticatedClient(), "store_orders") });
    if (route === "POST orders") {
      const quoteId = uuid((await fields(request)).quoteId, "the checkout quote");
      const key = keyFrom(request);
      return json({ order: await rpc(await authenticatedClient(), "store_checkout", { p_quote_id: quoteId, p_key: key }) }, 201);
    }
    if (orderPath && request.method === "GET") {
      const orderId = uuid(segments[1], "the order ID");
      return json({ order: await rpc(await authenticatedClient(), "store_order", { p_order_id: orderId }) });
    }
    if (orderAction === "payment" && request.method === "POST") {
      const orderId = uuid(segments[1], "the order ID");
      const { outcome, attemptId } = await fields(request);
      if (outcome !== "succeeded" && outcome !== "failed" && outcome !== "pending") {
        fail(400, "INVALID_INPUT", "Choose a supported simulated payment outcome.");
      }
      const key = keyFrom(request);
      const parameters = {
        p_order_id: orderId,
        p_status: outcome,
        p_key: key,
        ...(attemptId == null ? {} : { p_attempt_id: uuid(attemptId, "the payment attempt") }),
      };
      return json({ order: await rpc(await authenticatedClient(), "store_payment", parameters) });
    }
    if (orderAction === "shipping" && request.method === "PATCH") {
      const orderId = uuid(segments[1], "the order ID");
      const tracking = textField((await fields(request)).trackingNumber, "the tracking number", 80);
      return json({ order: await rpc(await authenticatedClient(), "store_ship", {
        p_order_id: orderId, p_tracking_number: tracking,
      }) });
    }
    fail(404, "NOT_FOUND", "Endpoint not found.");
  } catch (error) {
    if (error instanceof StoreFailure) return json({ error: error.code, message: error.message }, error.status);
    console.error("Store API failure", error instanceof Error ? error.name : "Unknown error");
    return json({ error: "STORE_UNAVAILABLE", message: "The store is temporarily unavailable." }, 503);
  }
}
