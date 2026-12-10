import { managementStyles } from './management-styles.mjs';
import { managementClientSource, managementClientVersion } from './generated/management-client.mjs';
const escape=value=>String(value||'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const managementScript=()=>managementClientSource;
export { managementStyles };
export function managementPage(env,{admin=false,prefix='/apps/comprabox-quotes',customer=null}={}) {
  const assets=admin?'/admin':`${prefix}/account/management`,endpoint=admin?'/api/admin/management':`${prefix}/account/management`;
  const content=`<section class="cbx-management" data-management data-role="${admin?'admin':'customer'}" data-endpoint="${endpoint}" data-profile="${prefix}/account/profile" data-customer="${customer||''}" data-shop="${escape(env.SHOPIFY_SHOP)}" data-prefix="${prefix}">
  <a href="#management-content" class="skip">Ir al contenido</a><div data-management-app><div class="empty" role="status">Cargando Comprabox…</div></div><dialog data-management-modal aria-labelledby="management-modal-title"></dialog><div class="toast" data-management-toast role="status" aria-live="polite" hidden></div><noscript>Activá JavaScript para usar Comprabox.</noscript></section>`;
  const loaded=`<link rel="stylesheet" href="${assets}/style.css?v=${managementClientVersion}">${content}<script src="${assets}/client.js?v=${managementClientVersion}" defer></script>`;
  if(!admin&&!customer)return `<link rel="stylesheet" href="${assets}/style.css?v=${managementClientVersion}"><section class="cbx-management"><div class="customer-main"><h1>Tu espacio en Comprabox</h1><p>Ingresá con tu cuenta para consultar tus solicitudes y preparar una cotización.</p><a class="button primary" href="/customer_authentication/login?return_to=${encodeURIComponent(`${prefix}/account`)}">Iniciar sesión con email</a></div></section>`;
  return admin?`<!doctype html><html lang="es-AR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="shopify-api-key" content="${escape(env.SHOPIFY_CLIENT_ID)}"><title>Comprabox · Gestión</title><script src="https://cdn.shopify.com/shopifycloud/app-bridge.js"></script></head><body style="margin:0">${loaded}</body></html>`:loaded;
}
