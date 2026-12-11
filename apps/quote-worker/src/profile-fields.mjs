export const PROVINCES = ['Ciudad Autónoma de Buenos Aires', 'Buenos Aires', 'Catamarca', 'Chaco', 'Chubut', 'Córdoba', 'Corrientes', 'Entre Ríos', 'Formosa', 'Jujuy', 'La Pampa', 'La Rioja', 'Mendoza', 'Misiones', 'Neuquén', 'Río Negro', 'Salta', 'San Juan', 'San Luis', 'Santa Cruz', 'Santa Fe', 'Santiago del Estero', 'Tierra del Fuego', 'Tucumán'];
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

export function validateDeliveryAddresses(value) {
  if (!Array.isArray(value)) throw new Error('Revisá las direcciones de entrega.');
  const ids = new Set();
  const addresses = value.map(item => {
    if (!item || typeof item !== 'object' || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(item.id || '') || ids.has(item.id)) throw new Error('Dirección de entrega inválida.');
    ids.add(item.id);
    const address = { id: item.id };
    for (const key of ['label', 'recipient', 'address1', 'address2', 'city', 'province', 'postalCode', 'country', 'phone', 'instructions']) {
      if (typeof item[key] !== 'string' || item[key].length > 200 || /[\x00-\x1f]/.test(item[key])) throw new Error('Revisá los datos de la dirección.');
      address[key] = item[key].trim();
    }
    if (['label', 'recipient', 'address1', 'city', 'province', 'postalCode', 'country'].some(key => !address[key])) throw new Error('Completá el nombre, destinatario, calle, localidad, provincia, código postal y país.');
    address.phone = address.phone.replace(/[\s()-]/g, '');
    if (address.phone && !/^\+[1-9]\d{7,14}$/.test(address.phone)) throw new Error('Ingresá el teléfono de entrega con + y código de país.');
    if (typeof item.isDefault !== 'boolean') throw new Error('Revisá la dirección principal.');
    address.isDefault = item.isDefault;
    return address;
  });
  if (addresses.filter(a => a.isDefault).length > 1) throw new Error('Elegí una sola dirección principal.');
  if (addresses.length && !addresses.some(a => a.isDefault)) addresses[0].isDefault = true;
  return addresses;
}
