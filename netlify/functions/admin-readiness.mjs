import {approveSalesException,readSalesException} from './_sales-exception.mjs';
import {SALES_EXCEPTION_CONFIRMATION,exceptionMatches,salesExceptionCandidate,pendingSalesOnlyIds} from './_sales-exception-policy.mjs';
import {orderRequirementSatisfied} from './_purchase-deferral-policy.mjs';
import {exactCommercialTerms} from './_commissioning-policy.mjs';
import {approvePurchaseDeferral,readPurchaseDeferral,readPurchaseWatch} from './_purchase-deferral.mjs';
import {currentApproval,DEFERRAL_CONFIRMATION,eligibleForDeferral} from './_purchase-deferral-policy.mjs';
import { saveCommissioningCertificate } from './_launch-history.mjs';
import { runtimeEvent, deployedReleaseCertification, persistSalesAuthorization, salesAuthorization } from './_sales-control.mjs';
import { commissioningReport, sandboxPlan, reconcileSandbox, classifyUsedRehearsal, retireUsedSandbox } from './_commissioning-control.mjs';
import { AUREVA, launchGateReasons, TICKET_ID, operationFirstLightGates } from './_commissioning-policy.mjs';
import { archiveHealth, runArchiveDrill } from './_worm-archive.mjs';
import { googleWalletConfig } from './_google-wallet.mjs';
import { commissioningCheckoutAllowed, commissioningEmailCount } from './_checkout-access.mjs';
import { paymentRevenueSummary } from './_vip-reporting.mjs';
import { optionalRehearsal, legalSafetyRehearsals, summarizeRehearsal, commissioningPlan, commissioningOrderEvidence } from './_launch-commissioning.mjs';
import { waiverGate } from './_waiver-evidence.mjs';
import { isAdmin, verifyAdminSession } from './_admin-auth.mjs';
import { blobStore } from './_blob-store.mjs';
import { env } from './_env.mjs';
import { stripeMode } from './_stripe.mjs';
import { getEvent, listEvents, toPublicEvent } from './_events.mjs';
import { json, readBody } from './_response.mjs';
import { sameOrigin, parseCookies } from './_security.mjs';
import { STORES, eventKey } from './_stores.mjs';
import { listDrinkLedgers, getDrinkLedger } from './_drink-ledger.mjs';
import { writeAudit } from './_audit.mjs';
import { currentTicketOffer, ticketPricingSchedule } from './_payments.mjs';
import { launchVipPricing } from './_launch-vip-pricing.mjs';
import { admissionCapacity, commissionAdmissionInventory, getAdmissionInventory } from './_admission-inventory.mjs';
import { auditHistoricalAdmission, historicalBlobKeys } from './_historical-ticket-audit.mjs';

const REHEARSAL_STORE = 'wildones-rehearsal';
const ACTIVE = new Set(['paid', 'checked_in']);
const MANUAL_ITEMS = Object.freeze([
  ['pricing-approved', 'Final pricing approved', 'Confirm admission release prices, drink-package credits/price, late-stay price/departure time, and all derived AUREVA VIP totals are final.'],
  ['invitation-approval', 'Invitation → approval → invite', 'Approve a controlled applicant and redeem the issued invitation.'],
  ['invite-email-delivery', 'Invitation email delivery', 'Confirm the invitation code reaches the intended inbox and the redemption link opens correctly.'],
  ['stripe-checkout', 'Stripe sandbox checkout', 'Complete a controlled Stripe sandbox checkout and confirm fulfillment.'],
  ['live-stripe-payment', 'Live Stripe payment', 'After live Stripe is installed, complete one controlled real payment and verify webhook fulfillment, receipt, and ticket issuance.'],
  ['waiver-qr', 'Waiver → QR unlock', 'Sign the waiver and verify the QR becomes available only afterward.'],
  ['passport-login', 'Passport email authentication', 'Verify a real one-hour, single-use sign-in link and access to the correct guest ticket.'],
  ['wallet-install', 'Apple Wallet (optional)', 'If enabled, install the pass on a physical iPhone. Browser QR admission remains available without it.'],
  ['google-wallet-install', 'Google Wallet (optional)', 'If enabled, verify pass issuance and installation. Browser QR admission remains available without it.'],
  ['gate-scan', 'Gate scan', 'Scan the ticket on a physical gate device and verify duplicate-scan handling.'],
  ['drink-package', 'Drink package purchase', 'Purchase a controlled drink package and verify the entitlement.'],
  ['late-stay-addon', 'Late-stay add-on', 'Purchase late checkout / car camping and verify the attendee entitlement and departure time.'],
  ['bartender-redemption', 'Bartender redemption', 'Activate a wristband and redeem credits from the bartender console, including the final credit.'],
  ['refund', 'Admission + add-on refund', 'Refund controlled admission/add-ons and verify ticket and entitlement state.'],
  ['failed-payment', 'Failure drill', 'Exercise cancelled/failed payment behavior without issuing admission.'],
  ['waiver-legal-approval','Legal waiver approval','Document review of both agreements, the two LLC names, event-specific hazards and Hawaiʻi law.'],
  ['insurance-confirmed','Insurance and coverage','Verify written coverage for both LLCs, premises, entertainment, alcohol service and late stay; retain confirmation securely.'],
  ['site-safety-inspection','Site safety inspection','Complete and record parking, walking surfaces, lighting, electrical, fire, weather and emergency-access checks.'],
  ['safety-briefing','Risk disclosure and safety instructions','Document staff briefing, guest instructions, ability-to-participate measures and escalation procedures.'],
  ['late-stay-verify','Late-stay waiver and scan','Verify both waivers, active entitlement, photo ID and separate late-stay staff scan.'],
  ['waiver-archive-restore','Evidence integrity and restore','Verify the configured archive mode and recovery of a synthetic signed agreement; local storage is not independent retention-locking. Record evidence, not personal data.'],
  ['offline-fallback', 'Event-day fallback', 'Verify manual token entry and the documented recovery path if camera/network access fails.']
]);

