export const PROVINCES = ['Ciudad Autónoma de Buenos Aires', 'Buenos Aires', 'Catamarca', 'Chaco', 'Chubut', 'Córdoba', 'Corrientes', 'Entre Ríos', 'Formosa', 'Jujuy', 'La Pampa', 'La Rioja', 'Mendoza', 'Misiones', 'Neuquén', 'Río Negro', 'Salta', 'San Juan', 'San Luis', 'Santa Cruz', 'Santa Fe', 'Santiago del Estero', 'Tierra del Fuego', 'Tucumán'];
const endpoint = 'shopify:customer-account/api/2026-10/graphql.json';
const namespace = '$app', key = 'quote_profile';
async function query(document, variables, fetcher) {
  const response = await fetcher(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ query: document, variables }) });
  const result = await response.json();
  if (!response.ok || result.errors?.length || !result.data) throw new Error('No pudimos acceder a tus datos. Volvé a intentarlo.');
  return result.data;
}
export function validateProfile(value) {
  const profile = {};
  for (const key of ['company', 'cuit', 'province', 'phone']) {
    if (typeof value?.[key] !== 'string' || value[key].length > 200 || /[\x00-\x1f]/.test(value[key])) throw new Error('Revisá los datos ingresados.');
    profile[key] = value[key].trim();
  }
  profile.phone = profile.phone.replace(/[\s()-]/g, '');
  if (!/^\+[1-9]\d{7,14}$/.test(profile.phone)) throw new Error('Ingresá tu WhatsApp con + y código de país.');
  if (!PROVINCES.includes(profile.province)) throw new Error('Seleccioná tu provincia.');
  if (profile.cuit && !/^\d{11}$/.test(profile.cuit.replace(/[-\s]/g, ''))) throw new Error('El CUIT debe tener 11 dígitos.');
  return profile;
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
