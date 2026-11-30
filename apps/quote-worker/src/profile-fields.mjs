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