async function records(storeName, eventId) {
  const store = blobStore(storeName);
  const listed = await store.list({ prefix: `${eventId}/` });
  const out = [];
  for (const { key } of listed.blobs || []) {
    const record = await store.get(key, { type: 'json' }).catch(() => null);
    if (record?.eventId === eventId && (storeName!==STORES.payments || (record.paymentId && key===eventKey(eventId,record.paymentId)))) out.push(record);
  }
  return out;
}

// Strict, bounded-concurrency production audit reads: never silently skip a
// missing or corrupted historical record. Strong consistency and a complete
// list are mandatory before a 200-ticket commissioning transaction.
async function auditedRecords(storeName, eventId) {
  const store = blobStore(storeName);
  const keys = await historicalBlobKeys(store, eventId);
  const records = Array(keys.length);
  let cursor = 0;
  await Promise.all(Array.from({ length: Math.min(10, keys.length) }, async () => {
    while (true) {
      const at = cursor++;
      if (at >= keys.length) break;
      const record = await store.get(keys[at], { type: 'json', consistency: 'strong' });
      if (!record || record.eventId !== eventId) {
        throw new Error('A historical Blob record was unreadable or had the wrong event scope.');
      }
      records[at] = record;
    }
  }));
  if (records.length !== keys.length || records.some(record => !record)) {
    throw new Error('Historical Blob reads did not match the complete listing.');
  }
  return records;
}

function configured(...keys) { return keys.every((key) => Boolean(env(key))); }
function configuredCertificate(name) { return Boolean(env(`${name}_BASE64`) || env(`${name}_PEM`)); }
function eventPrefix(eventId) { return String(eventId || '').replace(/[^a-z0-9]+/gi, '_').replace(/^_|_$/g, '').toUpperCase(); }
function cents(key) { const value = Number(env(key)); return Number.isInteger(value) && value >= 50 ? value : null; }
function integer(key, min = 1, max = 100) { const value = Number(env(key)); return Number.isInteger(value) && value >= min && value <= max ? value : null; }
function itemState(runbook, id) { return runbook.items.find((item) => item.id === id)?.status || 'pending'; }
function light(id, label, state, detail) { return { id, label, state, detail }; }
function runbookLight(runbook, id, label, { hard = false } = {}) {
  const status = itemState(runbook, id);
  const optional=optionalRehearsal(id,runbook.eventId);
  const state = status === 'passed' ? 'green' : !optional&&(status === 'failed' || hard) ? 'red' : 'yellow';
  return light(id, label, state, status === 'passed' ? 'Passed' : optional ? 'Optional — not a launch blocker' : status === 'failed' ? 'Failed — resolve before GO' : 'Pending certification');
}

async function rehearsal(eventId) {
  const stored = await blobStore(REHEARSAL_STORE).get(eventId, { type: 'json', consistency:'strong' }).catch(() => null);
  const saved = stored?.items && typeof stored.items === 'object' ? stored.items : {};
  const items = MANUAL_ITEMS.map(([id, label, detail]) => ({
    id, label: eventId===AUREVA&&id==='insurance-confirmed'?'Insurance (externally managed)':label,
    detail: eventId===AUREVA&&id==='insurance-confirmed'?'Owner-managed through an outside party. Internal coverage verification is not required for AUREVA launch or event-day readiness; any existing evidence is retained and no coverage certification is implied.':detail,
    optional:optionalRehearsal(id,eventId),
    status: ['passed', 'failed'].includes(saved[id]?.status) ? saved[id].status : 'pending',
    note: String(saved[id]?.note || ''),
    updatedAt: saved[id]?.updatedAt || null
  }));
  return {eventId,items,tester:String(stored?.tester||''),updatedAt:stored?.updatedAt||null,...summarizeRehearsal(items,eventId)};
}

function pricingState(eventId, runbook) {
  const prefix = `WILDONES_${eventPrefix(eventId)}`;
  const schedule = ticketPricingSchedule(eventId);
  const offer = currentTicketOffer(eventId);
  const phased = schedule.phases.filter((p) => p.name || p.priceCents || p.endsAt);
  const hasAnyPhase = phased.length > 0;
  const admissionConfigured = eventId==='aureva-2026'
    ? Boolean(schedule.complete && offer)
    : Boolean(offer && (!hasAnyPhase || schedule.complete));
  const ticketPriceCents = admissionConfigured ? offer.priceCents : null;
  const drinkPackagePriceCents = cents(`${prefix}_DRINK_PACKAGE_PRICE_CENTS`);
  const drinkPackageCredits = integer(`${prefix}_DRINK_PACKAGE_CREDITS`, 1, 24);
  const lateStayPriceCents = cents(`${prefix}_LATE_STAY_PRICE_CENTS`);
  const lateStayDepartureTime = String(env(`${prefix}_LATE_STAY_DEPARTURE_TIME`) || '').trim() || null;
  const lateStayValid = eventId!=='aureva-2026' || lateStayDepartureTime==='10:00 AM';
  const vip = launchVipPricing(eventId,schedule,offer);
  const valuesConfigured = Boolean(admissionConfigured && drinkPackagePriceCents && drinkPackageCredits &&
    lateStayPriceCents && lateStayDepartureTime && lateStayValid && (!vip.applicable || vip.configured));
  const placeholderDetected = [ticketPriceCents, ...phased.map(p=>p.priceCents), drinkPackagePriceCents, lateStayPriceCents].some((value) => value === 100);
  const approved = itemState(runbook, 'pricing-approved') === 'passed';
  return {
    ticketPriceCents,
    vip,
    ticketTiered: schedule.tiered,
    ticketPhases: phased,
    ticketScheduleComplete: Boolean(schedule.complete),
    ticketOffer: offer ? {phase:offer.phase,name:offer.name,priceCents:offer.priceCents,endsAt:offer.endsAt} : null,
    drinkPackagePriceCents,
    drinkPackageCredits,
    lateStayPriceCents,
    lateStayDepartureTime,
    valuesConfigured,
    placeholderDetected,
    approved,
    ready: valuesConfigured && !placeholderDetected && approved
  };
}

