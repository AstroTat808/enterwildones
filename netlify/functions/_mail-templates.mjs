import { PASSPORT_MAGIC_LINK_TTL_LABEL } from './_passport-link-policy.mjs';
// Transactional, mail-client-safe EWO / Four Realms templates.
// Keep invitation and ticket tokens private: never include them in image URLs,
// CSS URLs, analytics calls, or third-party tracking parameters.
const ART_BASE = 'https://enterwildones.com/assets/images/realms/';
const SAFE_REALMS = new Set(['aureva', 'halora', 'sunveil', 'nocturne']);
const GOLD = '#e8ca89';

export function escapeEmailHtml(value = '') {
  return String(value).replace(/[&<>"']/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[character]);
}

export function invitationRedemptionUrl(site, code) {
  const origin = new URL(String(site));
  if (origin.protocol !== 'https:' && origin.hostname !== 'localhost') {
    throw new Error('An HTTPS invitation origin is required.');
  }
  const url = new URL('/invite', origin);
  url.searchParams.set('code', String(code).trim().toUpperCase());
  return url.toString();
}

export function invitationExpiry(expiresAt, timezone = 'Pacific/Honolulu') {
  const when = new Date(expiresAt);
  if (!Number.isFinite(when.getTime())) throw new Error('Invalid invitation expiry.');
  const formatted = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    weekday: 'long', year: 'numeric', month: 'long', day: 'numeric',
    hour: 'numeric', minute: '2-digit', hour12: true
  }).format(when);
  return formatted + (timezone === 'Pacific/Honolulu' ? ' HST' : '');
}

// The official transparent PNG lockup is deliberately the only master mark.
const BRAND_LOGO = 'https://enterwildones.com/assets/images/brand/enter-wild-ones-email.png';
const PASSPORT_URL = 'https://enterwildones.com/passport';

