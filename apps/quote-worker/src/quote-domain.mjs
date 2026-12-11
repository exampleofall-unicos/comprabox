export class InputError extends Error {
  constructor(message, status = 422) { super(message); this.status = status; }
}
export class ServiceError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}
export const PAYMENT_METHODS = ['Efectivo en pesos', 'Efectivo en dólar', 'Transferencia en pesos', 'Transferencia en USDT'];
export const DAY = 86400000;
export function creationFailure(errors, kind = 'pedido') {
  const dormant = errors.some(error => /dormant shop/i.test(error.message || ''));
  return { state: 'failed', code: dormant ? 'SHOP_DORMANT' : 'SHOPIFY_REJECTED', safeToRetry: true,
    message: dormant
      ? 'Shopify mantiene la tienda inactiva y no permite crear pedidos. Tu selección se conserva; contactá a Comprabox para continuar con la cotización.'
      : `Shopify no pudo crear el ${kind}: ${errors.map(error => error.message).join(' ')}` };
}
// Register a native order without collecting, authorizing or recording a payment.
export function pendingOrderInput(input, summary, contact, reference) {
  return {
    customer: { toAssociate: { id: input.purchasingEntity.customerId } },
    email: contact.email, phone: input.phone || contact.phone,
    currency: summary.currency, presentmentCurrency: summary.currency,
    financialStatus: 'PENDING', sourceIdentifier: reference, tags: input.tags,
    note: `${input.note || 'Solicitud de cotización.'}\nPago a coordinar externamente con Comprabox.`,
    customAttributes: input.customAttributes, ...(input.metafields ? { metafields: input.metafields } : {}),
    lineItems: input.lineItems.map(line => ({ variantId: line.variantId, quantity: line.quantity,
      priceSet: { shopMoney: line.priceOverride, presentmentMoney: line.priceOverride },
      properties: (line.customAttributes || []).map(({ key, value }) => ({ name: key, value })) })),
  };
}
export const json = (data, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
export async function hash(value) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(value)));
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('');
}
export function cents(amount) {
  if (!/^\d+(?:\.\d{1,4})?$/.test(String(amount))) throw new InputError('Shopify devolvió un importe inválido.', 503);
  const value = Math.round(Number(amount) * 100);
  if (!Number.isSafeInteger(value)) throw new InputError('El importe supera el límite permitido.');
  return value;
}
export function uuid(value) {
  if (!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(value || '')) throw new InputError('Identificador inválido.');
  return value;
}
export async function bodyOf(request,limit=65536) {
  if (!(request.headers.get('content-type') || '').startsWith('application/json')) throw new InputError('Contenido inválido.', 415);
  const reader = request.body?.getReader();
  if (!reader) throw new InputError('Contenido vacío.', 400);
  let size = 0;
  const parts = [];
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) { await reader.cancel(); throw new InputError('Solicitud demasiado grande.', 413); }
    parts.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const part of parts) { bytes.set(part, offset); offset += part.length; }
  try {
    const value = JSON.parse(new TextDecoder().decode(bytes));
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error();
    return value;
  }
  catch { throw new InputError('Contenido inválido.', 400); }
}
export function paymentDeadline(terms, issuedAt, fixedDate) {
  const date = new Date(issuedAt);
  if (!Number.isFinite(date.getTime())) throw new InputError('Fecha de emisión inválida.');
  if (terms === 'FULFILLMENT') return null;
  if (terms === 'RECEIPT') return date.toISOString();
  if (terms === 'FIXED') {
    const due = new Date(fixedDate);
    if (!Number.isFinite(due.getTime()) || due <= date) throw new InputError('Elegí una fecha de vencimiento futura.');
    return due.toISOString();
  }
  const days = { HOURS_24: 1, NET_7: 7, NET_15: 15, NET_30: 30 }[terms];
  if (!days) throw new InputError('Condición de pago inválida.');
  return new Date(date.getTime() + days * DAY).toISOString();
}
export async function sessionIdentity(request, env, role) {
  try {
    const token = request.headers.get('authorization')?.match(/^Bearer ([\w.-]+)$/)?.[1];
    const parts = token?.split('.');
    if (parts?.length !== 3) throw new Error();
    const decode = value => Uint8Array.from(atob(value.replace(/-/g, '+').replace(/_/g, '/')), char => char.charCodeAt(0));
    const header = JSON.parse(new TextDecoder().decode(decode(parts[0])));
    const claims = JSON.parse(new TextDecoder().decode(decode(parts[1])));
    const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(env.SHOPIFY_API_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
    const valid = header.alg === 'HS256' && await crypto.subtle.verify('HMAC', key, decode(parts[2]), new TextEncoder().encode(`${parts[0]}.${parts[1]}`));
    const now = Date.now() / 1000;
    const shop = String(claims.dest || '').replace(/^https:\/\//, '').replace(/\/$/, '');
    const audience = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    if (!valid || shop !== env.SHOPIFY_SHOP || !env.SHOPIFY_CLIENT_ID || !audience.includes(env.SHOPIFY_CLIENT_ID)
      || !Number.isFinite(claims.exp) || claims.exp <= now || !Number.isFinite(claims.nbf) || claims.nbf > now + 30) throw new Error();
    if (role === 'customer' && /^gid:\/\/shopify\/Customer\/[1-9]\d*$/.test(claims.sub)) return { customer: claims.sub.split('/').pop() };
    if (role === 'admin' && /^[1-9]\d*$/.test(String(claims.sub)) && new URL(claims.iss).origin === `https://${env.SHOPIFY_SHOP}`) return { admin: true };
  } catch { /* Invalid credentials always return the same response. */ }
  throw new InputError('Tu sesión venció. Volvé a iniciar sesión.', 401);
}
