export const FIRST_CYCLE='wild-ones-cycle-2026-2027';
export const LEGACY_EVENT='nocturne-2026-09-06';
export const REALMS=['light','balance','fire','night'];
export const CREDIT_CENTS=2000;
export const LEGACY_START=Date.parse('2026-09-06T15:00:00-10:00');
export const LEGACY_END=Date.parse('2026-09-07T03:00:00-10:00');
export function legacyVerified(record){
  const t=Date.parse(record?.checkedInAt||'');
  return record?.sourceEvent===LEGACY_EVENT && record?.attendance==='verified' && record?.revokedAt==null && Boolean(record?.ticketId) && t>=LEGACY_START && t<=LEGACY_END;
}
export function validAttendance(event,ticket,checkins,userId){
  if(!ticket||ticket.eventId!==event.eventId||ticket.userId!==userId||ticket.status!=='checked_in')return false;
  if(ticket.ticketSource!=='comp'&&!String(ticket.paymentId||'').startsWith('cs_live_'))return false;
  const t=Date.parse(ticket.checkedInAt||'');
  if(!Number.isFinite(t)||t<Date.parse(event.startsAt)-2*3600000||t>Date.parse(event.endsAt))return false;
  return checkins.some(c=>c.eventId===event.eventId&&c.userId===userId&&c.ticketId===ticket.ticketId&&c.checkedInAt===ticket.checkedInAt);
}
export function membership(events,legacy){
  const founding=legacyVerified(legacy);
  const cycleId=events[0]?.event?.cycleId||null;
  const cycleRealms=new Set(events.filter(x=>x.event.cycleId===cycleId&&x.verifiedAttendance&&REALMS.includes(x.event.realm)).map(x=>x.event.realm));
  if(founding&&cycleId===FIRST_CYCLE)cycleRealms.add('night');
  const complete=REALMS.every(r=>cycleRealms.has(r));
  const trusted=founding||events.some(x=>x.verifiedAttendance);
  return {founding,trusted,cycleId,completed:cycleRealms.size,complete,realms:[...cycleRealms],tier:complete?'Ambassador':cycleRealms.size>=2?'Insider':trusted?'Initiated':'Applicant',grandfatheredNight:founding&&cycleId===FIRST_CYCLE,legacyAttendedAt:founding?legacy.checkedInAt:null,rewardEligible:complete};
}