function layout({ event, preview, title, introduction, content, support }) {
  const slug = SAFE_REALMS.has(String(event?.slug)) ? event.slug : null;
  const realmArt = slug ? ART_BASE + slug + '-1200.webp' : null;
  const brand = escapeEmailHtml(event?.name || 'Enter Wild Ones');
  const eyebrow = escapeEmailHtml(event?.copy?.eyebrow || '');
  const help = escapeEmailHtml(support || 'help@enterwildones.com');
  const safeTitle = escapeEmailHtml(title);
  const safePreview = escapeEmailHtml(preview);
  const safeIntro = escapeEmailHtml(introduction);
  return `<!doctype html>
<html lang="en" dir="ltr">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="dark light"><meta name="supported-color-schemes" content="dark light">
<title>${safeTitle}</title>
<style>
body,table,td,a{-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%}
table,td{mso-table-lspace:0pt;mso-table-rspace:0pt}
img{-ms-interpolation-mode:bicubic}
@media screen and (max-width:620px) {
  .mail-outer{padding:12px 8px!important}
  .mail-shell{width:100%!important}
  .mail-inner{padding-left:24px!important;padding-right:24px!important}
  .mail-hero{padding-top:28px!important;padding-bottom:24px!important}
  .mail-title{font-size:32px!important;line-height:1.15!important}
  .mail-cta{display:block!important;text-align:center!important}
}
@media screen and (max-width:360px) {
  .mail-inner{padding-left:18px!important;padding-right:18px!important}
  .mail-title{font-size:29px!important}
}
</style>
</head>
<body style="margin:0;padding:0;background:#090a0b;color:#f5f0e6;font-family:Arial,Helvetica,sans-serif">
<div style="display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all">${safePreview}</div>
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" bgcolor="#090a0b" style="background:#090a0b;width:100%">
<tr><td align="center" class="mail-outer" style="padding:32px 12px">
<!--[if mso]><table role="presentation" cellspacing="0" cellpadding="0" border="0" width="600"><tr><td><![endif]-->
<table class="mail-shell" role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" bgcolor="#141516" style="max-width:600px;width:100%;background:#141516;border:1px solid #43392b;border-radius:14px">
<tr><td height="3" bgcolor="#c4a46b" style="height:3px;line-height:3px;font-size:1px;background:#c4a46b;border-radius:14px 14px 0 0">&nbsp;</td></tr>
<tr><td align="center" class="mail-inner" style="padding:26px 44px 22px">
<img src="${BRAND_LOGO}" width="270" alt="Enter Wild Ones — The Four Realms" style="display:block;width:270px;max-width:100%;height:auto;border:0;color:#e8ca89;font-family:Arial,Helvetica,sans-serif;font-size:20px;line-height:1.4" />
</td></tr>
<tr><td class="mail-inner" style="padding:0 44px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td height="1" bgcolor="#473b29" style="height:1px;line-height:1px;font-size:1px">&nbsp;</td></tr></table></td></tr>
<tr><td align="center" class="mail-inner mail-hero" style="padding:36px 44px 30px">
${realmArt ? `<img src="${realmArt}" alt="${brand}" width="150" style="display:block;margin:0 auto 14px;width:150px;max-width:100%;height:auto;border:0;color:#e8ca89;font-size:16px;line-height:1.4" />` : ''}
${eyebrow ? `<p style="color:#d6b981;font-size:11px;line-height:1.6;letter-spacing:2px;font-weight:700;text-transform:uppercase;margin:0 0 16px">${eyebrow}</p>` : ''}
<h1 class="mail-title" style="color:#f7e8c9;font-family:Georgia,'Times New Roman',serif;font-size:42px;line-height:1.12;font-weight:400;letter-spacing:-.6px;margin:0">${safeTitle}</h1>
${safeIntro ? `<p style="color:#c9b58b;font-family:Georgia,'Times New Roman',serif;font-size:17px;line-height:1.55;margin:14px 0 0">${safeIntro}</p>` : ''}
</td></tr>
<tr><td class="mail-inner" style="padding:0 44px 34px">
${content}
</td></tr>
<tr><td bgcolor="#101112" align="center" class="mail-inner" style="background:#101112;border-top:1px solid #43392b;padding:24px 38px 28px;border-radius:0 0 14px 14px">
<p style="margin:0 0 8px;color:#d5baa0;font-size:11px;line-height:1.5;letter-spacing:1.8px;font-weight:700">WILD ONES LLC</p>
<p style="margin:0 0 7px;color:#bdb9b0;font-size:13px;line-height:1.7">Need assistance? <a href="mailto:${help}" style="color:${GOLD};text-decoration:underline;word-break:break-word">${help}</a></p>
<p style="margin:0;color:#bdb9b0;font-size:13px;line-height:1.7"><a href="https://enterwildones.com/" style="color:${GOLD};text-decoration:underline">enterwildones.com</a></p>
</td></tr>
</table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr></table></body></html>`;
}

function pill(label, value) {
  return `<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="border:1px solid #5c4d2e;background:#171715;border-radius:12px;margin:0 0 20px">
  <tr><td style="padding:17px 21px">
  <div style="color:#c5b488;font-size:11px;font-weight:700;letter-spacing:2px;text-transform:uppercase">${escapeEmailHtml(label)}</div>
  <div style="margin-top:8px;color:#ffe2a3;font-size:22px;font-family:Courier New,monospace;font-weight:700;letter-spacing:1px;word-break:break-all">${escapeEmailHtml(value)}</div>
  </td></tr></table>`;
}