async function snapshot(event) {
  const eventId = event.eventId;
  const [apps, invites, tickets, payments, entitlements, checkins, ledgers] = await Promise.all([
    records(STORES.applications, eventId), records(STORES.invitations, eventId), records(STORES.tickets, eventId), records(STORES.payments, eventId), records(STORES.entitlements, eventId), records(STORES.checkins, eventId), listDrinkLedgers(eventId).catch(() => [])
  ]);
  const appById = new Map(apps.map((app) => [app.applicationId, app]));
  const activeTickets = tickets.filter((ticket) => ACTIVE.has(ticket.status));
  const signed = (await Promise.all(activeTickets.map(ticket=>waiverGate(ticket)))).filter(state=>state.ready).length;
  const checked = activeTickets.filter((ticket) => ticket.status === 'checked_in' || ticket.checkedInAt).length;
  const {admissionRevenueCents:admissionRevenue,addonRevenueCents:addonRevenue}=paymentRevenueSummary(payments);
  const activeDrink = entitlements.filter((entitlement) => entitlement.addonType === 'drink_package' && entitlement.status === 'active');
  const recentCheckins = activeTickets.filter((ticket) => ticket.checkedInAt).sort((a, b) => String(b.checkedInAt).localeCompare(String(a.checkedInAt))).slice(0, 12).map((ticket) => ({ ticketId: ticket.ticketId, guestName: appById.get(ticket.applicationId)?.fullName || 'Guest', checkedInAt: ticket.checkedInAt }));
  const recentWristbands = ledgers.slice().sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt))).slice(0, 12);
  return {
    counts: {
      applications: apps.length,
      approved: apps.filter((app) => ['approved', 'public_sale'].includes(app.status) || ['approved', 'public_sale'].includes(app.decision)).length,
      invitations: invites.length,
      invitationEmailsSent: apps.filter((app) => app.invitationEmailSentAt).length,
      activeTickets: activeTickets.length,
      inventoryOccupiedTickets: tickets.filter((ticket) => ['paid', 'checked_in', 'disputed', 'refund_pending'].includes(ticket.status)).length,
      checkedIn: checked,
      unsignedWaivers: Math.max(0, activeTickets.length - signed),
      signedWaivers: signed,
      refundedTickets: tickets.filter((ticket) => ticket.status === 'refunded' || ticket.refundedAt).length,
      activeAddons: entitlements.filter((entitlement) => entitlement.status === 'active').length,
      activeDrinkPackages: activeDrink.length,
      activeWristbands: ledgers.filter((ledger) => ledger.wristbandActivatedAt).length,
      creditsRedeemed: ledgers.reduce((total, ledger) => total + Number(ledger.creditsRedeemed || 0), 0),
      creditsRemaining: ledgers.reduce((total, ledger) => total + Number(ledger.creditsRemaining || 0), 0),
      checkinRecords: checkins.length
    },
    revenue: { admissionCents: admissionRevenue, addonCents: addonRevenue, totalCents: admissionRevenue + addonRevenue },
    recentCheckins,
    recentWristbands
  };
}

function readiness(event, runbook, inventory, live) {
  const prefix = eventPrefix(event.eventId);
  const pricing = pricingState(event.eventId, runbook);
  const inventoryReconciled = inventory.ready && inventory.issued === Number(live.counts?.inventoryOccupiedTickets || 0);
  const inventoryReady = inventory.ready && inventoryReconciled;
  const config = {
    database: configured('DATABASE_URL'),
    inventory: inventoryReady,
    admin: configured('WILDONES_ADMIN_KEY', 'WILDONES_ADMIN_SESSION_SECRET'),
    stripe: configured('STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET'),
    stripeMode: stripeMode(),
    turnstile: configured('WILDONES_TURNSTILE_SITE_KEY', 'WILDONES_TURNSTILE_SECRET_KEY'),
    email: configured('RESEND_API_KEY', 'WILDONES_EMAIL_FROM'),
    ticketSigning: configured('WILDONES_TICKET_QR_SECRET', 'WILDONES_TICKET_ACCESS_SECRET'),
    gate: configured('WILDONES_CHECKIN_KEY', 'WILDONES_CHECKIN_SESSION_SECRET'),
    bar: configured('WILDONES_BAR_KEY', 'WILDONES_BAR_SESSION_SECRET'),
    passport: configured('WILDONES_PASSPORT_SESSION_SECRET'),
    inviteAccess: configured('WILDONES_INVITE_ACCESS_SECRET'),
    venue: configured(`WILDONES_${prefix}_VENUE_NAME`, `WILDONES_${prefix}_VENUE_ADDRESS`),
    wallet: configured('WILDONES_APPLE_PASS_TYPE_ID', 'WILDONES_APPLE_TEAM_ID') && configuredCertificate('WILDONES_APPLE_WWDR_CERT') && configuredCertificate('WILDONES_APPLE_PASS_CERT') && configuredCertificate('WILDONES_APPLE_PASS_KEY'),
    googleWallet: Boolean(googleWalletConfig(event.eventId))
  };
  const coreBlockers = [];
  for (const [key, label] of [['database', 'Database'], ['admin', 'Admin authentication'], ['passport','Passport authentication'], ['inviteAccess','Invitation access signing'], ['stripe', 'Stripe'], ['turnstile', 'Turnstile'], ['email', 'Email'], ['ticketSigning', 'Ticket signing'], ['gate', 'Gate credentials'], ['bar', 'Bar credentials'], ['venue', 'Private venue'], ['inventory', 'Admission capacity / inventory reconciliation']]) if (!config[key]) coreBlockers.push(label);
  const launchBlockers = [...coreBlockers];
  if (!pricing.valuesConfigured) launchBlockers.push('Final pricing values');
  if (pricing.vip.applicable && !pricing.vip.configured) launchBlockers.push('AUREVA VIP pricing configuration');
  else if (pricing.placeholderDetected) launchBlockers.push('Replace $1.00 commissioning prices');
  if (pricing.valuesConfigured && !pricing.placeholderDetected && !pricing.approved) launchBlockers.push('Final pricing approval');
  if (config.stripe && config.stripeMode !== 'live') launchBlockers.push('Stripe live mode');
  for (const [id, label] of [
    ['invite-email-delivery', 'Invitation email delivery'],
    ['live-stripe-payment', 'Live Stripe payment test'],
    ['passport-login', 'Passport email authentication'],
    ['gate-scan', 'Physical gate scan'],
    ['bartender-redemption', 'Bartender redemption'],
    ['refund', 'Refund verification']
  ]) if (itemState(runbook, id) !== 'passed') launchBlockers.push(label);
  if (!runbook.ready) launchBlockers.push('Complete rehearsal checklist');
  return { eventId:event.eventId, config, pricing, inventory: { ...inventory, reconciled: inventoryReconciled, expectedIssued: Number(live.counts?.inventoryOccupiedTickets || 0), ready: inventoryReady }, coreReady: coreBlockers.length === 0, coreBlockers, launchReady: launchBlockers.length === 0 && runbook.ready, launchBlockers: [...new Set(launchBlockers)], blockers: coreBlockers };
}

