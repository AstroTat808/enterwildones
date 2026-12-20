export const EVENT='aureva-2026',MAX_AGE=300000;
const configIds=['database','admin','passport','inviteAccess','stripe','turnstile','email','ticketSigning','gate','bar','venue','inventory'].map(x=>'config-'+x);
const manual=(...ids)=>ids.map(id=>'manual-'+id);
export const STEPS=[
 {title:'Release and infrastructure',help:'Verify the exact deployed SHA, all mandatory release checks, infrastructure and approved commercial terms.',ids:[...configIds,'release','terms','stripe-live','window',...manual('pricing-approved')],prefixes:['workflow-','release-job-','hosted-'],links:[['Launch Control','/admin/launch']]},
 {title:'Historical admission and archive',help:'Match the original sandbox Stripe evidence to the exact ticket, user, invitation and reservation. Archive-only classification does not release a seat. Do not delete records.',ids:['historical','archive',...manual('stripe-checkout','waiver-archive-restore')],links:[['Historical reconciliation','/admin/launch#protectedCommissioning'],['Waiver Archive','/admin/waiver-archive']]},
 {title:'Authorized rehearsal guest',help:'Verify one approved, allowlisted guest, invitation delivery and redemption, and a real single-use Passport sign-in. Do not create duplicate active admission.',ids:manual('invitation-approval','invite-email-delivery','passport-login'),links:[['Applications & Invites','/admin'],['Identity Repair','/admin/passport-identity'],['Email Health','/admin/email'],['Guest Passport','/passport']]},
 {title:'Live $155 order',help:'Verify the dedicated order or record the protected owner deferral in Launch Control. Deferral is not a payment; first real customer fulfillment is monitored.',ids:['order',...manual('live-stripe-payment','drink-package','late-stay-addon')],links:[['Guest Passport','/passport'],['Verify order','/admin/launch#commissioningPanel'],['Guest Operations','/admin/operations']]},
 {title:'Waivers and QR',help:'Actual participant accepts both current agreements. Verify archived evidence and browser QR unlock only afterward. Wallet installs are optional.',ids:manual('waiver-qr','waiver-legal-approval','wallet-install','google-wallet-install'),links:[['Waiver Center','/admin/waivers'],['Rehearsal Checklist','/admin/rehearsal']]},
 {title:'Physical gate and bar',help:'On real staff devices, scan the browser QR, reject a duplicate, verify late stay and ID, activate a wristband, redeem six credits, reject a seventh, and test offline fallback. Record evidence in Rehearsal Checklist.',ids:['operational',...manual('gate-scan','bartender-redemption','late-stay-verify','offline-fallback')],links:[['Gate Check-In','/check-in'],['Bartender Console','/bar'],['Rehearsal Checklist','/admin/rehearsal']]},
 {title:'Financial and safety evidence',help:'Test controlled refund and failed payment handling. Document site inspection and staff safety briefing. Insurance is externally managed and optional. Do not manufacture evidence.',ids:manual('refund','failed-payment','insurance-confirmed','site-safety-inspection','safety-briefing'),links:[['Guest Operations','/admin/operations'],['Rehearsal Checklist','/admin/rehearsal'],['Event Day Readiness','/admin/event-day']]},
 {title:'Final authorization',help:'Resolve all findings and archive a fresh report. Use protected Launch Control for explicit sales authorization only when the server permits it. Emergency closure remains available there.',ids:['cross-system','rehearsal'],links:[['Protected Launch Control','/admin/launch#protectedCommissioning'],['Launch History','/admin/launch-history']]}
];
const OPTIONAL=new Set(manual('wallet-install','google-wallet-install','insurance-confirmed'));
const states=new Set(['passed','blocked','failed','pending','optional','deferred']);
const deferrable=new Set(['order','operational','cross-system']);
const salesOnlyIds=new Set(['waiver-qr','gate-scan','refund','failed-payment','waiver-legal-approval','safety-briefing','late-stay-verify','offline-fallback']);
function salesOnlyDeferral(data,g,now){
 const x=data.salesException;
 return x?.approved===true&&x.scope==='sales-only'&&x.eventAdmissionCertified===false&&data.release?.ready===true&&x.buildSha===data.release.sha&&
  x.rehearsalUpdatedAt===data.rehearsalUpdatedAt&&Date.parse(x.expiresAt)>now&&Array.isArray(x.gateIds)&&x.gateIds.length>0&&new Set(x.gateIds).size===x.gateIds.length&&x.gateIds.every(id=>salesOnlyIds.has(id))&&
  (g.id==='rehearsal'||x.gateIds.some(id=>g.id==='manual-'+id));
}

export function derive(data,now=Date.now()){
 const time=Date.parse(data?.report?.generatedAt||'');
 if(data?.report?.eventId!==EVENT||typeof data.canOpen!=='boolean'||typeof data.salesOpen!=='boolean'||!Array.isArray(data.gates)||!data.gates.length||!Number.isFinite(time)||time>now+30000||now-time>=MAX_AGE)throw Error('Missing or stale authenticated production evidence.');
 const rows=new Map();
 for(const g of data.gates){
  if(typeof g?.id!=='string'||!g.id||rows.has(g.id)||typeof g.label!=='string'||typeof g.detail!=='string'||typeof g.required!=='boolean'||!states.has(g.status)||g.required===OPTIONAL.has(g.id)||g.required&&g.status==='optional'||g.status==='deferred'&&!(deferrable.has(g.id)&&data.report?.deferral?.approved===true&&(data.report?.deferral?.eligible===true||data.salesOpen)||salesOnlyDeferral(data,g,now)))throw Error('Invalid or incomplete gate evidence.');
  rows.set(g.id,g);
 }
 const assigned=new Set(),missing=id=>({id,label:id,detail:'Required server observation unavailable. Refresh or inspect Launch Control.',required:!OPTIONAL.has(id),status:OPTIONAL.has(id)?'optional':'blocked'});
 const steps=STEPS.map(s=>{const gates=s.ids.map(id=>{assigned.add(id);return rows.get(id)||missing(id)});for(const prefix of s.prefixes||[]){const matches=[...rows.values()].filter(g=>g.id.startsWith(prefix));for(const g of matches){assigned.add(g.id);gates.push(g)}if(!matches.length)gates.push(missing(prefix+'missing'))}return {...s,gates}});
 steps.at(-1).gates.push(...[...rows.values()].filter(g=>!assigned.has(g.id)));
 if(!data.canOpen&&!data.salesOpen)steps.at(-1).gates.push({id:'server-decision',label:'Server launch authorization',detail:'The protected server has not permitted opening sales.',required:true,status:'blocked'});
 for(const s of steps){s.remaining=s.gates.filter(g=>g.required&&!['passed','deferred'].includes(g.status)).length;s.complete=s.remaining===0&&s.gates.some(g=>g.required)}
 const first=steps.findIndex(s=>!s.complete);
 const salesOnly=[...rows.values()].some(g=>g.status==='deferred'&&salesOnlyDeferral(data,g,now));
 return {steps,salesOnly,first:first<0?steps.length-1:first,completed:steps.filter(s=>s.complete).length,decision:data.salesOpen?(salesOnly?'SALES ONLY OPEN':'OPEN'):data.canOpen&&first<0?(salesOnly?'SALES ONLY READY FOR AUTHORIZATION':'READY FOR EXPLICIT AUTHORIZATION'):'NO-GO',time,reasons:Array.isArray(data.reasons)?data.reasons.filter(x=>typeof x==='string').slice(0,100):[]};
}
