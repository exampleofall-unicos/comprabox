import { InputError, bodyOf, hash, json } from './quote-domain.mjs';
import { validateProfile, validateDeliveryAddresses } from './profile-fields.mjs';

const fields = 'id firstName lastName updatedAt defaultEmailAddress{emailAddress} defaultPhoneNumber{phoneNumber} defaultAddress{company province phone} quoteProfile:metafield(namespace:"$app",key:"quote_profile"){id value compareDigest}';
const signature = async (env, customer, expires) => {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(env.SHOPIFY_API_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const bytes = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`account-profile:${env.SHOPIFY_SHOP}:${customer}:${expires}`));
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('');
};
async function currentProfile(shopify, customer) {
  const data = await shopify.graphql(`query CompraboxAccountProfile($id:ID!){customer(id:$id){${fields}}}`, { id: `gid://shopify/Customer/${customer}` });
  if (data.customer?.id !== `gid://shopify/Customer/${customer}`) throw new InputError('No pudimos obtener tu perfil. Volvé a iniciar sesión.', 401);
  return data.customer;
}
async function publicProfile(native, env, customer) {
  let saved = {};
  try { saved = JSON.parse(native.quoteProfile?.value || '{}'); } catch { /* Keep the profile editable. */ }
  if (!saved || typeof saved !== 'object' || Array.isArray(saved)) saved = {};
  let deliveryAddresses = []; try { if (Array.isArray(saved.deliveryAddresses)) deliveryAddresses = validateDeliveryAddresses(saved.deliveryAddresses); } catch {}
  const expires = Date.now() + 15 * 60 * 1000;
  return { customer, firstName: native.firstName || '', lastName: native.lastName || '', email: native.defaultEmailAddress?.emailAddress || '',
    company: typeof saved.company === 'string' ? saved.company : native.defaultAddress?.company || '',
    cuit: typeof saved.cuit === 'string' ? saved.cuit : '',
    province: typeof saved.province === 'string' ? saved.province : native.defaultAddress?.province || '',
    phone: typeof saved.phone === 'string' ? saved.phone : native.defaultPhoneNumber?.phoneNumber || native.defaultAddress?.phone || '',
    deliveryAddresses,
    version: await hash(native), csrf: `${expires}.${await signature(env, customer, expires)}` };
}
export async function accountProfile(request, env, shopify, customer) {
  if (request.method === 'GET') return json({ profile: await publicProfile(await currentProfile(shopify, customer), env, customer) });
  if (request.method !== 'POST') throw new InputError('Método no permitido.', 405);
  const body = await bodyOf(request);
  const [expiry, supplied] = String(body.csrf || '').split('.');
  const expires = Number(expiry);
  if (!Number.isSafeInteger(expires) || expires < Date.now() || expires > Date.now() + 16 * 60 * 1000 || supplied !== await signature(env, customer, expires)) throw new InputError('Actualizá el perfil antes de guardar los cambios.', 403);
  if (typeof body.version !== 'string' || !/^[a-f0-9]{64}$/.test(body.version)) throw new InputError('Actualizá el perfil antes de guardar los cambios.', 409);
  const names = {};
  for (const key of ['firstName', 'lastName']) {
    if (typeof body[key] !== 'string' || body[key].length > 100 || /[\x00-\x1f]/.test(body[key])) throw new InputError('Revisá el nombre y el apellido.');
    names[key] = body[key].trim();
  }
  if (!names.firstName) throw new InputError('Ingresá tu nombre.');
  let commercial;
  try { commercial = validateProfile(body); if (body.deliveryAddresses !== undefined) commercial.deliveryAddresses = validateDeliveryAddresses(body.deliveryAddresses); } catch (error) { throw new InputError(error.message); }
  const token = crypto.randomUUID(), now = Date.now();
  const claim = await env.DB.prepare('INSERT INTO account_profile_locks(customer,token,expires) VALUES(?,?,?) ON CONFLICT(customer) DO UPDATE SET token=excluded.token,expires=excluded.expires WHERE account_profile_locks.expires<=?')
    .bind(customer, token, now + 30000, now).run();
  if (!claim.meta.changes) throw new InputError('Hay un guardado en proceso. Esperá unos segundos y actualizá tu perfil.', 409);
  try {
    const native = await currentProfile(shopify, customer);
    if (await hash(native) !== body.version) throw new InputError('Tu perfil cambió en otra ventana. Actualizalo antes de guardar.', 409);
    if (body.email !== undefined && body.email !== (native.defaultEmailAddress?.emailAddress || '')) throw new InputError('El cambio de correo se verifica desde tu cuenta de Shopify.');
    if (body.deliveryAddresses === undefined) {
      let saved = {}; try { saved = JSON.parse(native.quoteProfile?.value || '{}'); } catch {}
      if (Array.isArray(saved?.deliveryAddresses)) commercial.deliveryAddresses = saved.deliveryAddresses;
    }
    // One native mutation saves names and commercial data together; never accepts a customer ID from the form.
    const result = (await shopify.graphql(`mutation CompraboxSaveAccountProfile($input:CustomerInput!){customerUpdate(input:$input){customer{${fields}} userErrors{field message}}}`, {
      input: { id: native.id, ...names, metafields: [{ ...(native.quoteProfile?.id ? { id: native.quoteProfile.id } : {}), namespace: '$app', key: 'quote_profile', type: 'json', value: JSON.stringify(commercial) }] },
    })).customerUpdate;
    if (result.userErrors?.length || !result.customer) throw new InputError('No se guardaron los cambios. Revisá los datos e intentá nuevamente.');
    return json({ profile: await publicProfile(result.customer, env, customer), message: 'Tus datos se guardaron correctamente.' });
  } finally {
    await env.DB.prepare('DELETE FROM account_profile_locks WHERE customer=? AND token=?').bind(customer, token).run();
  }
}