function actionButton(href, text) {
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:4px 0 25px"><tr><td align="center" bgcolor="#e7cb8e" style="background:#e7cb8e;border-radius:6px;mso-padding-alt:17px 20px">
<a class="mail-cta" href="${escapeEmailHtml(href)}" style="display:block;padding:17px 20px;border:1px solid #e7cb8e;border-radius:6px;color:#17140f;background:#e7cb8e;text-decoration:none;text-align:center;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:20px;font-weight:700;letter-spacing:.25px;mso-padding-alt:0">${escapeEmailHtml(text)}</a>
</td></tr></table>`;
}

export function renderInvitationEmail({ event, name, code, expiresAt, site, support }) {
  const redeemUrl = invitationRedemptionUrl(site, code);
  const expiry = invitationExpiry(expiresAt, event?.timezone || 'Pacific/Honolulu');
  const safeName = escapeEmailHtml(name || 'Wild One');
  const title = 'Your Invitation Is Ready';
  const body = `
<p style="color:#e5dfd5;font-size:16px;line-height:1.7;margin:0 0 21px"><strong style="color:#f7e7bf">Aloha ${safeName},</strong><br />Your access request for <strong style="color:#f3d894">${escapeEmailHtml(event?.name || 'this realm')}</strong> has been approved. The gate is yours to open.</p>
${pill('YOUR PRIVATE INVITATION CODE', code)}
${actionButton(redeemUrl, 'Redeem Your Invitation')}
<p style="color:#d8d0c1;font-size:14px;line-height:1.7;margin:0 0 15px"><strong style="color:#e9cd90">Expires:</strong> ${escapeEmailHtml(expiry)}</p>
<p style="color:#bdb6ac;font-size:13px;line-height:1.75;margin:0">This one-time invitation is linked to your approved profile. The button automatically fills in your invitation code; you'll confirm redemption on the secure website. Keep your code and link private.</p>`;
  const html = layout({ event, title, preview: `${event.name} access approved. Redeem your private invitation.`, introduction: 'Your realm awaits. Your private access is ready.', content: body, support });
  const text = [
    `Aloha ${name || 'Wild One'},`, '',
    `Your access request for ${event.name} has been approved.`, '',
    `Your invitation code: ${code}`,
    `Redeem your invitation (code automatically filled in): ${redeemUrl}`,
    `Expires: ${expiry}`, '',
    'Your invitation is tied to your approved profile and can only be redeemed once. Keep this code and link private.',
    `Support: ${support || 'help@enterwildones.com'}`
  ].join('\n');
  return { html, text, redeemUrl, subject: `${event.name} · Your Invitation Is Ready` };
}

function money(cents) {
  return 'USD ' + (Number(cents || 0) / 100).toFixed(2);
}

export function renderTicketEmail({ event, name, ticket, payment, ticketUrl, support }) {
  const items = [
    { label: 'Admission · ' + (ticket.ticketTierName || 'General'), amount: Number(payment?.admissionGrossCents ?? payment?.admissionPriceCents ?? ticket.ticketPriceCents ?? 0) },
    ...(payment?.rewardCreditCents===2000?[{label:'Master Cycle admission credit',amount:-2000}]:[]),
    ...(Array.isArray(payment?.selectedAddons) ? payment.selectedAddons : []).map(x => ({
      label: x.name + (x.addonType === 'drink_package' ? ` · ${x.credits} credits` :
        x.departureTime ? ` · until ${x.departureTime} HST` : ''),
      amount: Number(x.priceCents || 0)
    }))
  ];
  const total = Number(payment?.amountTotal ?? ticket.ticketPriceCents ?? 0);
  const rows = items.map(item => `<tr>
    <td style="padding:12px 0;border-bottom:1px solid #39352d;color:#e4ded2;font-size:14px;line-height:1.5">${escapeEmailHtml(item.label)}</td>
    <td align="right" style="padding:12px 0;border-bottom:1px solid #39352d;color:#f3da9d;white-space:nowrap;font-size:14px">${escapeEmailHtml(money(item.amount))}</td>
  </tr>`).join('');
  const content = `
<p style="margin:0 0 20px;color:#e2ddd4;font-size:16px;line-height:1.7"><strong style="color:#f7e3b4">Aloha ${escapeEmailHtml(name || 'Wild One')},</strong><br />Your ${escapeEmailHtml(event.name)} admission is confirmed. Your upgrades are part of the same credential.</p>
<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="margin:0 0 24px;border-top:1px solid #75623f">${rows}
<tr><td style="padding:17px 0;color:#f1d7a0;font-weight:700;font-size:16px">TOTAL PAID</td><td align="right" style="padding:17px 0;color:#ffe6a8;font-weight:800;font-size:20px">${escapeEmailHtml(payment ? money(total) : 'COMPLIMENTARY')}</td></tr></table>
${pill('DIGITAL TICKET ID', ticket.ticketId)}
${actionButton(ticketUrl, 'Open Your Digital Ticket')}
<p style="color:#bdb6ac;font-size:13px;line-height:1.75;margin:0">Your ticket and selected add-ons are linked to one credential. Complete the participant waiver to unlock the entry QR code. This ticket link is private; do not forward it.</p>`;
  return layout({ event, title: ticket.passType === 'vip' ? 'Your VIP Pass Is Confirmed' : 'Your Ticket Is Confirmed', preview: `${event.name} ticket confirmed. View your credential and included add-ons.`, introduction: 'Your place in the realm is secured.', content, support });
}

