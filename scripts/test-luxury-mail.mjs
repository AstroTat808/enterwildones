import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {
  renderPassportActivationEmail, renderPassportSignInEmail,
  renderInvitationEmail, renderTicketEmail, renderBrandedNoticeEmail, emailPalette
} from '../netlify/functions/_mail-templates.mjs';
import { PASSPORT_MAGIC_LINK_TTL_LABEL } from '../netlify/functions/_passport-link-policy.mjs';
import {getEvent, listEvents} from '../netlify/functions/_events.mjs';
import {aurevaInvitation} from '../netlify/functions/_aureva-invitation.mjs';

const site = 'https://enterwildones.com';
const link = site + '/passport/verify?token=synthetic-only&purpose=qa';
const event = getEvent('aureva-2026');
const testOffer = {scheduleComplete:true,name:'FIRST LIGHT RELEASE',phase:1,priceCents:5500};

function verifyLayout(html, {eventArt = false, realm = 'aureva'} = {}) {
  const images = [...html.matchAll(/<img\b[^>]*src="([^"]+)"/g)].map(m => m[1]);
  assert.deepEqual(images, eventArt ? [site + '/assets/images/realms/' + realm + '-email.png'] : [site + '/assets/images/brand/enter-wild-ones-email.png']);
  assert.match(html, /class="mail-shell"[^>]*width="100%"/);
  assert.match(html, /max-width:600px;width:100%/);
  assert.match(html, /@media screen and \(max-width:360px\)/);
  assert.match(html, /<html lang="en" dir="ltr">/);
  assert.equal([...html.matchAll(/<h1\b/g)].length, 1);
  assert.match(html, /role="presentation"/);
  if (eventArt) {
    assert.match(html, /class="mail-wordmark"[^>]*>ENTER WILD ONES<\/p>/);
    assert.match(html, /THE FOUR REALMS/);
    assert.doesNotMatch(html, /enter-wild-ones-email\.png/);
    assert.match(html, /<img\b[^>]*width="144" height="144"/);
  } else {
    assert.match(html, /alt="Enter Wild Ones — The Four Realms" width="252" height="70"/);
  }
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
  assert.ok(mail.html.indexOf('class="mail-cta"') < mail.html.indexOf('>Date</td>'));
  assert.equal([...mail.html.matchAll(/Realm I [·-] Light/gi)].length,1);
  assert.match(mail.subject, /First Light/);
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

const expectedRealmButton = {aureva:'#e7cb8e',halora:'#77e8de',sunveil:'#ffad70',nocturne:'#d9a33b'};
for (const realm of listEvents()) {
  test(realm.name + ' invitation, receipt and notice carry their own palette and official artwork', () => {
    const palette = emailPalette(realm);
    assert.equal(palette.button, expectedRealmButton[realm.slug]);
    const invite = renderInvitationEmail({event:realm,name:'Sample Guest',code:'SYNTHETIC-QA',expiresAt:'2027-01-01T10:00:00Z',site});
    const receipt = renderTicketEmail({event:realm,name:'Sample Guest',ticket:{ticketId:'SYNTHETIC',ticketTierName:'Demo',ticketPriceCents:5500},payment:{amountTotal:5500},ticketUrl:site+'/ticket?token=synthetic'});
    const notice = renderBrandedNoticeEmail({event:realm,title:'Your realm awaits',subject:'Synthetic notice',message:'Sample message',actionUrl:site+'/passport',details:[{label:'Status',value:'Design test'}]});
    for (const html of [invite.html,receipt,notice.html]) {
      verifyLayout(html,{eventArt:true,realm:realm.slug});
      for (const value of [palette.outer,palette.surface,palette.accent,palette.secondary,palette.title,palette.button,palette.buttonInk,palette.footer,palette.label]) assert.ok(html.includes(value),realm.slug+' missing '+value);
      assert.match(html,new RegExp('bgcolor="'+palette.button+'"'));
      assert.match(html,new RegExp('class="mail-cta"[^>]+color:'+palette.buttonInk+';background:'+palette.button));
      assert.ok(html.includes(realm.copy.eyebrow));
    }
    assert.ok(invite.html.includes(invite.redeemUrl));
    assert.match(receipt,/token=synthetic/);
    assert.match(notice.text,/https:\/\/enterwildones\.com\/passport/);
  });
}

function luminance(hex) {
  const rgb = hex.match(/[0-9a-f]{2}/gi).map(x=>parseInt(x,16)/255).map(x=>x<=.04045 ? x/12.92 : ((x+.055)/1.055)**2.4);
  return rgb[0]*.2126+rgb[1]*.7152+rgb[2]*.0722;
}
function contrast(a,b) {
  const values=[luminance(a),luminance(b)].sort((x,y)=>y-x);
  return (values[0]+.05)/(values[1]+.05);
}
test('Distinct fixed realm palettes pass WCAG AA text contrast on their actual email surfaces', () => {
  const palettes = [emailPalette(null),...listEvents().map(emailPalette)];
  assert.equal(new Set(palettes.map(p=>p.surface)).size,5);
  assert.equal(new Set(palettes.slice(1).map(p=>p.button)).size,4);
  for (const p of palettes) {
    for (const value of Object.values(p)) assert.match(value,/^#[0-9a-f]{6}$/i);
    for (const [foreground,background] of [
      ['title','surface'],['subtitle','surface'],['ink','surface'],['muted','surface'],
      ['label','surface'],['link','surface'],['label','footer'],['link','footer'],
      ['muted','footer'],['title','panel'],['label','panel'],['buttonInk','button']
    ]) {
      assert.ok(contrast(p[foreground],p[background])>=4.5,foreground+'/'+background+' '+p[foreground]+' '+p[background]);
    }
  }
});
test('Unknown or malicious event theme fields cannot influence styling or artwork hosts', () => {
  const malicious = {
    slug:'__proto__',name:'Unknown',theme:{accent:'red; background:url(https://attacker.invalid)'}
  };
  assert.equal(emailPalette(malicious),emailPalette(null));
  assert.equal(emailPalette({slug:'constructor'}),emailPalette(null));
  const mail = renderBrandedNoticeEmail({event:malicious,title:'Unknown realm',subject:'Test'});
  verifyLayout(mail.html);
  assert.doesNotMatch(mail.html,/attacker\.invalid|__proto__/);
  const trusted = {...event,theme:malicious.theme};
  assert.equal(emailPalette(trusted),emailPalette(event));
  const activation=renderPassportActivationEmail({name:'Sample Guest',link});
  assert.ok(activation.html.includes('bgcolor="#e7cb8e"'));
  verifyLayout(activation.html);
});

// PNG signatures and intrinsic dimensions prevent a missing, mislabeled or stretched mail asset.
test('All five official email marks are valid high-resolution PNGs',()=>{
  for(const realm of ['aureva','halora','sunveil','nocturne']){
    const png=readFileSync(new URL('../site/assets/images/realms/'+realm+'-email.png',import.meta.url));
    assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
    assert.equal(png.readUInt32BE(16),320);
    assert.equal(png.readUInt32BE(20),320);
    assert.equal(png[25],6,'transparent RGBA asset');
  }
  const master=readFileSync(new URL('../site/assets/images/brand/enter-wild-ones-email.png',import.meta.url));
  assert.equal(master.readUInt32BE(16),540);
  assert.equal(master.readUInt32BE(20),150);
});
