import { InputError, ServiceError, creationFailure, sessionIdentity } from './quote-domain.mjs';
import { handleDraftRequest, expireQuotes } from './draft-flow.mjs';
import { accountProfile } from './account-profile.mjs';
import { accountPage, accountScript, accountStyles } from './account-page.mjs';
import { handleManagement } from './management-service.mjs';
import { managementPage, managementScript, managementStyles } from './management-page.mjs';
import { managementCart } from './management-cart.mjs';
export { InputError, ServiceError } from './quote-domain.mjs';
const encoder = new TextEncoder();
const hex = bytes => Array.from(new Uint8Array(bytes), x => x.toString(16).padStart(2, '0')).join('');
const digest = async value => hex(await crypto.subtle.digest('SHA-256', encoder.encode(JSON.stringify(value))));

export async function authenticate(url, env, now = Date.now(), allowGuest = false) {
  const p = url.searchParams;
  for (const key of ['signature', 'shop', 'timestamp', 'logged_in_customer_id']) {
    if (p.getAll(key).length !== 1) throw new InputError('Iniciá sesión para solicitar un presupuesto.', 401);
  }
  if (!/^[a-f0-9]{64}$/.test(p.get('signature')) || p.get('shop') !== env.SHOPIFY_SHOP ||
      !/^\d+$/.test(p.get('timestamp')) || Math.abs(now / 1000 - Number(p.get('timestamp'))) > 300) {
    throw new InputError('Solicitud no autorizada.', 401);
  }
  const message = [...new Set(p.keys())].filter(k => k !== 'signature').map(k => `${k}=${p.getAll(k).join(',')}`).sort().join('');
  const key = await crypto.subtle.importKey('raw', encoder.encode(env.SHOPIFY_API_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
  const signature = Uint8Array.from(p.get('signature').match(/../g), x => parseInt(x, 16));
  if (!await crypto.subtle.verify('HMAC', key, signature, encoder.encode(message)) || !(/^[1-9]\d{0,19}$/.test(p.get('logged_in_customer_id')) || allowGuest && p.get('logged_in_customer_id') === '')) {
    throw new InputError('Iniciá sesión para solicitar un presupuesto.', 401);
  }
  return p.get('logged_in_customer_id') || null;
}

function text(value, max = 1000) {
  if (typeof value !== 'string' || value.length > max || /[\x00-\x08\x0B\x0C\x0E-\x1F]/.test(value)) throw new InputError('Revisá los datos de la solicitud.');
  return value.trim();
}
export function validate(body) {
  if (!body || !/^[a-f0-9-]{36}$/.test(body.requestId || '') || !Array.isArray(body.lines) || !body.lines.length || body.lines.length > 100) throw new InputError('Revisá los productos de la solicitud.');
  const lines = body.lines.map(line => {
    if (!line || !/^[1-9]\d{0,19}$/.test(line.id) || typeof line.id !== 'string' || !Number.isInteger(line.quantity) || line.quantity < 1 || line.quantity > 2147483647) throw new InputError('Ingresá cantidades enteras válidas.');
    return { id: line.id, quantity: line.quantity, properties: text(line.properties || '', 1000) };
  });
  const contact = {};
  for (const key of ['name', 'phone', 'email', 'company', 'cuit', 'province', 'personalization']) contact[key] = text(body.contact?.[key] || '', 200);
  contact.notes = text(body.contact?.notes || '', 3000);
  return { lines, contact };
}

export class Shopify {
  // Workers' native fetch requires its global receiver, not this Shopify instance.
  constructor(env, fetcher = (...args) => globalThis.fetch(...args)) { this.env = env; this.fetch = fetcher; }
  async authorizeStaff(request) {
    // Interactive changes must respect the current staff member's permissions.
    const response = await this.fetch(`https://${this.env.SHOPIFY_SHOP}/admin/oauth/access_token`, {
      method: 'POST', body: new URLSearchParams({ client_id: this.env.SHOPIFY_CLIENT_ID, client_secret: this.env.SHOPIFY_API_SECRET,
        grant_type: 'urn:ietf:params:oauth:grant-type:token-exchange', subject_token: request.headers.get('authorization').slice(7),
        subject_token_type: 'urn:ietf:params:oauth:token-type:id_token', requested_token_type: 'urn:shopify:params:oauth:token-type:online-access-token' }),
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) throw new InputError('No pudimos verificar tus permisos de Shopify. Volvé a abrir la acción.', 403);
    const result = await response.json();
    if (!result.access_token || !result.associated_user) throw new InputError('Se necesita una sesión de personal autorizada.', 403);
    this.token = result.access_token;
    this.staffScopes = new Set(String(result.associated_user_scope || '').split(',').map(scope => scope.trim()).filter(Boolean));
    this.staffId = String(result.associated_user.id || '');
  }
  async createReviewedOrder(input) {
    if (!this.staffScopes?.has('write_orders')) throw new InputError('Tu sesión de personal necesita permiso para crear pedidos. Volvé a abrir la acción con un usuario autorizado.', 403);
    // orderCreate requires offline access; the online staff scope is checked first.
    return new Shopify(this.env, this.fetch).createOrder(input);
  }
  async graphql(query, variables) {
    if (!this.token) {
      if (this.env.SHOPIFY_ADMIN_ACCESS_TOKEN) this.token = this.env.SHOPIFY_ADMIN_ACCESS_TOKEN;
      else {
        const r = await this.fetch(`https://${this.env.SHOPIFY_SHOP}/admin/oauth/access_token`, {
          method: 'POST', body: new URLSearchParams({ grant_type: 'client_credentials', client_id: this.env.SHOPIFY_CLIENT_ID, client_secret: this.env.SHOPIFY_API_SECRET }), signal: AbortSignal.timeout(10000)
        });
        if (!r.ok) throw new ServiceError('SHOPIFY_AUTH', 'La integración no pudo autenticarse con Shopify. Revisá la instalación y las credenciales de la app.');
        this.token = (await r.json()).access_token;
        if (!this.token) throw new Error('Missing token');
      }
    }
    const r = await this.fetch(`https://${this.env.SHOPIFY_SHOP}/admin/api/${this.env.SHOPIFY_API_VERSION || '2026-10'}/graphql.json`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Shopify-Access-Token': this.token },
      body: JSON.stringify({ query, variables }), signal: AbortSignal.timeout(15000)
    });
    if (!r.ok) throw new ServiceError('SHOPIFY_HTTP', 'Shopify no pudo atender la consulta. Revisá los permisos de la app o intentá nuevamente.');
    const result = await r.json();
    if (result.errors?.length || !result.data) throw new ServiceError('SHOPIFY_GRAPHQL', 'Shopify rechazó una consulta de la integración. Revisá los permisos y la versión de la API.');
    return result.data;
  }
  async prepare(payload, customer, reference, options = {}) {
    const metafield = (name, fallback) => {
      const value = this.env[name] || fallback;
      if (!/^[\w-]+\.[\w-]+$/.test(value)) throw new Error('Invalid metafield configuration');
      const [namespace, key] = value.split('.'); return { namespace, key };
    };
    const usd = metafield('USD_METAFIELD', 'custom.precio_usd'), box = metafield('BOX_METAFIELD', 'custom.unidades_por_caja');
    const result = await this.graphql(`query QuoteProducts($ids:[ID!]!,$customer:ID!,$publication:ID!,$usdNs:String!,$usdKey:String!,$boxNs:String!,$boxKey:String!){
      customer(id:$customer){id firstName lastName defaultEmailAddress{emailAddress} defaultPhoneNumber{phoneNumber} defaultAddress{phone company province}
      quoteProfile:metafield(namespace:"$app",key:"quote_profile"){value}}
      currentAppInstallation{accessScopes{handle}} shop{currencyCode} nodes(ids:$ids){... on ProductVariant{id title price sku inventoryQuantity product{title status publishedOnPublication(publicationId:$publication)
      base:metafield(namespace:$usdNs,key:$usdKey){value} box:metafield(namespace:$boxNs,key:$boxKey){value}
      quarter:metafield(namespace:"custom",key:"cargo_1_4_bulto"){value} half:metafield(namespace:"custom",key:"cargo_1_2_bulto"){value}}}}}`,
    { ids: payload.lines.map(x => `gid://shopify/ProductVariant/${x.id}`), customer: `gid://shopify/Customer/${customer}`, publication: this.env.SHOPIFY_PUBLICATION_ID, usdNs: usd.namespace, usdKey: usd.key, boxNs: box.namespace, boxKey: box.key });
    const profile = result.customer;
    if (!profile || profile.id !== `gid://shopify/Customer/${customer}`) throw new InputError('No pudimos obtener tu perfil. Volvé a iniciar sesión.', 401);
    let saved = {};
    try { saved = JSON.parse(profile.quoteProfile?.value || '{}'); } catch { /* An invalid optional profile never replaces supplied contact data. */ }
    if (!saved || typeof saved !== 'object' || Array.isArray(saved)) saved = {};
    const savedField = key => typeof saved[key] === 'string' ? text(saved[key], 200) : '';
    const contact = { ...payload.contact,
      name: [profile.firstName, profile.lastName].filter(Boolean).join(' ').trim() || payload.contact.name,
      email: profile.defaultEmailAddress?.emailAddress || payload.contact.email,
      phone: savedField('phone') || profile.defaultPhoneNumber?.phoneNumber || profile.defaultAddress?.phone || payload.contact.phone,
      company: typeof saved.company === 'string' ? savedField('company') : profile.defaultAddress?.company || payload.contact.company,
      cuit: savedField('cuit') || payload.contact.cuit,
      province: savedField('province') || profile.defaultAddress?.province || payload.contact.province };
    if (!contact.name || !contact.phone || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact.email)) throw new InputError('Completá nombre, email y teléfono en tu perfil o en el formulario.');
    const numeric = field => field?.value?.trim() ? Number(field.value) : NaN;
    const rows = payload.lines.map((line, i) => {
      const node = result.nodes[i];
      if (!node || node.id !== `gid://shopify/ProductVariant/${line.id}` || node.product.status !== 'ACTIVE' || !node.product.publishedOnPublication) throw new InputError('Un producto ya no está disponible en el catálogo.');
      const p = node.product;
      const base = result.shop.currencyCode === 'USD' ? Number(node.price) : numeric(p.base);
      const boxUnits = numeric(p.box), quarter = numeric(p.quarter), half = numeric(p.half);
      const tiers = Number.isInteger(boxUnits) && boxUnits > 0 && Number.isFinite(base) && base > 0 && Number.isFinite(quarter) && quarter >= 0 && Number.isFinite(half) && half >= 0;
      return { line, node, base, boxUnits, quarter, half, tiers };
    });
    let rate = null;
    if (options.usd || rows.some(x => x.tiers)) {
      const r = await this.fetch('https://api.bluelytics.com.ar/v2/latest', { signal: AbortSignal.timeout(5000) });
      if (!r.ok) throw new InputError('No pudimos actualizar la cotización. Intentá nuevamente.', 503);
      rate = Number((await r.json()).blue?.value_sell);
      if (!Number.isFinite(rate) || rate <= 0) throw new InputError('Cotización no disponible.', 503);
    }
    const currencies = new Set(rows.map(x => options.usd ? 'USD' : x.tiers ? 'ARS' : result.shop.currencyCode));
    if (currencies.size !== 1) throw new InputError('La selección combina monedas. Contactanos para revisar el presupuesto.');
    const currency = [...currencies][0];
    const summary = { currency, rate, lines: [], total: 0 };
    const lineItems = rows.map(({ line, node, base, boxUnits, quarter, half, tiers }) => {
      const usdPrice = tiers ? base + (line.quantity >= boxUnits ? 0 : line.quantity >= Math.ceil(boxUnits / 2) ? half : quarter)
        : result.shop.currencyCode === 'USD' ? Number(node.price) : Number.isFinite(base) ? base : Number(node.price) / rate;
      const cents = Math.round((options.usd ? usdPrice : tiers ? usdPrice * rate : Number(node.price)) * 100);
      if (!Number.isSafeInteger(cents) || cents < 0 || !Number.isSafeInteger(cents * line.quantity)) throw new InputError('El importe solicitado supera el límite permitido.');
      summary.total += cents * line.quantity;
      summary.lines.push({ ...(options.usd ? { id: line.id } : {}), title: `${node.product.title}${node.title === 'Default Title' ? '' : ` — ${node.title}`}`, quantity: line.quantity, unitPrice: cents });
      return { variantId: node.id, quantity: line.quantity, priceOverride: { amount: (cents / 100).toFixed(2), currencyCode: currency }, customAttributes: line.properties ? [{ key: 'Detalle solicitado', value: line.properties }] : [] };
    });
    if (!Number.isSafeInteger(summary.total)) throw new InputError('El importe solicitado supera el límite permitido.');
    if (options.usd) {
      summary.noStock = rows.some(({ node }) => node.inventoryQuantity === 0);
      summary.totalArs = summary.lines.reduce((total, line) => total + Math.round(line.unitPrice * rate) * line.quantity, 0);
      summary.capturedAt = new Date().toISOString();
      if (!Number.isSafeInteger(summary.totalArs)) throw new InputError('El importe solicitado supera el límite permitido.');
    }
    const attributes = Object.entries(contact).filter(([, value]) => value).map(([key, value]) => ({ key, value }));
    const input = { purchasingEntity: { customerId: `gid://shopify/Customer/${customer}` }, presentmentCurrencyCode: currency,
      lineItems, tags: ['COTIZACION_WEB', reference], acceptAutomaticDiscounts: false, allowDiscountCodesInCheckout: false,
      note: 'Solicitud de presupuesto. Cantidades y precios sujetos a negociación por WhatsApp y confirmación de Comprabox.',
      customAttributes: [...attributes, { key: 'Solicitud', value: reference }, { key: 'Cotización ARS/USD', value: String(rate ?? 'No aplica') }, { key: 'Fecha referencia', value: new Date().toISOString() }] };
    return { input, summary, contact, orderScope: !!result.currentAppInstallation?.accessScopes?.some(scope => scope.handle === 'write_orders') };
  }
  async prepareOrder(payload, customer, reference) {
    const { input, summary, contact, orderScope } = await this.prepare(payload, customer, reference);
    if (!orderScope) throw new InputError('La integración necesita autorizar el permiso para crear pedidos en Shopify. Contactanos para completar la configuración.', 503);
    const phone = contact.phone.replace(/[\s()-]/g, '');
    if (!/^\+[1-9]\d{7,14}$/.test(phone)) throw new InputError('Ingresá un WhatsApp con + y código de país.');
    if (!contact.province) throw new InputError('Completá tu provincia en el perfil o en el formulario.');
    if (contact.cuit && !/^\d{11}$/.test(contact.cuit.replace(/[-\s]/g, ''))) throw new InputError('Revisá el CUIT: debe tener 11 dígitos.');
    return { summary, input: {
      customer: { toAssociate: { id: `gid://shopify/Customer/${customer}` } },
      email: contact.email, phone, currency: summary.currency, presentmentCurrency: summary.currency,
      financialStatus: 'PENDING', sourceIdentifier: reference, tags: input.tags,
      note: `${input.note}\nPedido de cotización sin pago.`, customAttributes: input.customAttributes,
      lineItems: input.lineItems.map(line => ({ variantId: line.variantId, quantity: line.quantity,
        priceSet: { shopMoney: line.priceOverride, presentmentMoney: line.priceOverride },
        properties: line.customAttributes.map(({ key, value }) => ({ name: key, value })) })),
    } };
  }
  async createOrder(input) {
    return (await this.graphql(`mutation CreateQuoteOrder($order:OrderCreateOrderInput!,$options:OrderCreateOptionsInput!){
      orderCreate(order:$order,options:$options){order{id name} userErrors{field message}}}`,
    { order: input, options: { inventoryBehaviour: 'BYPASS', sendReceipt: false, sendFulfillmentReceipt: false } })).orderCreate;
  }
  async reconcileOrder(reference, customer) {
    const data = await this.graphql(`query FindQuoteOrder($query:String!){orders(first:2,query:$query){nodes{id name tags customer{id}}}}`, { query: `tag:${reference}` });
    const matches = data.orders.nodes.filter(x => x.tags.includes(reference) && x.customer?.id === `gid://shopify/Customer/${customer}`);
    return matches.length === 1 ? matches[0] : null;
  }
  async create(input) {
    return (await this.graphql('mutation CreateQuote($input:DraftOrderInput!){draftOrderCreate(input:$input){draftOrder{id name} userErrors{field message}}}', { input })).draftOrderCreate;
  }
  async reconcile(reference) {
    const data = await this.graphql('query FindQuote($query:String!){draftOrders(first:2,query:$query){nodes{id name tags}}}', { query: `tag:${reference}` });
    const matches = data.draftOrders.nodes.filter(x => x.tags.includes(reference));
    return matches.length === 1 ? matches[0] : null;
  }
}

const json = (data, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
export function createWorker(factory = env => new Shopify(env)) {
  return { async scheduled(event, env, context) {
    context.waitUntil(expireQuotes(env, factory(env)));
  }, async fetch(request, env) {
    try {
      const url = new URL(request.url);
      if (url.pathname === '/health' && request.method === 'GET') return json({ ok: true });
      if (['/', '/admin', '/admin/', '/admin/client.js', '/admin/style.css'].includes(url.pathname)) {
        if(request.method!=='GET')throw new InputError('Método no permitido.',405);
        const asset=url.pathname.endsWith('client.js')||url.pathname.endsWith('style.css');
        const policy=`frame-ancestors https://${env.SHOPIFY_SHOP} https://admin.shopify.com; object-src 'none'; base-uri 'self'`;
        return new Response(asset?(url.pathname.endsWith('client.js')?managementScript():managementStyles):managementPage(env,{admin:true}),{headers:{
          'Content-Type':asset?(url.pathname.endsWith('client.js')?'application/javascript; charset=utf-8':'text/css; charset=utf-8'):'text/html; charset=utf-8',
          'Cache-Control':asset?'public,max-age=300':'private,no-store','Content-Security-Policy':policy,'X-Content-Type-Options':'nosniff','Referrer-Policy':'same-origin'}});
      }
      if(url.pathname.startsWith('/api/admin/management/')){
        const identity=await sessionIdentity(request,env,'admin'),shopify=factory(env);
        await shopify.authorizeStaff(request);
        return await handleManagement(request,env,shopify,identity,url.pathname.slice('/api/admin/management'.length));
      }
      if (/^\/proxy\/account(?:\/|$)/.test(url.pathname)) {
        const suffix = url.pathname.slice('/proxy/account'.length).replace(/\/$/, '');
        const page = suffix === '' || suffix === '/legacy', asset = ['/client.js', '/style.css','/management/client.js','/management/style.css'].includes(suffix);
        const customer = await authenticate(url, env, Date.now(), (page || asset) && request.method === 'GET');
        if ((page || asset) && request.method !== 'GET') throw new InputError('Método no permitido.', 405);
        if (asset) return new Response(suffix.startsWith('/management/')?(suffix.endsWith('client.js')?managementScript():managementStyles):(suffix === '/client.js' ? accountScript() : accountStyles), { headers: { 'Content-Type': suffix.endsWith('client.js') ? 'application/javascript; charset=utf-8' : 'text/css; charset=utf-8', 'Cache-Control': 'public,max-age=300','X-Content-Type-Options':'nosniff' } });
        if (page) {
          const prefix = url.searchParams.get('path_prefix') || '/apps/comprabox-quotes';
          if (!/^\/(?:apps|a|community|tools)\/[a-zA-Z0-9_-]{1,30}$/.test(prefix)) throw new InputError('Ruta de cuenta inválida.', 400);
          return new Response(env.MANAGEMENT_ENABLED==='true'&&suffix!=='/legacy'?managementPage(env,{prefix,customer}):accountPage(prefix, customer), { headers: { 'Content-Type': 'application/liquid; charset=utf-8', 'Cache-Control': 'private,no-store' } });
        }
        const shopify = factory(env);
        if(suffix.startsWith('/management/'))return await handleManagement(request,env,shopify,{customer},suffix.slice('/management'.length));
        if (suffix === '/profile') return await accountProfile(request, env, shopify, customer);
        if (['/quotes', '/quote', '/prepare', '/submit', '/status'].includes(suffix)) {
          const target = new URL(url); target.pathname = `/api/customer${suffix}`;
          return await handleDraftRequest(new Request(target, request), env, shopify, { customer });
        }
        throw new InputError('Ruta no encontrada.', 404);
      }
      if (/^\/(?:proxy\/drafts|api\/(?:customer|admin))\//.test(url.pathname)) {
        const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Authorization,Content-Type', 'Access-Control-Allow-Methods': 'GET,POST,OPTIONS' };
        if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
        let response;
        try {
          const role = url.pathname.startsWith('/api/admin/') ? 'admin' : 'customer';
          const identity = url.pathname.startsWith('/proxy/') ? { customer: await authenticate(url, env) } : await sessionIdentity(request, env, role);
          const shopify = factory(env);
          if(env.MANAGEMENT_ENABLED==='true'&&/^\/proxy\/drafts\/(prepare|submit|status)$/.test(url.pathname)){
            response=await managementCart(request,env,shopify,identity.customer);
          } else {
          if (identity.admin) await shopify.authorizeStaff(request);
          response = await handleDraftRequest(request, env, shopify, identity);
          }
        } catch (error) {
          if (!(error instanceof InputError)) console.error(JSON.stringify({ event: 'draft_request_error', code: error.code || 'UNAVAILABLE' }));
          response = json({ message: error instanceof InputError || error instanceof ServiceError ? error.message : 'Servicio temporalmente no disponible. Conservá la referencia y consultá el estado.' }, error instanceof InputError ? error.status : 503);
        }
        for (const [key, value] of Object.entries(cors)) response.headers.set(key, value);
        return response;
      }
      if (!['/proxy/prepare', '/proxy/submit', '/proxy/status', '/proxy/orders', '/proxy/orders/status'].includes(url.pathname)) return json({ message: 'No encontrado.' }, 404);
      if (url.pathname === '/proxy/status' && request.method === 'GET') {
        await authenticate(url, env);
        await env.DB.prepare('SELECT COUNT(*) AS count FROM quotes WHERE id=?').bind('__connection_check__').first();
        const capabilities = await factory(env).graphql('query QuoteConnection { shop { myshopifyDomain } currentAppInstallation { accessScopes { handle } } }', {});
        const ordersReady = env.ORDER_REQUESTS_ENABLED === 'true' && !!capabilities.currentAppInstallation?.accessScopes?.some(scope => scope.handle === 'write_orders');
        console.info(JSON.stringify({ event: 'quote_capabilities', code: ordersReady ? 'ORDER_REQUESTS_READY' : 'ORDER_REQUESTS_NOT_READY' }));
        return json({ ok: true, customerAuthenticated: true, database: true, shopify: true, enabled: env.QUOTE_ENABLED === 'true', ordersReady });
      }
      if (request.method !== 'POST' || url.pathname === '/proxy/status') return json({ message: 'Método no permitido.' }, 405);
      if (env.QUOTE_ENABLED !== 'true') throw new InputError('El envío de presupuestos todavía no está habilitado.', 503);
      if (!env.DB || !env.SHOPIFY_API_SECRET || !/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/.test(env.SHOPIFY_SHOP)) throw new Error('Missing configuration');
      const customer = await authenticate(url, env);
      if (!(request.headers.get('content-type') || '').startsWith('application/json')) throw new InputError('Contenido inválido.', 415);
      const reader = request.body?.getReader();
      if (!reader) throw new InputError('Contenido vacío.', 400);
      const chunks = []; let size = 0;
      while (true) { const { done, value } = await reader.read(); if (done) break; size += value.length; if (size > 65536) { await reader.cancel(); throw new InputError('Solicitud demasiado grande.', 413); } chunks.push(value); }
      const bytes = new Uint8Array(size); let offset = 0; for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
      let body; try { body = JSON.parse(new TextDecoder().decode(bytes)); } catch { throw new InputError('Contenido inválido.', 400); }
      if (!body || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(body.requestId || '')) throw new InputError('Identificador inválido.');
      const id = body.requestId, reference = `CBX-${id}`, db = env.DB, shopify = factory(env);
      if (url.pathname.startsWith('/proxy/orders')) {
        return await handleQuoteOrder(url.pathname, body, customer, env, shopify);
      }
      let row = await db.prepare('SELECT * FROM quotes WHERE id=?').bind(id).first();
      if (row && row.customer !== customer) throw new InputError('Solicitud no encontrada.', 404);
      if (url.pathname === '/proxy/prepare') {
        const payload = validate(body), hash = await digest(payload);
        if (row && row.payload_hash !== hash) throw new InputError('La solicitud cambió. Revisá nuevamente los importes.', 409);
        if (!row) {
          const inserted = await db.prepare(`INSERT OR IGNORE INTO quotes(id,customer,payload_hash,created)
            SELECT ?,?,?,? WHERE (SELECT COUNT(*) FROM quotes WHERE customer=? AND created>?)<20`).bind(id, customer, hash, Date.now(), customer, Date.now() - 3600000).run();
          if (!inserted.meta.changes) throw new InputError('Esperá unos minutos antes de volver a enviar.', 429);
          try {
            const prepared = await shopify.prepare(payload, customer, reference);
            await db.prepare("UPDATE quotes SET state='ready',input_json=?,summary_json=? WHERE id=?").bind(JSON.stringify(prepared.input), JSON.stringify(prepared.summary), id).run();
          } catch (e) {
            await db.prepare("UPDATE quotes SET state='failed' WHERE id=?").bind(id).run(); throw e;
          }
          row = await db.prepare('SELECT * FROM quotes WHERE id=?').bind(id).first();
        }
        if (row.state === 'ready' && Date.now() - row.created < 900000) return json({ state: 'ready', summary: JSON.parse(row.summary_json), requestId: id });
        if (row.state === 'confirmed') return json({ state: 'confirmed', name: row.draft_name });
        throw new InputError('Reiniciá la revisión de importes.', 409);
      }
      if (!row) throw new InputError('Primero revisá los importes.', 404);
      if (row.state === 'confirmed') return json({ state: 'confirmed', name: row.draft_name });
      if (row.state === 'creating' || row.state === 'uncertain') {
        const draft = await shopify.reconcile(reference);
        if (draft) {
          await db.prepare("UPDATE quotes SET state='confirmed',draft_name=?,input_json=NULL WHERE id=?").bind(draft.name, id).run();
          return json({ state: 'confirmed', name: draft.name });
        }
        return json({ state: 'pending', message: `Estamos verificando la solicitud ${reference}. Volvé a consultar; no la envíes de nuevo.` }, 202);
      }
      if (row.state !== 'ready' || Date.now() - row.created >= 900000) throw new InputError('La revisión venció. Actualizá los importes.', 409);
      const claim = await db.prepare("UPDATE quotes SET state='creating' WHERE id=? AND state='ready'").bind(id).run();
      if (!claim.meta.changes) return json({ state: 'pending', message: 'Solicitud en proceso. Volvé a consultar.' }, 202);
      try {
        const result = await shopify.create(JSON.parse(row.input_json));
        if (result.userErrors?.length && !result.draftOrder) {
          await db.prepare("UPDATE quotes SET state='failed',input_json=NULL WHERE id=?").bind(id).run();
          throw new InputError('Shopify no pudo crear el borrador. Contactanos para revisar la solicitud.', 422);
        }
        if (!result.draftOrder) throw new Error('Ambiguous response');
        await db.prepare("UPDATE quotes SET state='confirmed',draft_name=?,input_json=NULL WHERE id=?").bind(result.draftOrder.name, id).run();
        return json({ state: 'confirmed', name: result.draftOrder.name });
      } catch (e) {
        if (e instanceof InputError) throw e;
        await db.prepare("UPDATE quotes SET state='uncertain' WHERE id=? AND state='creating'").bind(id).run();
        return json({ state: 'pending', message: `Estamos verificando la solicitud ${reference}. Volvé a consultar sin repetir el pedido.` }, 202);
      }
    } catch (e) {
      const code = e instanceof ServiceError ? e.code : e instanceof InputError ? 'REQUEST_REJECTED' : 'SERVICE_UNAVAILABLE';
      // Never log request bodies, credentials, signed URLs or customer details.
      if (!(e instanceof InputError)) console.error(JSON.stringify({ event: 'quote_service_error', code }));
      return json({ code, message: e instanceof InputError || e instanceof ServiceError ? e.message : 'Servicio temporalmente no disponible. Tu selección se conserva.' }, e instanceof InputError ? e.status : 503);
    }
  } };
}
export default createWorker();

// New order requests are isolated from legacy drafts, which remain reconcilable.
async function handleQuoteOrder(path, body, customer, env, shopify) {
  const db = env.DB;
  const confirmed = row => json({ state: 'confirmed', requestId: row.id, orderId: row.order_id, name: row.order_name });
  const pending = row => json({ state: 'pending', requestId: row.id, message: `Estamos verificando tu pedido CBX-${row.id}. Volvé a consultar sin crear otra solicitud.` }, 202);
  let row = await db.prepare('SELECT * FROM quote_orders WHERE id=?').bind(body.requestId).first();
  if (row && row.customer !== customer) throw new InputError('Solicitud no encontrada.', 404);
  if (row?.state === 'confirmed') return confirmed(row);
  if (row && ['creating', 'uncertain'].includes(row.state)) {
    const order = await shopify.reconcileOrder(`CBX-${row.id}`, customer);
    if (!order) return pending(row);
    await db.prepare("UPDATE quote_orders SET state='confirmed',order_id=?,order_name=?,input_json=NULL WHERE id=?").bind(order.id, order.name, row.id).run();
    return confirmed({ ...row, order_id: order.id, order_name: order.name });
  }
  if (path === '/proxy/orders/status') {
    if (!row) return json({ state: 'not_found', message: 'El pedido todavía no se registró. Podés reintentar con el mismo identificador.' });
    if (row.state === 'failed') return json({ message: 'La solicitud no pudo crearse. Revisá tus datos e intentá nuevamente.', safeToRetry: true }, 422);
    return pending(row);
  }
  if (env.QUOTE_ARS_ON_PUBLISH === 'true') return json({ message: 'Actualizá la página y volvé a enviar la cotización. El nuevo proceso crea primero el borrador en USD y espera la revisión de Comprabox para crear el pedido en ARS.', safeToRetry: true }, 409);
  if (env.ORDER_REQUESTS_ENABLED !== 'true') return json({ message: 'La creación de pedidos de cotización todavía no está habilitada.', safeToRetry: true }, 503);
  const payload = validate(body), hash = await digest(payload);
  if (row) {
    if (row.payload_hash !== hash) throw new InputError('La solicitud cambió. Conservá su identificador y contactanos para revisarla.', 409);
    if (row.state === 'failed') return json({ message: 'Revisá los datos del pedido e intentá nuevamente.', safeToRetry: true }, 422);
    return pending(row);
  }
  const now = Date.now();
  const inserted = await db.prepare(`INSERT OR IGNORE INTO quote_orders(id,customer,payload_hash,created)
    SELECT ?,?,?,? WHERE (SELECT COUNT(*) FROM quote_orders WHERE customer=? AND created>?)<20
    AND NOT EXISTS(SELECT 1 FROM quote_orders WHERE customer=? AND payload_hash=? AND created>? AND state!='failed')`)
    .bind(body.requestId, customer, hash, now, customer, now - 3600000, customer, hash, now - 600000).run();
  if (!inserted.meta.changes) {
    const existing = await db.prepare("SELECT * FROM quote_orders WHERE customer=? AND payload_hash=? AND created>? AND state!='failed' ORDER BY created DESC LIMIT 1").bind(customer, hash, now - 600000).first();
    if (existing) return existing.state === 'confirmed' ? confirmed(existing) : pending(existing);
    // A concurrent request with this same UUID may have inserted another payload.
    const collision = await db.prepare('SELECT * FROM quote_orders WHERE id=?').bind(body.requestId).first();
    if (collision && (collision.customer !== customer || collision.payload_hash !== hash)) throw new InputError('Identificador de solicitud en uso.', 409);
    if (collision) return collision.state === 'confirmed' ? confirmed(collision) : pending(collision);
    return json({ message: 'Esperá unos minutos antes de enviar más solicitudes.', safeToRetry: true }, 429);
  }
  row = { id: body.requestId };
  let prepared;
  try { prepared = await shopify.prepareOrder(payload, customer, `CBX-${row.id}`); }
  catch (error) {
    await db.prepare("UPDATE quote_orders SET state='failed' WHERE id=? AND state='preparing'").bind(row.id).run();
    if (error instanceof InputError) return json({ message: error.message, safeToRetry: true }, error.status);
    throw error;
  }
  const claim = await db.prepare("UPDATE quote_orders SET state='creating',input_json=? WHERE id=? AND state='preparing'").bind(JSON.stringify(prepared.input), row.id).run();
  if (!claim.meta.changes) return pending(row);
  try {
    const result = await shopify.createOrder(prepared.input);
    if (result.userErrors?.length && !result.order) {
      await db.prepare("UPDATE quote_orders SET state='failed',input_json=NULL WHERE id=?").bind(row.id).run();
      return json(creationFailure(result.userErrors), 422);
    }
    if (!result.order?.id || !result.order.name) throw new Error('Ambiguous order creation response');
    await db.prepare("UPDATE quote_orders SET state='confirmed',order_id=?,order_name=?,input_json=NULL WHERE id=?").bind(result.order.id, result.order.name, row.id).run();
    return confirmed({ ...row, order_id: result.order.id, order_name: result.order.name });
  } catch {
    await db.prepare("UPDATE quote_orders SET state='uncertain' WHERE id=? AND state='creating'").bind(row.id).run();
    return pending(row);
  }
}