/**
 * Passport sign-in mail. The token is included only in the CTA and the text
 * fallback; no link or recipient details are sent to image/analytics hosts.
 */
function passportAccessUrl(link) {
  const parsed = new URL(String(link));
  if (parsed.protocol !== 'https:' && parsed.hostname !== 'localhost') {
    throw new Error('A secure Passport sign-in origin is required.');
  }
  if (parsed.pathname !== '/passport/verify' || !parsed.searchParams.get('token')) {
    throw new Error('Invalid Passport sign-in URL.');
  }
  return parsed.href;
}

function passportSecurityNote() {
  return `<table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%" bgcolor="#1c1a16" style="background:#1c1a16;border:1px solid #55452e;border-radius:8px;margin:0 0 22px"><tr><td style="padding:17px 19px">
<p style="margin:0 0 8px;color:#e8ca89;font-size:11px;line-height:1.5;letter-spacing:1.4px;font-weight:700">PRIVATE ONE-TIME ACCESS</p>
<p style="margin:0;color:#e0dbd1;font-size:14px;line-height:1.65">Your secure link expires in ${PASSPORT_MAGIC_LINK_TTL_LABEL} and can only be used once. Keep it private. If it expires, <a href="${PASSPORT_URL}" style="color:#e8ca89;text-decoration:underline">request a fresh sign-in link</a>.</p>
</td></tr></table>`;
}

/** Existing approved members and verified recovery pilots; not a sales email. */
export function renderPassportActivationEmail({ name = 'Wild One', link, pilot = false, support = 'help@enterwildones.com' }) {
  const href = passportAccessUrl(link);
  const guest = name || 'Wild One';
  const subject = 'Your Wild Ones Passport is ready';
  const message = pilot
    ? 'Your restored Wild Ones Passport is ready for you. Sign in to securely access your credentials and continue your journey.'
    : 'Your approved NOCTURNE community access has been preserved. Your Wild Ones Passport is your home for invitations and credentials across the Four Realms.';
  const actionLabel = pilot ? 'Open my Passport' : 'Activate my Passport';
  const content = `
<p style="margin:0 0 18px;color:#f7e8c9;font-size:16px;line-height:1.65"><strong>Aloha ${escapeEmailHtml(guest)},</strong></p>
<p style="margin:0 0 18px;color:#ebe6dc;font-size:16px;line-height:1.75">${escapeEmailHtml(message)}</p>
<p style="margin:0 0 25px;color:#ebe6dc;font-size:16px;line-height:1.75">No purchase is required to activate your Passport.</p>
${actionButton(href, actionLabel)}
${passportSecurityNote()}
<p style="margin:0;color:#e4d9c3;font-size:15px;line-height:1.65">Mahalo,<br /><strong style="color:#f7e8c9">Wild Ones</strong></p>`;
  const html = layout({
    title: 'Your Passport awaits.', preview: 'Your approved Wild Ones access is ready. Open your private Passport.',
    introduction: 'Four Realms. One Journey.', content, support
  });
  const text = [
    'Aloha ' + guest + ',', '', message, '',
    'No purchase is required to activate your Passport.', '',
    actionLabel + ': ' + href, '',
    `Your private one-time link expires in ${PASSPORT_MAGIC_LINK_TTL_LABEL} and can only be used once. Keep it private.`,
    'Request a fresh sign-in link: ' + PASSPORT_URL, '', 'Mahalo,', 'Wild Ones', '', 'Support: ' + support
  ].join('\n');
  return { subject, html, text };
}

