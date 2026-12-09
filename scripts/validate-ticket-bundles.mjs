import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const prefix = 'WILDONES_AUREVA_2026_';
const changes = {
  [prefix + 'DRINK_PACKAGE_PRICE_CENTS']: '5500',
  [prefix + 'DRINK_PACKAGE_CREDITS']: '6',
  [prefix + 'LATE_STAY_PRICE_CENTS']: '2000',
  [prefix + 'LATE_STAY_DEPARTURE_TIME']: '10:00 AM'
};
const previous = new Map(Object.keys(changes).map(key => [key, process.env[key]]));
try {
  Object.assign(process.env, changes);
  const { selectBundledAddons, addonSubtotal, bundleTypes, verifyBundleSnapshot } =
    await import('../netlify/functions/_bundled-addons.mjs');
  const event = 'aureva-2026';
  const { aurevaVipOffer, isAurevaVipBundle, aurevaVipUpgrade } = await import('../netlify/functions/_addons.mjs');
  const none = selectBundledAddons(event, []);
  const drink = selectBundledAddons(event, ['drink_package']);
  const late = selectBundledAddons(event, ['late_stay']);
  const both = selectBundledAddons(event, ['late_stay', 'drink_package']);

  assert.equal(none.length, 0);
  assert.equal(addonSubtotal(none), 0);
  assert.equal(drink.length, 1);
  assert.equal(drink[0].priceCents, 5500);
  assert.equal(drink[0].credits, 6);
  assert.equal(late[0].departureTime, '10:00 AM');
  assert.equal(late[0].priceCents, 2000);
  assert.deepEqual(both.map(x => x.addonType), ['drink_package', 'late_stay']);
  assert.equal(bundleTypes(both), 'drink_package,late_stay');
  assert.equal(addonSubtotal(both), 7500);
  assert.equal(isAurevaVipBundle(event, both), true);
  assert.equal(isAurevaVipBundle(event, drink), false);
  assert.equal(isAurevaVipBundle('nocturne-2026', both), false);
  assert.equal(aurevaVipOffer(event, null), null);
  process.env[prefix + 'DRINK_PACKAGE_PRICE_CENTS'] = '7500';
  process.env[prefix + 'LATE_STAY_PRICE_CENTS'] = '2500';
  for (const [admission,total] of [[5500,15500],[6500,16500],[7500,17500]]) {
    assert.equal(aurevaVipOffer(event, admission).priceCents,total);
  }
  const ticket={eventId:event,ticketId:'admission-1',userId:'guest-1',status:'paid',ticketPriceCents:5500};
  const now=Date.parse('2027-01-12T00:00:00-10:00');
  const ent=type=>({eventId:event,ticketId:ticket.ticketId,userId:ticket.userId,addonType:type,status:'active'});
  const quote=(records,t=ticket,at=now)=>aurevaVipUpgrade(event,t,records,null,at);
  assert.equal(quote([]).priceCents,10000);
  assert.equal(quote([ent('drink_package')]).priceCents,2500);
  assert.equal(quote([ent('late_stay')]).priceCents,7500);
  assert.equal(quote([ent('drink_package'),ent('late_stay')]).state,'complete');
  assert.equal(quote([ent('drink_package'),ent('late_stay')]).priceCents,0);
  assert.equal(quote([],{...ticket,ticketPriceCents:7500}).priceCents,10000);
  assert.equal(quote([],{...ticket,status:'refunded'}),null);
  assert.equal(quote([{...ent('drink_package'),status:'refunded'}]).state,'protected');
  assert.equal(quote([{...ent('late_stay'),status:'disputed'}]).state,'protected');
  assert.equal(quote([{...ent('late_stay'),userId:'wrong'}]).state,'protected');
  assert.equal(quote([],ticket,Date.parse('2027-01-24T03:00:00-10:00')).state,'unavailable');
  process.env[prefix + 'LATE_STAY_PRICE_CENTS'] = '';
  assert.equal(quote([]).state,'unavailable');
  assert.equal(aurevaVipOffer(event,5500),null);
  process.env[prefix + 'DRINK_PACKAGE_PRICE_CENTS'] = '5500';
  process.env[prefix + 'LATE_STAY_PRICE_CENTS'] = '2000';
  assert.ok(verifyBundleSnapshot(none, 5500, 5500));
  assert.ok(verifyBundleSnapshot(drink, 5500, 11000));
  assert.ok(verifyBundleSnapshot(late, 5500, 7500));
  assert.ok(verifyBundleSnapshot(both, 5500, 13000));
  assert.ok(verifyBundleSnapshot(both, 7000, 14500));

  for (const invalid of [
    ['drink_package', 'drink_package'], ['drink_package', 'late_stay', 'another'],
    ['invalid'], [42], 'drink_package', [{ addonType:'drink_package', priceCents:0 }]
  ]) assert.throws(() => selectBundledAddons(event, invalid), /Select each/);
  process.env[prefix + 'DRINK_PACKAGE_PRICE_CENTS'] = '';
  assert.throws(() => selectBundledAddons(event, ['drink_package']), /unavailable/);
  process.env[prefix + 'DRINK_PACKAGE_PRICE_CENTS'] = '5500';

  assert.throws(() => verifyBundleSnapshot(both, 5500, 5500), /itemized/);
  assert.throws(() => verifyBundleSnapshot([both[0], both[0]], 5500, 16500), /itemized/);
  assert.throws(() => verifyBundleSnapshot([{...drink[0], credits:0}], 5500, 11000), /itemized/);
  assert.throws(() => verifyBundleSnapshot([{...late[0], departureTime:''}], 5500, 7500), /itemized/);

  const root = new URL('../', import.meta.url);
  const file = path => readFile(new URL(path, root), 'utf8');
  const [checkout, payments, access, admin, receipt, addonCheckout, guest, markup, css, inventory, webhook, bundle] =
    await Promise.all([
      'netlify/functions/create-checkout.mjs',
      'netlify/functions/_payments.mjs',
      'netlify/functions/ticket-access.mjs',
      'netlify/functions/admin-operations.mjs',
      'netlify/functions/_email-service.mjs',
      'netlify/functions/create-addon-checkout.mjs',
      'site/assets/js/ticket-access.js',
      'site/ticket-access.html',
      'site/assets/css/ticket-bundle.css',
      'netlify/functions/_admission-inventory.mjs',
      'netlify/functions/stripe-webhook.mjs',
      'netlify/functions/_bundled-addons.mjs'
    ].map(file));

  for (const term of [
    'selectBundledAddons(event.eventId, body.addons ?? [])', 'orderTotal=price+addonTotal', 'orderTotal=admissionNet+addonTotal', 'discountedAdmission(price,reward?.amountCents||0)',
    "'metadata[expected_amount]': String(orderTotal)",
    "'metadata[bundle_addon_types]': bundleTypes(selectedAddons)",
    'params[`line_items[${index}][price_data][unit_amount]`] = String(item.priceCents)',
    'checkoutIdempotencyKey(', 'amountTotal: orderTotal',
    'admissionPriceCents: admissionNet', 'admissionGrossCents:price', 'addonSubtotalCents: addonTotal', 'selectedAddons,',
    'purchaseType: \'admission\'', "'managed_payments[enabled]': 'false'",
    'CART_LOCKED', 'reserveAdmission(', 'attachAdmissionSession('
  ]) assert.ok(checkout.includes(term), 'Checkout must preserve bundled security invariant: ' + term);
  assert.ok(checkout.indexOf('const params = {') < checkout.indexOf('const idempotency = checkoutIdempotencyKey('));
  for (const term of [
    'verifyBundleSnapshot(', 'bundleTypes(bundledAddons)', 'ticketPriceCents:admissionPriceCents',
    'issueBundledAddons(', 'setBundledAddonStatus(', 'refundDuplicate('
  ]) assert.ok(payments.includes(term), 'Fulfillment missing: ' + term);
  const newFulfillment = payments.slice(payments.indexOf('await issueAdmission('));
  assert.ok(newFulfillment.indexOf('await issueAdmission(') < newFulfillment.indexOf('await issueBundledAddons('),
    'Admission must be issued before optional entitlements.');
  assert.ok(payments.indexOf('await issueBundledAddons(') < payments.indexOf('await sendReceipt(event,ticket,application,session,token)'),
    'The ticket receipt must not precede bundled entitlement issuance.');
  for (const term of ['addonCatalog(', 'publicAddon', 'addons:']) assert.ok(access.includes(term));
  for (const term of [
    'admissionPriceCents ?? x.amountTotal', 'addonSubtotalCents || 0',
    'setBundledAddonStatus(', 'BUNDLE_REFUND_REVIEW'
  ]) assert.ok(admin.includes(term), 'Admin reporting/refund invariant missing: ' + term);
  for (const term of ['Selected add-ons:', 'Admission subtotal:', 'Add-on subtotal:', 'Total paid:'])
    assert.ok(receipt.includes(term), 'Receipt line missing: ' + term);
  assert.ok(addonCheckout.includes("purchaseType:'addon'"), 'Later standalone add-on Checkout must remain available.');
  assert.ok(guest.includes('addons: [...chosen]'));
  assert.ok(guest.includes('selectPass(true)') && guest.includes('vipTypes.forEach') && guest.includes('updateDisclosure()'));
  assert.ok(checkout.includes('isAurevaVipBundle(event.eventId, selectedAddons)') && checkout.includes("'metadata[pass_type]': passType"));
  assert.ok(payments.includes('session.metadata?.pass_type!==passType'));
  assert.ok(markup.includes('id="vip-select"') && markup.includes('id="standard-select"'));
  for (const term of ['bundle-picker', 'addon-options', 'bundle-total-price']) assert.ok(markup.includes(term));
  assert.ok(css.includes('@media(max-width:480px)'));
  assert.ok(inventory.includes('FOR UPDATE'), 'Relational admission locks must remain enabled.');
  assert.ok(webhook.includes('finalizePaidSession(obj'), 'Signed webhook must retain admission finalization.');
  assert.ok(bundle.includes('ensureDrinkLedger('), 'Bundled drink credits require the transactional ledger.');
  assert.ok(bundle.includes('old.paymentId === paymentId'), 'Repeat notifications must never issue duplicate entitlements.');
  const [vipApi, vipUi, vipPassport, vipTicket, vipStyle]=await Promise.all(['netlify/functions/ticket-addons.mjs','site/assets/js/ticket-addons.js','site/assets/js/passport.js','netlify/functions/ticket-view.mjs','site/assets/css/transactional-premium.css'].map(file));
  assert.ok(vipApi.includes('aurevaVipUpgrade(') && vipApi.includes('Add-on records could not be verified safely'));
  assert.ok(vipUi.includes('renderVipUpgrade(d)') && vipUi.includes('buy(next.addonType,button') && vipUi.includes('Two secure add-on payments'));
  assert.ok(vipPassport.includes('data-pass-type=') && vipPassport.includes('Upgrade to VIP') && vipTicket.includes('active&&isAurevaVipBundle'));
  assert.ok(vipStyle.includes('data-pass-type="vip"'));
  console.log('Combined AUREVA admission, optional add-ons, 1-payment pricing, fulfillment and refund guards validated.');
} finally {
  for (const [key, value] of previous) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
}
