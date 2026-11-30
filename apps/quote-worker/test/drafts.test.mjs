import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { createHmac } from 'node:crypto';
import { createWorker, Shopify } from '../src/worker.mjs';
import { paymentDeadline, sessionIdentity, DAY } from '../src/quote-domain.mjs';
import { handleDraftRequest, expireQuotes } from '../src/draft-flow.mjs';

const id = 'b33f316e-3ffa-4b08-bcbb-d862858e6688';
const other = 'c33f316e-3ffa-4b08-bcbb-d862858e6688';
const draftId = 'gid://shopify/DraftOrder/1';
const env = { SHOPIFY_SHOP: 'test.myshopify.com', SHOPIFY_API_SECRET: 'test-secret', SHOPIFY_CLIENT_ID: 'test-client', QUOTE_ENABLED: 'true', DRAFT_REQUESTS_ENABLED: 'true', QUOTE_EMAILS_READY: 'true' };
const payload = { requestId: id, lines: [{ id: '123', quantity: 3 }], contact: { name: 'Cliente', email: 'cliente@example.com', phone: '+5491112345678', paymentMethod: 'Transferencia en USDT' } };
const jwt = (claims, secret = env.SHOPIFY_API_SECRET) => {
  const data = [Buffer.from(JSON.stringify({ alg: 'HS256' })).toString('base64url'), Buffer.from(JSON.stringify({ aud: env.SHOPIFY_CLIENT_ID, dest: `https://${env.SHOPIFY_SHOP}`, iss: `https://${env.SHOPIFY_SHOP}/admin`, nbf: Math.floor(Date.now() / 1000) - 5, exp: Math.floor(Date.now() / 1000) + 60, ...claims })).toString('base64url')].join('.');
  return `${data}.${createHmac('sha256', secret).update(data).digest('base64url')}`;
};
function fixture(config = {}) {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(readFileSync(new URL('../migrations/0003_draft_requests.sql', import.meta.url), 'utf8'));
  const DB = { prepare(sql) { let values = []; const statement = {
    bind(...args) { values = args; return statement; },
    async first() { return sqlite.prepare(sql).get(...values) || null; },
    async all() { return { results: sqlite.prepare(sql).all(...values) }; },
    async run() { return { meta: { changes: Number(sqlite.prepare(sql).run(...values).changes) } }; },
  }; return statement; } };
  const native = { id: draftId, name: '#D1', status: 'OPEN', customAttributes: [{ key: 'Medio de pago elegido', value: payload.contact.paymentMethod }], customer: { id: 'gid://shopify/Customer/42', displayName: 'Cliente' }, totalPriceSet: { presentmentMoney: { amount: '36', currencyCode: 'USD' } }, lineItems: { nodes: [{ title: 'Termo', quantity: 3, variant: { id: 'gid://shopify/ProductVariant/123' }, customAttributes: [] }], pageInfo: { hasNextPage: false } }, paymentTerms: null, order: null };
  let creates = 0, notices = 0, rate = 1500, price = 1200;
  const api = {
    fetch: async () => Response.json({ blue: { value_sell: rate } }),
    prepare: async (p, customer, reference, options) => {
      assert.deepEqual(options, { usd: true });
      return { contact: { ...p.contact, phone: payload.contact.phone, email: payload.contact.email }, input: { customAttributes: [], tags: [reference] }, summary: { currency: 'USD', rate, total: price * p.lines[0].quantity, totalArs: price * rate * p.lines[0].quantity, lines: p.lines.map(line => ({ ...line, title: 'Termo', unitPrice: price })) } };
    },
    create: async input => { creates++; assert.equal(input.visibleToCustomer, false); assert.equal(input.transactions, undefined); return { draftOrder: { id: draftId, name: '#D1' } }; },
    reconcile: async () => null,
    graphql: async (query, variables) => {
      if (query.includes('query CompraboxDraft(')) return { draftOrder: structuredClone(native) };
      if (query.includes('CompraboxTerms')) return { paymentTermsTemplates: [{ id: 'gid://shopify/PaymentTermsTemplate/1', paymentTermsType: 'FIXED' }, { id: 'gid://shopify/PaymentTermsTemplate/2', paymentTermsType: 'FULFILLMENT' }] };
      if (query.includes('CompraboxDraftTerms')) {
        native.paymentTerms = { paymentTermsType: variables.input.paymentTerms.paymentSchedules ? 'FIXED' : 'FULFILLMENT', paymentSchedules: { nodes: variables.input.paymentTerms.paymentSchedules || [] } };
        return { draftOrderUpdate: { draftOrder: { id: draftId }, userErrors: [] } };
      }
      if (query.includes('CompraboxBudget')) return { metafieldsSet: { userErrors: [] } };
      if (query.includes('CompraboxDraftNotice')) { notices++; native.invoiceSentAt = new Date().toISOString(); return { draftOrderInvoiceSend: { draftOrder: { id: draftId }, userErrors: [] } }; }
      throw new Error(`Unexpected query ${query}`);
    },
  };
  const settings = { ...env, ...config, DB };
  const call = (path, body, customer = '42') => handleDraftRequest(new Request(`https://worker.example/api/customer/${path}`, { method: body ? 'POST' : 'GET', ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}) }), settings, api, { customer });
  const issue = body => handleDraftRequest(new Request('https://worker.example/api/admin/issue', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ requestId: other, id: draftId, ...body }) }), settings, api, { admin: true });
  const publish = () => {
    const due = new Date(Date.now() - DAY).toISOString();
    sqlite.prepare("INSERT INTO quote_publications(artifact_id,draft_id,customer,issue_id,state,snapshot_json,due_at,updated) VALUES(?,?,?,?,'issued',?,?,?)").run(draftId, draftId, '42', other, JSON.stringify({ total: 3600, totalArs: 5400000, rate: 1500, dueAt: due, paymentMethod: payload.contact.paymentMethod }), due, Date.now());
  };
  return { sqlite, api, native, settings, call, issue, publish, creates: () => creates, notices: () => notices, price: value => { price = value; }, rate: value => { rate = value; }, close: () => sqlite.close() };
}