function operationalStatus(ready, live, runbook, event) {
  const { config, pricing } = ready;
  const unsigned = Number(live.counts?.unsignedWaivers || 0);
  const stripeState = !config.stripe ? 'red' : config.stripeMode === 'live' ? 'green' : 'yellow';
  const stripeDetail = !config.stripe ? 'Stripe configuration missing' : config.stripeMode === 'live' ? 'Live payments enabled' : `${String(config.stripeMode || 'configured').toUpperCase()} mode — rehearsal only`;
  const fallbackState = itemState(runbook, 'offline-fallback');
  const fallbackLight = light('fallback', 'Fallback drill', fallbackState === 'passed' ? 'green' : fallbackState === 'failed' ? 'red' : 'yellow', fallbackState === 'passed' ? 'Manual recovery path verified' : fallbackState === 'failed' ? 'Fallback drill failed' : 'Manual/offline recovery drill pending');
  const legalSafetyItems=legalSafetyRehearsals(runbook.eventId);
  const legalSafetyReady=legalSafetyItems.every(id=>itemState(runbook,id)==='passed')&&ready.archive?.healthy===true;
  const eventDayGo = ready.coreReady && config.stripeMode === 'live' && unsigned === 0 && fallbackState === 'passed' && legalSafetyReady && (ready.eventId!==AUREVA||runbook.ready===true);
  const liveGo = ready.coreReady && config.stripeMode === 'live';
  const launchGo = ready.launchReady && runbook.ready;
  const salesOnly=event?.eventId===AUREVA&&event.ticketSalesOpen===true&&!launchGo;
  const rehearsalGo = runbook.ready;
  const physical = ['gate-scan', 'bartender-redemption', 'refund', 'offline-fallback'];
  const physicalPending = physical.filter((id) => itemState(runbook, id) !== 'passed').length;
  return {
    decisions: {
      eventDay: { go: eventDayGo, label: eventDayGo ? 'GO' : 'NO-GO', summary: eventDayGo ? 'Critical event-day systems, payments and waiver gates are green.' : 'One or more event-day gates require action before doors open.' },
      live: { go: liveGo, label: liveGo ? 'GO' : 'NO-GO', summary: liveGo ? 'Core live operations are available.' : 'A critical live-operations dependency is not ready.' },
      launch: { go: launchGo||salesOnly, label: salesOnly?'SALES ONLY':launchGo ? 'GO' : 'NO-GO', summary: salesOnly?'Owner-authorized sales only. Event admission remains blocked until all required rehearsal evidence passes.':launchGo ? 'Every hard launch gate and rehearsal check has passed.' : 'Sales remain locked until pricing, live payments and required operational certifications are green or specifically sales-deferred.' },
      rehearsal: { go: rehearsalGo, label: rehearsalGo ? 'GO' : 'NO-GO', summary: rehearsalGo ? 'All rehearsal checks are passed.' : `${runbook.failed} failed and ${runbook.pending} pending rehearsal checks remain.` }
    },
    indicators: {
      eventDay: [
        light('gate', 'Gate readiness', config.gate && config.ticketSigning ? 'green' : 'red', config.gate && config.ticketSigning ? 'Scanner credentials + ticket signatures ready' : 'Gate credentials or ticket signing missing'),
        light('legal-safety','Legal and safety readiness',legalSafetyReady?'green':'red',runbook.eventId===AUREVA?(legalSafetyReady?'All required legal, safety and archive drills passed':'Required legal, safety or archive verification is outstanding'):(legalSafetyReady?'All legal, insurance, safety and archive drills passed':'Legal, insurance, safety or archive verification is outstanding')),
        light('waivers', 'Unsigned waivers', unsigned === 0 ? 'green' : 'yellow', unsigned === 0 ? 'All active tickets cleared' : `${unsigned} active ticket${unsigned === 1 ? '' : 's'} still need signatures`),
        light('bar', 'Bartender console', config.bar ? 'green' : 'red', config.bar ? 'Bar credentials configured' : 'Bar credentials missing'),
        light('stripe', 'Stripe', stripeState, stripeDetail),
        light('wallet', 'Apple Wallet', config.wallet ? 'green' : 'yellow', config.wallet ? 'Pass signing configured' : 'Wallet unavailable — QR fallback remains usable'),
        fallbackLight
      ],
      live: [
        light('gate', 'Gate', config.gate && config.ticketSigning ? 'green' : 'red', `${live.counts?.checkedIn || 0} checked in`),
        light('bar', 'Bar', config.bar ? 'green' : 'red', `${live.counts?.activeWristbands || 0} active wristbands`),
        light('stripe', 'Payments', stripeState, stripeDetail),
        light('waivers', 'Waiver queue', unsigned === 0 ? 'green' : 'yellow', unsigned === 0 ? 'No unsigned active admissions' : `${unsigned} unsigned active admissions`),
        light('credits', 'Drink credits', config.bar ? 'green' : 'red', `${live.counts?.creditsRedeemed || 0} redeemed · ${live.counts?.creditsRemaining || 0} remaining`),
        fallbackLight
      ],
      launch: [
        light('pricing', 'Final pricing', pricing.ready ? 'green' : 'red', pricing.ready ? 'Prices configured and approved' : pricing.placeholderDetected ? '$1.00 commissioning prices are still present' : pricing.valuesConfigured ? 'Pricing values set; approval still pending' : 'One or more pricing values are missing'),
        light('inventory', 'Admission inventory', ready.inventory.ready ? 'green' : 'red', ready.inventory.ready ? `${ready.inventory.remaining} available · ${ready.inventory.held} held · ${ready.inventory.issued} issued` : ready.inventory.error || (ready.inventory.reconciled ? 'Inventory not ready' : 'Ticket records and issued capacity do not match')),
        light('stripe', 'Stripe live mode', config.stripeMode === 'live' ? 'green' : 'red', stripeDetail),
        runbookLight(runbook, 'live-stripe-payment', 'Live payment test', { hard: true }),
        light('wallet-config', 'Apple Wallet (optional)', config.wallet ? 'green' : 'yellow', config.wallet ? 'Pass signing credentials configured' : 'Not configured — browser QR remains available'),
        light('google-wallet-config','Google Wallet (optional)',config.googleWallet?'green':'yellow',config.googleWallet?'Pass issuance configured':'Not configured — browser QR remains available'),
        runbookLight(runbook, 'wallet-install', 'Apple Wallet device test'),
        runbookLight(runbook, 'google-wallet-install', 'Google Wallet device test'),
        runbookLight(runbook, 'invite-email-delivery', 'Invite email delivery', { hard: true }),
        runbookLight(runbook, 'gate-scan', 'Physical gate scan', { hard: true }),
        runbookLight(runbook, 'bartender-redemption', 'Bartender redemption', { hard: true }),
        runbookLight(runbook, 'refund', 'Refund verification', { hard: true }),
        light('rehearsal', 'Complete rehearsal', runbook.ready ? 'green' : 'red', `${runbook.passed} passed · ${runbook.failed} failed · ${runbook.pending} pending`),
        light('physical', 'Physical certification', physicalPending === 0 ? 'green' : 'red', physicalPending === 0 ? 'Gate, bartender, refund and fallback verified' : `${physicalPending} physical certification check${physicalPending === 1 ? '' : 's'} remain`)
      ],
      rehearsal: [
        runbookLight(runbook, 'pricing-approved', 'Final pricing'),
        runbookLight(runbook, 'invite-email-delivery', 'Invite email delivery'),
        runbookLight(runbook, 'live-stripe-payment', 'Live Stripe payment'),
        runbookLight(runbook, 'wallet-install', 'Apple Wallet (optional)'),
        runbookLight(runbook, 'google-wallet-install', 'Google Wallet (optional)'),
        runbookLight(runbook, 'gate-scan', 'Gate scan'),
        runbookLight(runbook, 'bartender-redemption', 'Bartender redemption'),
        runbookLight(runbook, 'refund', 'Refund test'),
        runbookLight(runbook, 'failed-payment', 'Payment failure drill'),
        runbookLight(runbook, 'offline-fallback', 'Fallback drill')
      ]
    }
  };
}