export function renderPassportSignInEmail({ link, support = 'help@enterwildones.com' }) {
  const href = passportAccessUrl(link);
  const title = 'Your Passport Awaits';
  const content = `
<p style="margin:0 0 22px;color:#e9e4d9;font-size:16px;line-height:1.7">Aloha Wild One,</p>
<p style="margin:0 0 22px;color:#e9e4d9;font-size:16px;line-height:1.7">You requested a secure link to open your Enter Wild Ones Passport. Continue below to see your credentials and your journey through the Four Realms.</p>
${actionButton(href, 'Open Your Passport')}
${passportSecurityNote()}
<p style="margin:0 0 12px;color:#bdb6ac;font-size:13px;line-height:1.75">Did not request this email? You can safely ignore it. Your Passport will remain protected.</p>
<p style="margin:0;color:#bdb6ac;font-size:13px;line-height:1.75">Button not opening? Copy the secure address from the plain-text version of this email into your browser.</p>`;
  const html = layout({
    title,
    preview: `Your private one-time Passport sign-in link is ready. Valid for ${PASSPORT_MAGIC_LINK_TTL_LABEL}.`,
    introduction: 'One identity. Four realms. Your journey continues.',
    content,
    support
  });
  const text = [
    'Aloha Wild One,', '',
    'Your secure ENTER WILD ONES Passport sign-in link is ready.',
    'Open your Passport: ' + href, '',
    `This private one-time link expires in ${PASSPORT_MAGIC_LINK_TTL_LABEL} and can only be used once.`,
    'If you did not request this link, ignore this email.',
    'Request a fresh sign-in link: ' + PASSPORT_URL,
    'Support: ' + support
  ].join('\n');
  return { subject: 'ENTER WILD ONES · Open Your Passport', html, text };
}

/**
 * Shared HTML + plain-text treatment for guest reminders and internal operations
 * notices. All user-controlled content is escaped. Private action URLs appear
 * exclusively in the email CTA/plain-text fallback, never in image requests.
 */
export function renderBrandedNoticeEmail({
  event = null, name = 'Wild One', title, subject, preview = '',
  introduction = '', message = '', actionUrl = null, actionLabel = 'Continue',
  details = [], note = '', support = 'help@enterwildones.com'
}) {
  if (!title || !subject) throw new Error('A transactional email title and subject are required.');
  let href = null;
  if (actionUrl) {
    const url = new URL(String(actionUrl));
    if (url.protocol !== 'https:' && url.hostname !== 'localhost')
      throw new Error('A secure transactional action URL is required.');
    href = url.toString();
  }
  const safeDetails = (Array.isArray(details) ? details : [])
    .filter(entry => entry && entry.label && entry.value !== undefined && entry.value !== null && entry.value !== '')
    .map(entry => ({ label: String(entry.label), value: String(entry.value) }));
  const detailTable = safeDetails.length ? `<table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%" style="margin:0 0 22px;border-top:1px solid #4b412c">${safeDetails.map(entry =>
    `<tr><td valign="top" style="padding:12px 8px 12px 0;border-bottom:1px solid #3a352c;color:#c6b58a;font-size:12px;font-weight:700;width:38%">${escapeEmailHtml(entry.label)}</td><td style="padding:12px 0;border-bottom:1px solid #3a352c;color:#f2eadd;font-size:14px;line-height:1.5;word-break:break-word">${escapeEmailHtml(entry.value)}</td></tr>`
  ).join('')}</table>` : '';
  const content = [
    `<p style="color:#f4e6c8;font-size:16px;line-height:1.6;margin:0 0 18px"><strong>Aloha ${escapeEmailHtml(name)},</strong></p>`,
    message ? `<p style="color:#e9e4d9;font-size:16px;line-height:1.7;margin:0 0 23px">${escapeEmailHtml(message)}</p>` : '',
    detailTable,
    href ? actionButton(href, actionLabel) : '',
    note ? `<p style="color:#bdb6ac;font-size:13px;line-height:1.75;margin:0">${escapeEmailHtml(note)}</p>` : ''
  ].join('');
  const html = layout({
    event, title, preview: preview || subject,
    introduction: introduction || 'A message from the Enter Wild Ones team.',
    content, support
  });
  const text = [
    'Aloha ' + name + ',', '',
    introduction || 'A message from the Enter Wild Ones team.', '',
    message,
    ...safeDetails.map(entry => entry.label + ': ' + entry.value),
    href ? actionLabel + ': ' + href : '',
    note, '', 'Support: ' + support
  ].filter((line, index, arr) => line !== '' || (index && arr[index - 1] !== '')).join('\n');
  return { html, text, subject };
}