test('default payment term is exactly 24 continuous hours; all alternatives have explicit deadlines', () => {
  const sent = '2026-11-30T15:23:45.000Z';
  assert.equal(paymentDeadline('HOURS_24', sent), '2026-12-01T15:23:45.000Z');
  for (const days of [7, 15, 30]) assert.equal(Date.parse(paymentDeadline(`NET_${days}`, sent)) - Date.parse(sent), days * DAY);
  assert.equal(paymentDeadline('RECEIPT', sent), sent);
  assert.equal(paymentDeadline('FULFILLMENT', sent), null);
  assert.throws(() => paymentDeadline('FIXED', sent, '2026-11-29'), /futura/);
});

test('JWT separates customer and staff identities, rejects tampering, expiry, wrong shop and audience', async () => {
  const request = token => new Request('https://worker.example', { headers: { authorization: `Bearer ${token}` } });
  assert.deepEqual(await sessionIdentity(request(jwt({ sub: 'gid://shopify/Customer/42' })), env, 'customer'), { customer: '42' });
  assert.deepEqual(await sessionIdentity(request(jwt({ sub: '42' })), env, 'admin'), { admin: true });
  for (const claims of [{ sub: '42' }, { sub: 'gid://shopify/Customer/42', exp: 1 }, { sub: 'gid://shopify/Customer/42', aud: 'other' }, { sub: 'gid://shopify/Customer/42', dest: 'https://other.myshopify.com' }]) await assert.rejects(sessionIdentity(request(jwt(claims)), env, 'customer'), /sesión/);
  await assert.rejects(sessionIdentity(request(jwt({ sub: '42' }, 'wrong')), env, 'admin'), /sesión/);
  await assert.rejects(sessionIdentity(request(jwt({ sub: 'gid://shopify/Customer/42' })), env, 'admin'), /sesión/);
});

test('preparation creates nothing; acceptance creates one hidden native draft and retries return its receipt', async () => {
  const f = fixture(); try {
    const prepared = await (await f.call('prepare', payload)).json();
    assert.equal(prepared.summary.total, 3600); assert.equal(f.creates(), 0);
    const results = await Promise.all([f.call('submit', { requestId: id, token: prepared.token }), f.call('submit', { requestId: id, token: prepared.token })]);
    assert.equal(f.creates(), 1);
    assert.ok((await Promise.all(results.map(r => r.json()))).some(r => r.draftId === draftId));
    const receipt = await (await f.call('status', { requestId: id })).json();
    assert.equal(receipt.draftId, draftId);
    assert.equal(f.sqlite.prepare('SELECT input_json FROM draft_requests').get().input_json, null);
    assert.equal(f.notices(), 0);
  } finally { f.close(); }
});

test('price or FX drift requires fresh acceptance before Shopify receives a creation call', async () => {
  const f = fixture(); try {
    const prepared = await (await f.call('prepare', payload)).json();
    f.price(1300); f.rate(1600);
    const changed = await (await f.call('submit', { requestId: id, token: prepared.token })).json();
    assert.equal(changed.state, 'ready'); assert.equal(changed.summary.changed, true); assert.equal(changed.summary.total, 3900); assert.equal(f.creates(), 0);
    assert.equal((await (await f.call('submit', { requestId: id, token: changed.token })).json()).state, 'confirmed');
    assert.equal(f.creates(), 1);
  } finally { f.close(); }
});

