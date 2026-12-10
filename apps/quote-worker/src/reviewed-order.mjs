import { InputError, cents, creationFailure, hash } from './quote-domain.mjs';

const money = value => ({ amount: (value / 100).toFixed(2), currencyCode: 'ARS' });
const bag = value => ({ shopMoney: money(value), presentmentMoney: money(value) });
export function reviewedOrderInput(draft, snapshot, reference) {
  if (draft.currencyCode !== 'USD' || draft.order || !draft.customer?.id || !draft.lines.length) throw new InputError('La creación en pesos requiere un borrador en USD con cliente.');
  if (snapshot.total !== draft.total || !Number.isFinite(snapshot.rate) || snapshot.rate <= 0 || !Number.isSafeInteger(snapshot.totalArs)) throw new InputError('El presupuesto cambió. Revisalo antes de crear el pedido.');
  let subtotal = 0;
  const lineItems = draft.lines.map(line => {
    const price = line.originalUnitPriceSet?.presentmentMoney;
    if (price?.currencyCode !== 'USD' || !Number.isSafeInteger(line.quantity) || line.quantity < 1) throw new InputError('Revisá las cantidades y precios del borrador.');
    cents(price.amount);
    const unit = Math.round(Number(price.amount) * snapshot.rate * 100);
    if (!Number.isSafeInteger(unit) || !Number.isSafeInteger(unit * line.quantity) || !Number.isSafeInteger(subtotal + unit * line.quantity)) throw new InputError('El importe supera el límite permitido.');
    subtotal += unit * line.quantity;
    return { ...(line.variant?.id ? { variantId: line.variant.id } : { title: line.title }), quantity: line.quantity,
      priceSet: bag(unit), taxable: false, properties: (line.customAttributes || []).map(({ key, value }) => ({ name: key, value })) };
  });
  const adjustment = snapshot.totalArs - subtotal;
  if (adjustment > 0) lineItems.push({ title: 'Cargos y ajustes del presupuesto', quantity: 1, priceSet: bag(adjustment), taxable: false });
  return { customer: { toAssociate: { id: draft.customer.id } }, currency: 'ARS', presentmentCurrency: 'ARS', financialStatus: 'PENDING',
    sourceIdentifier: reference, tags: ['COTIZACION_WEB', reference], taxesIncluded: true, taxLines: [],
    note: `Presupuesto revisado ${draft.name} en USD. Pago a coordinar externamente con Comprabox.`,
    customAttributes: [...draft.customAttributes, { key: 'Borrador USD', value: draft.id }, { key: 'Cotización ARS/USD', value: String(snapshot.rate) }],
    metafields: [{ namespace: 'comprabox', key: 'budget', type: 'json', value: JSON.stringify(snapshot) }], lineItems,
    ...(adjustment < 0 ? { discountCode: { itemFixedDiscountCode: { code: 'AJUSTE_PRESUPUESTO', amountSet: bag(-adjustment) } } } : {}) };
}

export async function reviewedOrder(db, shopify, draft, snapshot, options = {}) {
  const input = reviewedOrderInput(draft, snapshot, 'pending');
  const fingerprint = await hash({ total: snapshot.total, ars: snapshot.totalArs, rate: snapshot.rate, lines: input.lineItems, discount: input.discountCode || null });
  await db.prepare("INSERT OR IGNORE INTO reviewed_orders(draft_id,reference,customer,state,input_hash,usd_total,ars_total,rate,updated) VALUES(?,?,?,'ready',?,?,?,?,?)")
    .bind(draft.id, `CBX-ARS-${crypto.randomUUID()}`, draft.customer.id.split('/').pop(), fingerprint, snapshot.total, snapshot.totalArs, snapshot.rate, Date.now()).run();
  let row = await db.prepare('SELECT * FROM reviewed_orders WHERE draft_id=?').bind(draft.id).first();
  if (row.customer !== draft.customer.id.split('/').pop()) throw new InputError('El cliente del borrador cambió. Revisá el pedido vinculado.', 409);
  const confirmed = value => ({ state: 'confirmed', id: value.order_id, name: value.order_name, currency: 'ARS', total: value.ars_total, stale: value.input_hash !== fingerprint });
  if (row.state === 'confirmed') return confirmed(row);
  if (row.state === 'rejected' && options.retryRejected === false) return { state: 'blocked', code: row.failure_code, message: row.failure_code === 'SHOP_DORMANT' ? creationFailure([{ message: 'dormant shop' }]).message : 'La solicitud en USD se conserva; Comprabox debe revisar la creación pendiente en ARS.' };
  if (['creating', 'uncertain'].includes(row.state)) {
    const found = await shopify.reconcileOrder(row.reference, row.customer);
    if (!found) return { state: 'pending', message: 'La creación en ARS se está verificando. No se repetirá la solicitud.' };
    await db.prepare("UPDATE reviewed_orders SET state='confirmed',order_id=?,order_name=?,updated=? WHERE draft_id=?").bind(found.id, found.name, Date.now(), draft.id).run();
    return confirmed({ ...row, order_id: found.id, order_name: found.name });
  }
  const claim = await db.prepare("UPDATE reviewed_orders SET state='creating',input_hash=?,usd_total=?,ars_total=?,rate=?,failure_code=NULL,updated=? WHERE draft_id=? AND state IN ('ready','rejected')")
    .bind(fingerprint, snapshot.total, snapshot.totalArs, snapshot.rate, Date.now(), draft.id).run();
  if (!claim.meta.changes) return { state: 'pending', message: 'La creación en ARS está en proceso.' };
  input.sourceIdentifier = row.reference; input.tags = ['COTIZACION_WEB', row.reference];
  try {
    const result = await (options.createOrder ? options.createOrder(input) : shopify.createReviewedOrder(input));
    if (!result.order && result.userErrors?.length) {
      const failure = creationFailure(result.userErrors);
      await db.prepare("UPDATE reviewed_orders SET state='rejected',failure_code=?,updated=? WHERE draft_id=?").bind(failure.code, Date.now(), draft.id).run();
      return { state: 'blocked', code: failure.code, message: failure.message };
    }
    if (!result.order?.id || !result.order.name) throw new Error('Ambiguous order creation');
    await db.prepare("UPDATE reviewed_orders SET state='confirmed',order_id=?,order_name=?,updated=? WHERE draft_id=?").bind(result.order.id, result.order.name, Date.now(), draft.id).run();
    return confirmed({ ...row, input_hash: fingerprint, ars_total: snapshot.totalArs, order_id: result.order.id, order_name: result.order.name });
  } catch (error) {
    const definitive = error instanceof InputError;
    await db.prepare('UPDATE reviewed_orders SET state=?,failure_code=?,updated=? WHERE draft_id=?').bind(definitive ? 'rejected' : 'uncertain', definitive ? 'STAFF_PERMISSION' : 'VERIFYING', Date.now(), draft.id).run();
    return { state: definitive ? 'blocked' : 'pending', message: definitive ? error.message : 'La creación en ARS se está verificando. Conservamos el borrador en USD.' };
  }
}
