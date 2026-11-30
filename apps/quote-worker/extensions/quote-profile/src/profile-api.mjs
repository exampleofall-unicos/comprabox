import { PROVINCES, validateProfile } from '../../../src/profile-fields.mjs';
export { PROVINCES, validateProfile };
const endpoint = 'shopify:customer-account/api/2026-10/graphql.json';
const namespace = '$app', key = 'quote_profile';
async function query(document, variables, fetcher) {
  const response = await fetcher(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ query: document, variables }) });
  const result = await response.json();
  if (!response.ok || result.errors?.length || !result.data) throw new Error('No pudimos acceder a tus datos. Volvé a intentarlo.');
  return result.data;
}
export async function loadProfile(fetcher = (...args) => globalThis.fetch(...args)) {
  const data = await query(`query QuoteProfile {customer{id metafield(namespace:"$app",key:"quote_profile"){value compareDigest}}}`, {}, fetcher);
  if (!data.customer?.id) throw new Error('Iniciá sesión para editar tus datos.');
  let profile = {};
  try { profile = JSON.parse(data.customer.metafield?.value || '{}'); } catch { /* Keep editable fields available if an old value is malformed. */ }
  if (!profile || typeof profile !== 'object' || Array.isArray(profile)) profile = {};
  return { customerId: data.customer.id, compareDigest: data.customer.metafield?.compareDigest ?? null,
    profile: Object.fromEntries(['company', 'cuit', 'province', 'phone'].map(key => [key, typeof profile[key] === 'string' ? profile[key] : ''])) };
}
export async function saveProfile(current, input, fetcher = (...args) => globalThis.fetch(...args)) {
  const profile = validateProfile(input);
  const data = await query(`mutation SaveQuoteProfile($metafields:[MetafieldsSetInput!]!){metafieldsSet(metafields:$metafields){metafields{value compareDigest} userErrors{field message code}}}`,
    { metafields: [{ ownerId: current.customerId, namespace, key, type: 'json', value: JSON.stringify(profile), compareDigest: current.compareDigest }] }, fetcher);
  if (data.metafieldsSet.userErrors?.length || !data.metafieldsSet.metafields?.length) throw new Error('No se guardaron los cambios. Si editaste tus datos en otra pestaña, recargá el perfil antes de volver a intentarlo.');
  return { ...current, profile, compareDigest: data.metafieldsSet.metafields[0].compareDigest };
}
