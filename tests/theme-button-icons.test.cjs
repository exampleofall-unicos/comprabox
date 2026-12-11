const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { createRequire } = require('node:module');
const { JSDOM } = createRequire(resolve(__dirname, '../apps/quote-service/package.json'))('jsdom');
const script = readFileSync(resolve(__dirname, '../assets/theme-button-icons.js'), 'utf8');

test('theme button customization preserves account app controls on initial load and later renders', async () => {
  const dom = new JSDOM(`<template id="ThemeButtonDefaultIcon"><span><svg viewBox="0 0 24 24"><path d="M1 1h10"/></svg></span></template>
    <button class="button" id="store">Tienda</button>
    <section class="cbx-management" data-role="customer"><div id="app"><button class="button" aria-pressed="true">Todas</button></div></section>`,
    { url: 'https://example.com/', runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window, doc = w.document;
  const settings = doc.createElement('script');
  settings.dataset.buttonIconMode = 'all';
  Object.defineProperty(doc, 'currentScript', { value: settings });
  const nextFrame = () => new Promise(resolve => w.requestAnimationFrame(resolve));
  try {
    w.eval(script);
    assert.ok(doc.querySelector('#store').classList.contains('theme-button-managed'));
    assert.ok(doc.querySelector('#store .theme-button-icon'));
    assert.equal(doc.querySelector('.cbx-management .theme-button-managed'), null);
    assert.equal(doc.querySelector('.cbx-management .theme-button-icon'), null);
    doc.querySelector('#app').innerHTML = '<button class="button" aria-pressed="false">Termos</button><button class="button" aria-pressed="true">Vasos</button>';
    const native = doc.createElement('button');native.className = 'button';native.textContent = 'Otro botón de tienda';doc.body.append(native);
    await nextFrame();await nextFrame();
    assert.equal(doc.querySelectorAll('.cbx-management button').length, 2);
    assert.equal(doc.querySelector('.cbx-management .theme-button-managed'), null);
    assert.equal(doc.querySelector('.cbx-management .theme-button-icon'), null);
    assert.equal(doc.querySelector('.cbx-management [aria-pressed="true"]').textContent, 'Vasos');
    assert.ok(native.classList.contains('theme-button-managed'));
    assert.ok(native.querySelector('.theme-button-icon'));
  } finally { w.close(); }
});
