import {renderBrandedNoticeEmail} from './_mail-templates.mjs';

export function aurevaInvitation(event,offer,name){
 if(event?.eventId!=='aureva-2026'||!offer?.scheduleComplete||
    !Number.isSafeInteger(offer.priceCents)||offer.priceCents<=0||!offer.name)
  throw Error('Verified AUREVA offer required');
 const format=(date,options)=>new Intl.DateTimeFormat('en-US',{...options,timeZone:event.timezone}).format(new Date(date));
 const day=date=>format(date,{weekday:'long',month:'long',day:'numeric',year:'numeric'});
 const time=date=>format(date,{hour:'numeric',minute:'2-digit'}).replace(/\s+/g,' ');
 const tier=offer.phase===1?'First Light':offer.name;
 const price=new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',minimumFractionDigits:0}).format(offer.priceCents/100);
 const details=[
  {label:'Date',value:day(event.startsAt)},
  {label:'Hours',value:time(event.startsAt)+' – '+time(event.endsAt)+' HST the following morning'},
  {label:'Admission',value:event.minimumAge+'+'},
  {label:tier,value:price+' per ticket'}
 ];
 if(offer.endsAt)details.push({label:'Price through',value:day(Date.parse(offer.endsAt)-1)+' at '+time(Date.parse(offer.endsAt)-1)+' HST'});
 return renderBrandedNoticeEmail({
  event,name,title:'Enter the Light',subject:offer.phase===1?'AUREVA · Your First Light invitation':'Your invitation to AUREVA',
  preview:tier+' · '+price+' · '+day(event.startsAt),
  introduction:'Realm I · Light',
  message:`Your invitation to AUREVA awaits. Begin the Four Realms cycle with a night of electronic music on ${day(event.startsAt)}. ${tier} admission: ${price}.`,
  details,actionBeforeDetails:true,actionUrl:'https://enterwildones.com/passport',actionLabel:'View my invitation',
  note:'Your invitation does not reserve a ticket. Availability and current pricing are shown at checkout. To opt out of future invitations, email help@enterwildones.com.'
 });
}
