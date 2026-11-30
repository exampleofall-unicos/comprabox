const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { createRequire } = require('node:module');
const dependencies = createRequire(resolve(__dirname, '../apps/quote-service/package.json'));
const { JSDOM } = dependencies('jsdom');
const { Liquid } = dependencies('liquidjs');

async function render(customer, cart_preview = true, form = {}) {
  const engine = new Liquid({ root: resolve(__dirname, '../snippets'), extname: '.liquid', globals: { customer } });
  const body = await engine.renderFile('contact-quote-form-body', {
    cart_preview, form, form_id: 'review', section: { settings: { draft_requests_enabled: true } },
    provinces: ['Buenos Aires'], products: ['Termos'], personalization_options: ['No'],
  });
  return new JSDOM(`<form>${body}</form>`);
}

test('profile fields disappear independently and only missing values remain required', async () => {
  for (let bits = 0; bits < 8; bits++) {
    const customer = { id: 42, ...(bits & 1 ? { first_name: 'Ana', last_name: 'Pérez' } : {}),
      ...(bits & 2 ? { email: 'ana@example.com' } : {}), ...(bits & 4 ? { phone: '+5491112345678' } : {}) };
    const dom = await render(customer);
    try {
      for (const [name, mask, type] of [['name', 1, 'text'], ['email', 2, 'email'], ['phone', 4, 'tel']]) {
        const input = dom.window.document.querySelector(`[name="contact[${name}]"]`);
        assert.equal(input.type, bits & mask ? 'hidden' : type, `${bits}: ${name}`);
        assert.equal(input.required, !(bits & mask), `${bits}: ${name}`);
      }
    } finally { dom.window.close(); }
  }
});

test('default address phone is reused and profile text is escaped safely', async () => {
  const dom = await render({ id: 42, first_name: '"><img src=x onerror=alert(1)>', default_address: { phone: '+5491112345678' } });
  try {
    assert.equal(dom.window.document.querySelector('img'), null);
    const phone = dom.window.document.querySelector('[name="contact[phone]"]');
    assert.equal(phone.type, 'hidden'); assert.equal(phone.value, '+5491112345678');
  } finally { dom.window.close(); }
});

test('guests and the general contact page keep visible required contact fields', async () => {
  for (const [customer, preview] of [[null, true], [{ id: 42, first_name: 'Ana', email: 'ana@example.com', phone: '+5491112345678' }, false]]) {
    const dom = await render(customer, preview);
    try {
      for (const name of ['name', 'email', 'phone']) {
        const field = dom.window.document.querySelector(`[name="contact[${name}]"]`);
        assert.notEqual(field.type, 'hidden'); assert.equal(field.required, true);
      }
    } finally { dom.window.close(); }
  }
});

test('cart quotes never fall back to contact mail; general contact keeps its native form', async () => {
  const content = readFileSync(resolve(__dirname, '../snippets/contact-quote-content.liquid'), 'utf8')
    .replace(/{% style %}/g, '<style>').replace(/{% endstyle %}/g, '</style>')
    .replace(/{% form 'contact',([^%]+)%}/g, (_, args) => `<form action="/contact" ${args.includes('data-quote-submit') ? 'data-quote-submit' : ''}>`)
    .replace(/{% endform %}/g, '</form>');
  for (const [customer, enabled, preview, orders, contacts] of [
    [null, true, true, false, 0], [null, false, true, false, 0],
    [{ id: 42 }, false, true, false, 0], [{ id: 42 }, true, true, true, 0],
    [{ id: 42 }, true, false, false, 1], [null, false, false, false, 1],
    [null, false, undefined, false, 1],
  ]) {
    const engine = new Liquid({ root: resolve(__dirname, '../snippets'), extname: '.liquid', globals: { customer } });
    const dom = new JSDOM(await engine.parseAndRender(content, { cart_preview: preview, form: {}, section: { id: 'review', settings: { draft_requests_enabled: enabled } } }));
    try {
      assert.equal(dom.window.document.querySelectorAll('form[action="/contact"]').length, contacts);
      assert.equal(!!dom.window.document.querySelector('form[data-quote-submit]'), orders);
      if (preview && !customer) assert.match(dom.window.document.body.textContent, /Ingresá a tu cuenta|Iniciá sesión/);
      if (preview && customer && !enabled) assert.match(dom.window.document.body.textContent, /no está disponible/);
    } finally { dom.window.close(); }
  }
});

test('business profile hides stored company, CUIT, province and WhatsApp without changing general contact', async () => {
  const customer = { id: 42, first_name: 'Ana', email: 'ana@example.com', metafields: { custom: { comprabox_quote_profile: { value: { company: 'Empresa', cuit: '20-12345678-9', province: 'Buenos Aires', phone: '+5491112345678' } } } } };
  for (const preview of [true, false]) {
    const dom = await render(customer, preview);
    try {
      for (const key of ['Empresa', 'CUIT', 'Provincia', 'phone']) {
        const field = dom.window.document.querySelector(`[name="contact[${key}]"]`);
        assert.equal(field.type === 'hidden', preview, key);
      }
    } finally { dom.window.close(); }
  }
});

test('the app-owned profile is readable in the theme through its resolved namespace', async () => {
  const dom = await render({ id: 42, metafields: { 'app--451573645313': { quote_profile: { value: { company: 'Empresa de cuenta', province: 'Córdoba', phone: '+5491112345678' } } } } });
  try {
    assert.equal(dom.window.document.querySelector('[name="contact[Empresa]"]').value, 'Empresa de cuenta');
    assert.equal(dom.window.document.querySelector('[name="contact[Provincia]"]').type, 'hidden');
    assert.equal(dom.window.document.querySelector('[name="contact[CUIT]"]').type, 'text');
  } finally { dom.window.close(); }
});
