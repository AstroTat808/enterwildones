import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {
  renderPassportActivationEmail, renderPassportSignInEmail,
  renderInvitationEmail, renderTicketEmail, renderBrandedNoticeEmail
} from '../netlify/functions/_mail-templates.mjs';
import { PASSPORT_MAGIC_LINK_TTL_LABEL } from '../netlify/functions/_passport-link-policy.mjs';
import {getEvent} from '../netlify/functions/_events.mjs';
import {aurevaInvitation} from '../netlify/functions/_aureva-invitation.mjs';

const site = 'https://enterwildones.com';
const link = site + '/passport/verify?token=synthetic-only&purpose=qa';
const brand = site + '/assets/images/brand/enter-wild-ones-email.png';
const event = getEvent('aureva-2026');
const testOffer = {scheduleComplete:true,name:'FIRST LIGHT RELEASE',phase:1,priceCents:5500};

function verifyLayout(html, {eventArt = false} = {}) {
  const images = [...html.matchAll(/<img\b[^>]*src="([^"]+)"/g)].map(m => m[1]);
  assert.deepEqual(images, eventArt ? [brand, site + '/assets/images/realms/aureva-1200.webp'] : [brand]);
  assert.match(html, /class="mail-shell"[^>]*width="100%"/);
  assert.match(html, /max-width:600px;width:100%/);
  assert.match(html, /@media screen and \(max-width:360px\)/);
  assert.match(html, /<html lang="en" dir="ltr">/);
  assert.equal([...html.matchAll(/<h1\b/g)].length, 1);
  assert.match(html, /role="presentation"/);
  assert.match(html, /alt="Enter Wild Ones — The Four Realms"/);
  assert.doesNotMatch(html, /<img\b[^>]*token=/);
  assert.doesNotMatch(html, /<img\b[^>]*code=/);
  assert.doesNotMatch(html, /<img\b[^>]*enter-wild-ones-1200\.webp/);
}

test('Existing members receive a personalized premium activation email with private one-time access', () => {
  const mail = renderPassportActivationEmail({name:'Guest <script>alert(1)</script>',link});
  verifyLayout(mail.html);
  assert.equal(mail.subject, 'Your Wild Ones Passport is ready');
  assert.match(mail.html, /Guest &lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.doesNotMatch(mail.html, /<script>/);
  assert.ok(mail.html.includes('href="' + link.replace('&','&amp;') + '"'));
  assert.ok(mail.text.includes(link));
  assert.match(mail.html, /Activate my Passport/);
  assert.match(mail.text, /approved NOCTURNE community access/);
  assert.match(mail.text, /No purchase is required/);
  assert.ok(mail.html.includes(PASSPORT_MAGIC_LINK_TTL_LABEL));
  assert.ok(mail.text.includes(PASSPORT_MAGIC_LINK_TTL_LABEL));
  assert.match(mail.html, /href="https:\/\/enterwildones\.com\/passport"/);
  assert.match(mail.text, /Request a fresh sign-in link: https:\/\/enterwildones\.com\/passport/);
});

test('Recovery pilot has accurate restored-account language and blank names get a safe greeting', () => {
  const mail = renderPassportActivationEmail({name:'',link,pilot:true});
  verifyLayout(mail.html);
  assert.match(mail.text, /Aloha Wild One/);
  assert.match(mail.text, /restored Wild Ones Passport/);
  assert.match(mail.text, /Open my Passport/);
  assert.doesNotMatch(mail.text, /approved NOCTURNE/);
});

test('Secure sign-in retains a one-hour link and recovery instructions', () => {
  const mail = renderPassportSignInEmail({link});
  verifyLayout(mail.html);
  assert.match(mail.text, /ignore this email/);
  assert.match(mail.html, /Open Your Passport/);
  assert.ok(mail.text.includes(link));
  assert.ok(mail.html.includes(PASSPORT_MAGIC_LINK_TTL_LABEL));
  for (const bad of ['http://example.com/passport/verify?token=t','https://example.com/passport','https://example.com/passport/verify','javascript:alert(1)']) {
    assert.throws(() => renderPassportActivationEmail({link:bad}));
    assert.throws(() => renderPassportSignInEmail({link:bad}));
  }
});

test('AUREVA invitation keeps verified price, age, time and opt-out, not private tokens', () => {
  const mail = aurevaInvitation(event,testOffer,'Sample Guest');
  verifyLayout(mail.html,{eventArt:true});
  for (const term of ['First Light: $55','Saturday, January 23, 2027','7:00 PM','3:00 AM','21+','opt out']) {
    assert.ok(mail.text.includes(term),term);
  }
  assert.match(mail.html, /View my invitation/);
  assert.doesNotMatch(mail.html, /token=/);
});

test('Invitation, ticket and generic transactional emails retain live links and key details', () => {
  const invite = renderInvitationEmail({event,name:'Sample Guest',code:'AUR-TEST-DEMO-QAAA',expiresAt:'2027-01-22T10:00:00Z',site});
  verifyLayout(invite.html,{eventArt:true});
  assert.ok(invite.html.includes(invite.redeemUrl));
  assert.match(invite.text,/AUR-TEST-DEMO-QAAA/);
  const receipt = renderTicketEmail({event,name:'Sample Guest',ticket:{ticketId:'SYNTHETIC',ticketTierName:'First Light',ticketPriceCents:5500},payment:{amountTotal:5500},ticketUrl:site+'/ticket?token=synthetic'});
  verifyLayout(receipt,{eventArt:true});
  assert.match(receipt,/USD 55\.00/);
  assert.match(receipt,/Complete the participant waiver/);
  const notice = renderBrandedNoticeEmail({title:'Test',subject:'Test',event:null,message:'Test notice',actionUrl:site+'/passport'});
  verifyLayout(notice.html);
});

test('Cohort delivery path uses the new activation renderer without replacing outbox, address or tracking gates', () => {
  const source = readFileSync(new URL('../netlify/functions/admin-cohort.mjs',import.meta.url),'utf8');
  assert.match(source,/invite\?aurevaInvitation\(getEvent\(eventId\),offer,name\):renderPassportActivationEmail/);
  assert.match(source,/createMagicLink\(user\)/);
  assert.match(source,/claim\(s,'outbox\/'\+key/);
  assert.match(source,/expectedAddress&&address!==expectedAddress/);
  assert.match(source,/trackedEmail\(\{\.\.\.mail,eventId,kind:'cohort_'\+kind,to:address,key,sourceId:user.userId\}\)/);
});
