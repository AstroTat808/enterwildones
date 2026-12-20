import {catalog,editable,realms} from './_settings-catalog.mjs';
import {rawEnv} from './_env.mjs';
import {requireEvent} from './_events.mjs';
const mailbox=/^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
const integer=(v,max,min=1)=>/^[1-9]\d*$/.test(v)&&Number(v)>=min&&Number(v)<=max;
const rules={
  email:v=>mailbox.test(v),
  sender:v=>mailbox.test(v)||mailbox.test(v.match(/^[\p{L}\p{N} .’'&-]+ <([^<>]+)>$/u)?.[1]||''),
  boolean:v=>['true','false'].includes(v),
  cents:v=>integer(v,99999999,50),
  capacity:v=>integer(v,100000),
  credits:v=>integer(v,24),
  date:v=>/^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d{3})?)?(Z|[+-]\d\d:\d\d)$/.test(v)&&Number.isFinite(Date.parse(v)),
  time:v=>/^(0?[1-9]|1[0-2]):[0-5]\d [AP]M$/.test(v),
  name:v=>v.length<=100,address:v=>v.length<=400,notes:v=>v.length<=2000
};
const approved={
  TICKET_CAPACITY:'200',TICKET_PHASE1_NAME:'FIRST LIGHT RELEASE',TICKET_PHASE1_PRICE_CENTS:'5500',
  TICKET_PHASE1_ENDS_AT:'2027-01-10T10:00:00.000Z',TICKET_PHASE2_NAME:'FULL RADIANCE',
  TICKET_PHASE2_PRICE_CENTS:'6500',TICKET_PHASE2_ENDS_AT:'2027-01-17T10:00:00.000Z',
  TICKET_PHASE3_NAME:'ZENITH',TICKET_PHASE3_PRICE_CENTS:'7500',DRINK_PACKAGE_PRICE_CENTS:'7500',
  DRINK_PACKAGE_CREDITS:'6',LATE_STAY_PRICE_CENTS:'2500',LATE_STAY_DEPARTURE_TIME:'10:00 AM'
};
export function validate(previous,changes) {
  if(!changes||typeof changes!=='object'||Array.isArray(changes)||!Object.keys(changes).length) return 'Select a change first.';
  const next={...previous};
  const effective=k=>next[k]??rawEnv(k);
  for(const [k,value] of Object.entries(changes)){
    if(!editable(k)) return 'Protected or unknown setting.';
    const {type}=catalog.get(k);
    const old=effective(k);
    if(value===null) delete next[k];
    else if(typeof value==='string') next[k]=value.trim();
    else return 'Invalid value.';
    const v=effective(k);
    if(value===null&&!v&&!k.endsWith('_TICKET_CAPACITY')&&!approved[k.replace(/^WILDONES_AUREVA_2026_/,'')]) continue;
    if(!v||v.length>2000||/[\x00-\x09\x0b-\x1f\x7f]/.test(v)||type!=='notes'&&v.includes('\n')||
      (type!=='sender'&&/[<>]/.test(v))||!rules[type](v)) return 'Check the format of '+k;
    const fixed=approved[k.replace(/^WILDONES_AUREVA_2026_/,'')];
    if(fixed&&(type==='date'?new Date(v).toISOString():v)!==fixed) return 'Certified AUREVA terms require '+k+' to remain '+fixed;
    if(type==='capacity'&&Number(v)<Number(old)) return 'Capacity reductions require a locked inventory reconciliation.';
  }
  for(const realm of realms){
    const p='WILDONES_'+realm+'_', get=s=>effective(p+s);
    if(!Object.keys(changes).some(k=>k.startsWith(p+'TICKET_PHASE')))continue;
    const end1=Date.parse(get('TICKET_PHASE1_ENDS_AT')),end2=Date.parse(get('TICKET_PHASE2_ENDS_AT'));
    const third=get('TICKET_PHASE3_NAME')||get('TICKET_PHASE3_PRICE_CENTS')||get('TICKET_PHASE2_ENDS_AT');
    const starts=Date.parse(requireEvent(realm.toLowerCase().replace('_','-')).startsAt);
    if(!third&&!get('TICKET_PHASE1_ENDS_AT')&&!get('TICKET_PHASE1_NAME')&&!get('TICKET_PHASE2_NAME')&&
      !get('TICKET_PHASE1_PRICE_CENTS')&&!get('TICKET_PHASE2_PRICE_CENTS')&&get('TICKET_PRICE_CENTS'))continue;
    if(!(end1<starts)||third&&!(end1<end2&&end2<starts)||
       [1,2,...(third?[3]:[])].some(n=>!get('TICKET_PHASE'+n+'_NAME')||!rules.cents(get('TICKET_PHASE'+n+'_PRICE_CENTS'))))
      return 'Complete the tier names and prices with increasing deadlines before the event.';
  }
  return next;
}