test('lost mutation response reconciles by native reference and never creates the draft twice', async () => {
  const f = fixture(); let attempts = 0;
  try {
    f.api.create = async () => { attempts++; throw new Error('timeout'); };
    const prepared = await (await f.call('prepare', payload)).json();
    assert.equal((await f.call('submit', { requestId: id, token: prepared.token })).status, 202);
    f.api.reconcile = async () => ({ id: draftId, name: '#D1' });
    assert.equal((await (await f.call('status', { requestId: id })).json()).draftId, draftId);
    assert.equal(attempts, 1);
  } finally { f.close(); }
});

test('ownership is checked on status and source; disabling submissions retains status recovery', async () => {
  const f = fixture(); try {
    await f.call('prepare', payload);
    await assert.rejects(f.call('status', { requestId: id }, '99'), e => e.status === 404);
    await assert.rejects(f.call('prepare', { requestId: other, sourceId: draftId }, '99'), e => e.status === 404);
    f.settings.QUOTE_ENABLED = 'false'; f.settings.DRAFT_REQUESTS_ENABLED = 'false';
    assert.equal((await (await f.call('status', { requestId: id })).json()).state, 'ready');
    await assert.rejects(f.call('prepare', payload), e => e.status === 503);
  } finally { f.close(); }
});

test('expired unpaid quotation creates a new draft request with the same products and quantities, never mutates the source', async () => {
  const f = fixture(); try {
    f.publish();
    const prepared = await (await f.call('prepare', { requestId: id, sourceId: draftId })).json();
    assert.deepEqual(prepared.summary.lines.map(({ id, quantity }) => ({ id, quantity })), payload.lines);
    assert.equal(f.sqlite.prepare('SELECT source_id FROM draft_requests').get().source_id, draftId);
    const duplicate = await (await f.call('prepare', { requestId: other, sourceId: draftId })).json();
    assert.equal(duplicate.requestId, id);
    f.native.order = { fullyPaid: true };
    await assert.rejects(f.call('submit', { requestId: id, token: prepared.token }), e => e.status === 409);
    assert.equal(f.creates(), 0);
  } finally { f.close(); }
});

test('requote revalidates the latest quantities and current product prices before accepting', async () => {
  const f = fixture(); try {
    f.publish();
    const prepared = await (await f.call('prepare', { requestId: id, sourceId: draftId })).json();
    f.native.lineItems.nodes[0].quantity = 6; f.price(1800);
    const result = await (await f.call('submit', { requestId: id, token: prepared.token })).json();
    assert.equal(result.state, 'ready'); assert.equal(result.summary.changed, true);
    assert.equal(result.summary.lines[0].quantity, 6); assert.equal(result.summary.total, 10800);
    assert.equal(f.creates(), 0);
  } finally { f.close(); }
});

test('editing native terms postpones expiry without changing the snapshotted exchange rate', async () => {
  const f = fixture(); try {
    f.publish();
    const due = new Date(Date.now() + 7 * DAY).toISOString();
    f.native.paymentTerms = { paymentTermsType: 'NET', dueInDays: 7, paymentSchedules: { nodes: [{ dueAt: due, completedAt: null, balanceDue: { amount: '36' } }] } };
    await expireQuotes(f.settings, f.api);
    const quote = (await (await f.call(`quote?id=${encodeURIComponent(draftId)}`)).json()).quote;
    assert.equal(quote.state, 'issued'); assert.equal(quote.snapshot.dueAt, due); assert.equal(quote.snapshot.rate, 1500); assert.equal(f.notices(), 0);
  } finally { f.close(); }
});

test('only issued unpaid quotes expire; paid, partial and cancelled do not expose Recotizar or send an expiry email', async () => {
  for (const order of [{ fullyPaid: true }, { displayFinancialStatus: 'PARTIALLY_PAID' }, { cancelledAt: new Date().toISOString() }]) {
    const f = fixture(); try {
      f.publish(); f.native.order = order;
      await expireQuotes(f.settings, f.api);
      assert.equal(f.notices(), 0);
      const quote = await (await f.call(`quote?id=${encodeURIComponent(draftId)}`)).json();
      assert.equal(quote.quote.canRequote, false); assert.notEqual(quote.quote.state, 'expired');
    } finally { f.close(); }
  }
  const f = fixture(); try {
    const quote = await (await f.call(`quote?id=${encodeURIComponent(draftId)}`)).json();
    assert.equal(quote.quote.state, 'unissued');
    await expireQuotes(f.settings, f.api); assert.equal(f.notices(), 0);
  } finally { f.close(); }
});

