import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadProfile, saveProfile, validateProfile } from '../extensions/quote-profile/src/profile-api.mjs';
const profile = { company: 'Empresa', cuit: '20-12345678-9', province: 'Buenos Aires', phone: '+54 9 11 1234-5678' };

test('business profile validates province, optional CUIT and international WhatsApp', () => {
  assert.equal(validateProfile(profile).phone, '+5491112345678');
  assert.equal(validateProfile({ ...profile, cuit: '' }).cuit, '');
  for (const bad of [{ phone: '111' }, { province: 'Unknown' }, { cuit: '123' }, { company: '\n' }]) assert.throws(() => validateProfile({ ...profile, ...bad }));
});
test('profile reads and writes use authenticated Customer Account API and compareDigest prevents stale overwrites', async () => {
  const calls = [];
  const fetcher = async (url, options) => {
    assert.equal(url, 'shopify:customer-account/api/2026-10/graphql.json');
    const body = JSON.parse(options.body); calls.push(body);
    return Response.json({ data: body.query.startsWith('query')
      ? { customer: { id: 'gid://shopify/Customer/42', metafield: { value: JSON.stringify(profile), compareDigest: 'original' } } }
      : { metafieldsSet: { metafields: [{ compareDigest: 'updated' }], userErrors: [] } } });
  };
  const current = await loadProfile(fetcher);
  const saved = await saveProfile(current, profile, fetcher);
  assert.equal(calls[1].variables.metafields[0].ownerId, current.customerId);
  assert.equal(calls[1].variables.metafields[0].compareDigest, 'original');
  assert.equal(saved.compareDigest, 'updated');
  await assert.rejects(saveProfile(current, profile, async () => Response.json({ data: { metafieldsSet: { metafields: [], userErrors: [{ code: 'INVALID_COMPARE_DIGEST' }] } } })), /No se guardaron/);
});
