// One outbound identity for all Enter Wild Ones transactional messages.
// Retain the old address only to attribute already-delivered historical QA events.
export const TRANSACTIONAL_SENDER = 'Wild Ones <access@enterwildones.com>';
export function isAuthorizedQaSender(value) {
  const sender=String(value||'').trim().toLowerCase();
  return ['access@enterwildones.com','access@mail.enterwildones.com'].some(
    address=>sender===address||sender.endsWith('<'+address+'>'));
}