export async function launchSummary(){
  const event=await runtimeEvent(getEvent(AUREVA));
  const {ready,runbook,live,...state}=await protectedLaunchState(event,{internal:true});
  return {...state,operations:operationalStatus(ready,live,runbook,event)};
}
async function protectedLaunchState(event,{internal=false}={}){
  const report=await commissioningReport(event);
  const [release,live,runbook,archive]=await Promise.all([deployedReleaseCertification(),snapshot(event),rehearsal(event.eventId),archiveHealth()]);
  const ready=readiness(event,runbook,report.inventory||{},live);
  ready.archive=archive;
  ready.rehearsalReady=runbook.ready===true;
  if(!archive.healthy)ready.launchReady=false;
  const approval=await readPurchaseDeferral();
  const authorization=await salesAuthorization();
  const watch=authorization?.purchaseDeferralId?await readPurchaseWatch(authorization):null;
  report.deferral={approved:currentApproval(approval,release.sha),eligible:eligibleForDeferral(report)&&!event.ticketSalesOpen&&release.ready===true,...(approval?{id:approval.id,approvedAt:approval.approvedAt,expiresAt:approval.expiresAt}:{}),watch:watch?{status:watch.status,code:watch.code,checkedAt:watch.checkedAt,ticketId:watch.ticketId}:null};
  const exception=await readSalesException();
  const approved=exceptionMatches(exception,{sha:release.sha,runbook,event});
  const eligible=salesExceptionCandidate({event,ready,runbook,release,orderSatisfied:orderRequirementSatisfied(report),commercialTerms:exactCommercialTerms(ready.pricing,ready.inventory)});
  const salesException={approved,eligible,gateIds:pendingSalesOnlyIds(runbook.items)||[],...(approved?exception:{}),scope:'sales-only',eventAdmissionCertified:runbook.ready===true};
  const reasons=launchGateReasons({event,ready,report,release,runbook,salesException:approved?exception:null});
  return {report,release,canOpen:reasons.length===0,salesOpen:event.ticketSalesOpen===true,reasons,rehearsalUpdatedAt:runbook.updatedAt,salesException,gates:operationFirstLightGates({event,ready,runbook,report,release,archive,salesException:approved?exception:null}),...(internal?{ready,runbook,live}:{})};
}