test('expiry sends one native notification; repeated schedule does not reprice or send again', async () => {
  const f = fixture(); try {
    f.publish(); await expireQuotes(f.settings, f.api); f.rate(2000); await expireQuotes(f.settings, f.api);
    assert.equal(f.notices(), 1);
    const quote = (await (await f.call(`quote?id=${encodeURIComponent(draftId)}`)).json()).quote;
    assert.equal(quote.state, 'expired'); assert.equal(quote.snapshot.rate, 1500); assert.equal(quote.snapshot.totalArs, 5400000);
  } finally { f.close(); }
});

test('issuing a reviewed budget snapshots USD/ARS and starts 24 hours once, with native terms', async () => {
  const f = fixture(); try {
    const prepared = await (await f.call('prepare', payload)).json();
    await f.call('submit', { requestId: id, token: prepared.token });
    const before = Date.now();
    const result = await (await f.issue()).json();
    assert.equal(result.state, 'issued'); assert.equal(Date.parse(result.snapshot.dueAt) - Date.parse(result.snapshot.issuedAt), DAY);
    assert.ok(Date.parse(result.snapshot.issuedAt) >= before);
    assert.equal(result.snapshot.total, 3600); assert.equal(result.snapshot.totalArs, 5400000);
    await f.issue(); assert.equal(f.notices(), 1);
    assert.equal(f.native.paymentTerms.paymentTermsType, 'FIXED');
  } finally { f.close(); }
});

test('staff authorization exchanges the ID token for online access; no fallback to app-wide privileges', async () => {
  const client = new Shopify(env, async (url, options) => {
    assert.equal(options.body.get('requested_token_type'), 'urn:shopify:params:oauth:token-type:online-access-token');
    return Response.json({ access_token: 'staff-token', associated_user: { id: 42 } });
  });
  await client.authorizeStaff(new Request('https://worker.example', { headers: { authorization: 'Bearer token' } }));
  assert.equal(client.token, 'staff-token');
  const denied = new Shopify(env, async () => new Response(null, { status: 403 }));
  await assert.rejects(denied.authorizeStaff(new Request('https://worker.example', { headers: { authorization: 'Bearer token' } })), e => e.status === 403);
  assert.equal(denied.token, undefined);
});

test('public endpoints reject unsigned and customer-as-admin requests before Shopify is called', async () => {
  const worker = createWorker(() => assert.fail('Must authenticate first'));
  const response = await worker.fetch(new Request('https://worker.example/api/admin/quote?id=1', { headers: { authorization: `Bearer ${jwt({ sub: 'gid://shopify/Customer/42' })}` } }), env);
  assert.equal(response.status, 401);
  assert.equal((await worker.fetch(new Request('https://worker.example/proxy/drafts/status', { method: 'POST' }), env)).status, 401);
});

test('commercial publication works without invoice or native payment terms and expires only in the panel', async () => {
  const f = fixture({ QUOTE_COMMERCIAL_ONLY: 'true', QUOTE_EMAILS_READY: 'false' });
  try {
    const prepared = await (await f.call('prepare', payload)).json(); await f.call('submit', { requestId: id, token: prepared.token });
    const original = f.api.graphql;
    f.api.graphql = async (query, variables) => {
      assert.doesNotMatch(query, /InvoiceSend|CompraboxTerms|CompraboxDraftTerms|paymentTermsUpdate/);
      return original(query, variables);
    };
    const result = await (await f.issue({ delivery: 'panel' })).json();
    assert.equal(result.state, 'issued'); assert.equal(result.snapshot.termsSource, 'commercial'); assert.equal(f.notices(), 0);
    const due = new Date(Date.now() - DAY).toISOString();
    f.sqlite.prepare('UPDATE quote_publications SET due_at=?').run(due);
    await expireQuotes(f.settings, f.api);
    const quote = (await (await f.call(`quote?id=${encodeURIComponent(draftId)}`)).json()).quote;
    assert.equal(quote.state, 'expired'); assert.equal(quote.canRequote, true); assert.equal(f.notices(), 0);
    f.native.commercial = { value: JSON.stringify({ state: 'closed' }) };
    const closed = (await (await f.call(`quote?id=${encodeURIComponent(draftId)}`)).json()).quote;
    assert.equal(closed.state, 'closed'); assert.equal(closed.canRequote, false);
  } finally { f.close(); }
});