export default async (req) => {
  if (!isAdmin(req)) return json({ error: 'Unauthorized.' }, 401);
  const url = new URL(req.url);
  const eventId = String(url.searchParams.get('eventId') || listEvents({ includeHidden: true })[0]?.eventId || '');
  const event = await runtimeEvent(getEvent(eventId));
  if (!event) return json({ error: 'Unknown event.' }, 400);
  const publishedProduction=globalThis.Netlify?.context?.deploy?.context==='production'&&url.origin==='https://enterwildones.com';
  const browserAdmin=verifyAdminSession(parseCookies(req).wildones_admin||'');
  if(req.method==='GET'&&(url.searchParams.has('commissioningReport')||url.searchParams.has('sandboxPlan'))){
    if(!publishedProduction||!browserAdmin||eventId!==AUREVA)return json({error:'Authenticated published AUREVA production admin required.'},403);
    try{
      if(url.searchParams.has('sandboxPlan'))return json({plan:await sandboxPlan(event,url.searchParams.get('sandboxPlan'))});
      return json(await protectedLaunchState(event));
    }catch{return json({error:'Commissioning evidence could not be verified. No sales authorization has been granted.'},503);}
  }
  if(req.method==='GET'&&url.searchParams.has('commissioningTicket')){
    if(!publishedProduction||eventId!=='aureva-2026')return json({error:'Controlled order verification is restricted to published AUREVA production.'},403);
    const ticketId=url.searchParams.get('commissioningTicket')||'';
    if(!/^WLD-AUR-TKT-[A-F0-9]{16}$/i.test(ticketId))return json({error:'Enter a valid AUREVA ticket ID.'},400);
    try{
      const read=(name,id)=>blobStore(name).get(eventKey(eventId,id),{type:'json',consistency:'strong'});
      const ticket=await read(STORES.tickets,ticketId);
      if(!ticket||ticket.eventId!==eventId||ticket.ticketId!==ticketId||!ticket.applicationId||!ticket.invitationId||!ticket.userId)return json({error:'Controlled test ticket not found.'},404);
      const [app,invitation]=await Promise.all([read(STORES.applications,ticket.applicationId),read(STORES.invitations,ticket.invitationId)]);
      if(!app||app.eventId!==eventId||app.applicationId!==ticket.applicationId||app.userId!==ticket.userId||!invitation||invitation.eventId!==eventId||invitation.invitationId!==ticket.invitationId||invitation.userId!==ticket.userId||invitation.applicationId!==ticket.applicationId||!commissioningCheckoutAllowed(event,null,app.email))return json({error:'Ticket is not linked to a currently allowlisted commissioning identity.'},403);
      const [payment,drink,late,ledger,waiver]=await Promise.all([
        ticket.paymentId?read(STORES.payments,ticket.paymentId):null,read(STORES.entitlements,ticketId+'/drink_package'),read(STORES.entitlements,ticketId+'/late_stay'),getDrinkLedger(eventId,ticketId),waiverGate(ticket)
      ]);
      return json({evidence:commissioningOrderEvidence({ticket,payment,invitation,drink,late,ledger,waiver}),generatedAt:new Date().toISOString()});
    }catch{return json({error:'Controlled order evidence could not be verified.'},503);}
  }
  if (req.method === 'GET' && url.searchParams.get('audit') === '1') {
    if (!publishedProduction) return json({
      error:'Historical ticket auditing is restricted to the published production site.'
    },403);
    // Admin-only complete read of event-scoped production Blobs. This endpoint is
    // strictly read-only: it cannot reserve admission or commission inventory.
    const [tickets, payments, invitations, inventory] = await Promise.all([
      auditedRecords(STORES.tickets, eventId),
      auditedRecords(STORES.payments, eventId),
      auditedRecords(STORES.invitations, eventId),
      getAdmissionInventory(eventId)
    ]);
    const audit = auditHistoricalAdmission({
      eventId,capacity:admissionCapacity(eventId),tickets,payments,invitations,inventory
    });
    return json({event:toPublicEvent(event),audit,generatedAt:new Date().toISOString()});
  }
  if (req.method === 'GET') {
    const [live, runbook, inventory] = await Promise.all([snapshot(event), rehearsal(eventId), getAdmissionInventory(eventId)]);
    const ready = readiness(event, runbook, inventory, live);
    ready.archive=await archiveHealth();
    ready.commissioning=commissioningPlan(event,ready.pricing,ready.inventory,commissioningEmailCount(eventId));
    if(!ready.archive.healthy){ready.launchReady=false;ready.launchBlockers=[...new Set([...ready.launchBlockers,'Evidence archive recovery verification missing or stale'])];}
    return json({ event: toPublicEvent(event), events: (await Promise.all(listEvents({ includeHidden: true }).map(runtimeEvent))).map(toPublicEvent), ...ready, live, rehearsal: runbook, ...operationalStatus(ready, live, runbook, event), generatedAt: new Date().toISOString() });
  }
  if (req.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);
  if (!sameOrigin(req)) return json({ error: 'Origin not allowed.' }, 403);
  let body;
  try { body = await readBody(req); } catch { return json({ error: 'Invalid request.' }, 400); }
  if (body.eventId !== eventId) return json({ error: 'Event scope mismatch.' }, 400);
  if(['record_commissioning_report','approve_purchase_deferral','approve_sales_exception','reconcile_sandbox','classify_used_rehearsal','retire_used_sandbox','open_first_light','close_first_light'].includes(body.action)){
    if(!publishedProduction||!browserAdmin||req.headers.get('origin')!==url.origin||eventId!==AUREVA)
      return json({error:'Explicit same-origin authenticated production admin required.'},403);
    if(body.action==='record_commissioning_report'){
      try{const state=await protectedLaunchState(event);const certificate=await saveCommissioningCertificate(state);return json({...state,certificate:{id:certificate.id,digest:certificate.digest,createdAt:certificate.createdAt}});}
      catch{return json({error:'Commissioning certificate could not be verified and archived. Sales remain unchanged.'},503);}
    }
    if(body.action==='approve_purchase_deferral'){
      if(body.confirmation!==DEFERRAL_CONFIRMATION||event.ticketSalesOpen)return json({error:'Closed sales and typed owner confirmation required.'},403);
      try{const state=await protectedLaunchState(event);await approvePurchaseDeferral({event,report:state.report,release:state.release});return json(await protectedLaunchState(event));}
      catch{return json({error:'Purchase deferral not recorded. Recheck the exact release, historical reconciliation and absence of live sessions.'},409);}
    }
    if(body.action==='approve_sales_exception'){
      if(body.confirmation!==SALES_EXCEPTION_CONFIRMATION||event.ticketSalesOpen)return json({error:'Closed sales and typed owner sales-only confirmation required.'},403);
      try{const state=await protectedLaunchState(event,{internal:true});await approveSalesException({event,ready:state.ready,runbook:state.runbook,report:state.report,release:state.release});return json(await protectedLaunchState(event));}
      catch{return json({error:'Sales-only approval not recorded. Recheck the certified release, non-deferrable gates and exact pending rehearsal items.'},409);}
    }
    if(body.action==='reconcile_sandbox'){
      const ticketId=String(body.ticketId||'');
      if(event.ticketSalesOpen||!TICKET_ID.test(ticketId)||!(/^[a-f0-9]{64}$/.test(body.fingerprint||''))||body.confirmation!=='VOID SANDBOX ADMISSION '+ticketId)
        return json({error:'Closed sales, exact reviewed ticket and explicit confirmation are required.'},403);
      try{return json(await reconcileSandbox(event,ticketId,body.fingerprint));}
      catch{return json({error:'Sandbox reconciliation blocked or incomplete. Reinspect the same ticket before resuming; never delete the historical records.'},409);}
    }
    if(body.action==='retire_used_sandbox'){
      const ticketId=String(body.ticketId||'');
      if(event.ticketSalesOpen||!TICKET_ID.test(ticketId)||!(/^[a-f0-9]{64}$/.test(body.fingerprint||''))||body.confirmation!=='RETIRE USED SANDBOX '+ticketId)return json({error:'Exact reviewed used sandbox ticket, closed sales and typed owner confirmation required.'},403);
      try{return json(await retireUsedSandbox(event,ticketId,body.fingerprint));}
      catch{return json({error:'Historical retirement blocked or incomplete. Reinspect the same ticket; do not delete records or release seats manually.'},409);}
    }
    if(body.action==='classify_used_rehearsal'){
      const ticketId=String(body.ticketId||'');
      if(event.ticketSalesOpen||!TICKET_ID.test(ticketId)||!(/^[a-f0-9]{64}$/.test(body.fingerprint||''))||body.confirmation!=='CLASSIFY USED REHEARSAL '+ticketId)return json({error:'Exact reviewed sandbox ticket, closed sales and typed confirmation required.'},403);
      try{return json(await classifyUsedRehearsal(event,ticketId,body.fingerprint));}
      catch{return json({error:'Historical evidence classification blocked or incomplete. Reinspect; seat remains retained.'},409);}
    }
    if(body.action==='open_first_light'){
      if(body.confirmation!=='OPEN AUREVA FIRST LIGHT')return json({error:'Exact launch confirmation required.'},403);
      try{
        const state=await protectedLaunchState(event);
        if(!state.canOpen)return json({error:'Mandatory launch gates are incomplete.',reasons:state.reasons,report:state.report,release:state.release},409);
        const certificate=await saveCommissioningCertificate(state);
        const authorization=await persistSalesAuthorization({open:true,report:state.report,release:state.release,rehearsalUpdatedAt:state.rehearsalUpdatedAt,certificate,event,salesException:state.salesException});
        if((await runtimeEvent(event)).ticketSalesOpen!==true)return json({error:'Authorization recorded but current runtime gates are not open. Refresh and inspect.',authorization},409);
        return json({ok:true,authorization});
      }catch{return json({error:'Sales authorization not verified. Refresh Launch Control before retrying.'},503);}
    }
    if(body.confirmation!=='CLOSE AUREVA SALES')return json({error:'Exact close confirmation required.'},403);
    try{return json({ok:true,authorization:await persistSalesAuthorization({open:false})});}
    catch{return json({error:'Close authorization could not be verified. Recheck current sales state.'},503);}
  }
  if(body.action==='verify_archive'){
    if(!publishedProduction||req.headers.get('origin')!==url.origin||body.confirmation!=='VERIFY STORAGE')return json({error:'Explicit same-origin production archive verification confirmation required.'},403);
    try{await runArchiveDrill();const archive=await archiveHealth();if(!archive.healthy)throw new Error('Archive not healthy');
      await writeAudit({eventId,action:'waiver.archive_drill',actor:'admin',targetType:'event',targetId:eventId,detail:{mode:archive.mode,ok:true},strict:true});
      return json({ok:true,archive});
    }catch{return json({error:'Archive verification failed; no rehearsal approval recorded.'},503);}
  }
  const store = blobStore(REHEARSAL_STORE);
  const current = await store.get(eventId, { type: 'json' }).catch(() => null) || { eventId, items: {} };
  const now = new Date().toISOString();
  if (body.action === 'commission_inventory') {
    if (globalThis.Netlify?.context?.deploy?.context !== 'production' ||
        url.hostname !== 'enterwildones.com') return json({
      error:'Inventory commissioning is restricted to the published production site.'
    },403);
    // No unattended commissioning. Explicit admin confirmation + approved number,
    // while paid sales are still closed, are mandatory.
    const approved = admissionCapacity(eventId);
    if (event.ticketSalesOpen) return json({ error: 'Close admission sales before inventory commissioning.' }, 409);
    if (body.confirm !== true || body.confirmation !== `COMMISSION ${event.name}` ||
      !approved || Number(body.approvedCapacity) !== approved) {
      return json({ error: 'Explicit authorization and the exact approved event capacity are required.' }, 403);
    }
    const [all, historicalPayments, historicalInvitations, databaseInventory] = await Promise.all([
      auditedRecords(STORES.tickets,eventId), auditedRecords(STORES.payments,eventId),
      auditedRecords(STORES.invitations,eventId), getAdmissionInventory(eventId)
    ]);
    const audit = auditHistoricalAdmission({
      eventId,capacity:approved,tickets:all,payments:historicalPayments,
      invitations:historicalInvitations,inventory:databaseInventory
    });
    if (!audit.ready) return json({
      error:'Historical ticket reconciliation failed. Resolve all audit findings before commissioning.',
      code:'HISTORICAL_RECONCILIATION_REQUIRED',audit
    },409);
    const recognized = new Set(['paid', 'checked_in', 'disputed', 'refund_pending', 'refunded', 'revoked', 'void']);
    if (all.some((ticket) => !recognized.has(ticket.status))) {
      return json({ error: 'Historical tickets contain unknown statuses; reconciliation requires explicit review.' }, 409);
    }
    const active = all.filter((ticket) =>
      ['paid', 'checked_in', 'disputed', 'refund_pending'].includes(ticket.status));
    if (active.some((ticket) =>
      (ticket.ticketSource !== 'comp' && !/^cs_[A-Za-z0-9_]+$/.test(String(ticket.paymentId || ''))) ||
      (ticket.ticketSource === 'comp' && Boolean(ticket.paymentId)))) {
      return json({ error: 'An existing paid or comp ticket has inconsistent payment identity.' }, 409);
    }
    try {
      const result = await commissionAdmissionInventory({ eventId, tickets: active, expiresAt: event.endsAt });
      await writeAudit({
        eventId, action: 'inventory.commissioned', actor: 'admin',
        targetType: 'event', targetId: eventId,
        detail: { capacity: result.capacity, issued: result.issued }
      });
      return json({ ok: true, result, inventory: await getAdmissionInventory(eventId) });
    } catch (error) {
      return json({ error: error.message || 'Admission inventory reconciliation failed.',
        code: error.code || 'INVENTORY_UNAVAILABLE' }, error.status || 503);
    }
  }
  if (body.action === 'set_rehearsal') {
    const id = String(body.itemId || '');
    const allowed = new Set(MANUAL_ITEMS.map((item) => item[0]));
    if (!allowed.has(id)) return json({ error: 'Unknown rehearsal item.' }, 400);
    const status = String(body.status || 'pending');
    if (!['pending', 'passed', 'failed'].includes(status)) return json({ error: 'Invalid status.' }, 400);
    if(id==='pricing-approved'&&status==='passed'&&eventId==='aureva-2026'){
      const pricing=pricingState(eventId,{items:[]});
      if(!pricing.valuesConfigured||pricing.placeholderDetected||!pricing.vip.configured)return json({error:'Verify all three AUREVA admission and VIP prices and both add-ons before approving pricing.'},409);
    }
    current.items = { ...(current.items || {}), [id]: { status, note: String(body.note || '').slice(0, 500), updatedAt: now } };
    current.tester = String(body.tester || current.tester || '').slice(0, 80);
    current.updatedAt = now;
    await store.setJSON(eventId, current);
    await writeAudit({ eventId, action: 'rehearsal.item_updated', actor: 'admin', targetType: 'rehearsal', targetId: id, detail: { status } });
    return json({ ok: true, rehearsal: await rehearsal(eventId) });
  }
  if (body.action === 'save_tester') {
    current.tester = String(body.tester || '').slice(0, 80);
    current.updatedAt = now;
    await store.setJSON(eventId, current);
    await writeAudit({ eventId, action: 'rehearsal.tester_updated', actor: 'admin', targetType: 'rehearsal', targetId: eventId });
    return json({ ok: true, rehearsal: await rehearsal(eventId) });
  }
  if (body.action === 'reset_rehearsal') {
    await store.delete(eventId).catch(() => {});
    await writeAudit({ eventId, action: 'rehearsal.reset', actor: 'admin', targetType: 'rehearsal', targetId: eventId });
    return json({ ok: true, rehearsal: await rehearsal(eventId) });
  }
  return json({ error: 'Unknown action.' }, 400);
};

export const config = { path: '/api/admin/readiness' };
