// Only explicitly typed business fields may be displayed or overridden.
export const catalog = new Map();
function add(group,key,description,type='',optional=false) {
  catalog.set(key,{group,key,description,type,optional});
}
for (const [key,description] of Object.entries({
  DATABASE_URL:'Neon database connection for inventory and relational records',
  STRIPE_SECRET_KEY:'Creates Stripe checkouts and manages payments and refunds',
  STRIPE_WEBHOOK_SECRET:'Verifies Stripe payment notifications',
  RESEND_API_KEY:'Authorizes sending through Resend',
  SITE_URL:'Base address for guest links and redirects',
  RESEND_WEBHOOK_SECRET:'Verifies Resend delivery events',
  ADMIN_KEY:'Master Admin login credential',
  ADMIN_SESSION_SECRET:'Signs administrator sessions',
  CHECKIN_KEY:'Door staff access credential',
  CHECKIN_SESSION_SECRET:'Signs door staff sessions',
  BAR_KEY:'Bartender access credential',
  BAR_SESSION_SECRET:'Signs bartender sessions',
  PASSPORT_SESSION_SECRET:'Authenticates guest Passport sessions',
  TICKET_ACCESS_SECRET:'Signs private ticket and scanner credentials',
  TICKET_QR_SECRET:'Required by launch checks. Scanner signing uses TICKET_ACCESS_SECRET',
  INVITE_ACCESS_SECRET:'Protects invitation access',
  TURNSTILE_SITE_KEY:'Identifies the Cloudflare challenge widget',
  TURNSTILE_SECRET_KEY:'Validates challenge responses on the server'
})) add('Platform',/^(DATABASE_|STRIPE_|RESEND_API)/.test(key)?key:'WILDONES_'+key,description);
for (const [name,label,type] of [
  ['HELP_EMAIL','Guest support address','email'],
  ['EMAIL_FROM','Resend sender, optionally Name <address>','sender'],
  ['APPLICATION_NOTIFY_TO','New application recipient','email'],
  ['EMAIL_ALERT_TO','Delivery alert recipient','email'],
  ['EMAIL_AUTOMATION_ENABLED','Scheduled email delivery is protected and cannot be changed here',''],
  ['TRANSACTIONAL_PREVIEW_TEST_ENABLED','Protected owner-only preview test control; disabled unless separately approved',''],
  ['TRANSACTIONAL_PREVIEW_TEST_RECIPIENT','Protected single independently verified owner preview recipient','']
]) add('Email','WILDONES_'+name,label,type,true);
export const realms=['AUREVA_2026','HALORA_2027','SUNVEIL_2027','NOCTURNE_2027'];
for (const realm of realms) {
  const group=realm.split('_')[0], prefix='WILDONES_'+realm+'_';
  const field=(name,label,type='',optional=false)=>add(group,prefix+name,label,type,optional||group!=='AUREVA');
  field('CAPACITY','No inventory reader. Review before removal. Use TICKET_CAPACITY.','legacy',true);
  field('TICKET_CAPACITY','Maximum admissions including active holds','capacity');
  field('COMMISSIONING_CHECKOUT_EMAILS','Restricts controlled checkout to authorized addresses','',true);
  if(group!=='AUREVA') field('TICKET_PRICE_CENTS','Single-tier admission in cents','cents',true);
  for(let n=1;n<=3;n++){
    const p='TICKET_PHASE'+n+'_';
    field(p+'NAME','Phase '+n+' label','name');
    field(p+'PRICE_CENTS','Phase '+n+' admission in cents','cents');
    if(n<3) field(p+'ENDS_AT','Phase '+n+' end, ISO timestamp with UTC offset','date');
  }
  field('DRINK_PACKAGE_PRICE_CENTS','Drink package in cents','cents');
  field('DRINK_PACKAGE_CREDITS','Drinks per package, 1–24','credits');
  field('LATE_STAY_PRICE_CENTS','Late checkout in cents','cents');
  field('LATE_STAY_DEPARTURE_TIME','Departure, e.g. 10:00 AM HST (enter 10:00 AM)','time');
  field('VENUE_NAME','Private venue name','name');
  field('VENUE_ADDRESS','Private guest arrival address','address');
  field('VENUE_INSTRUCTIONS','Directions and arrival notes','notes',true);
}
for(const [name,label] of Object.entries({
  INVITATION_CERTIFICATE_SHA:'Commit covered by the cohort invitation certificate',
  MARKETING_POSTAL_ADDRESS:'Postal address required for marketing delivery',
  CRM_BIRTHDAY:'Protected birthday email control',
  CRM_CHECKOUT:'Protected expired checkout email control',
  CRM_INVITATION:'Protected invitation email control',
  COMMUNITY_CERTIFIED_SHA:'Commit approved for community launch',
  FOUNDING_NUMBERING_ENABLED:'Enables permanent Founding Wild One numbers after the numbering migration is verified',
  COMMUNITY_ENABLED:'Enables community membership',
  LEGACY_IMPORT_ENABLED:'Permits legacy guest import in production',
  LEGACY_MIGRATION_SECRET:'Signs migration reviews and community launch approvals',
  RECOVERY_APPROVAL:'Validates one-off historical cohort recovery proof',
  COHORT_INVITES:'Controls cohort invitation access',
  CYCLE_REWARDS_ENABLED:'Enables cycle rewards',
  PASSPORT_ACCOUNT_SECURITY_ENABLED:'Enables Passport account security controls',
  PASSPORT_PASSWORD_ENABLED:'Enables Passport password access',
  WAIVER_RESIGN_APPROVED_EVENT:'Event approved for waiver re-signing',
  WAIVER_RESIGN_APPROVED_VERSION:'Approved waiver revision',
  WORM_REQUIRED:'Requires retention-locked waiver storage',
  WORM_RETENTION_DAYS:'Retention period in days',
  APPLE_PASS_TYPE_ID:'Apple pass identifier',APPLE_TEAM_ID:'Apple developer team',
  APPLE_PASS_KEY_PASSPHRASE:'Unlocks the pass signing key',
  PURCHASE_WALLET_REFRESH_ENABLED:'Protected receipt and VIP Wallet update service; separately approved published production only',
  GOOGLE_WALLET_ENABLED:'Enables Google Wallet issuance',
  GOOGLE_WALLET_CLASSES:'Maps events to pass classes',GOOGLE_WALLET_DOCUMENT_CLASS:'Approved issuer-owned generic receipt and VIP reference class',GOOGLE_WALLET_ISSUER_ID:'Google Wallet issuer',
  GOOGLE_WALLET_PRIVATE_KEY:'Signs Google passes',GOOGLE_WALLET_SERVICE_EMAIL:'Identifies Google service account'
})) add('Optional services','WILDONES_'+name,label,'',true);
for(const format of ['PEM','BASE64']) for(const [key,label] of Object.entries({PASS_CERT:'Pass certificate',PASS_KEY:'Pass signing key',WWDR_CERT:'Apple intermediate certificate'}))
  add('Optional services','WILDONES_APPLE_'+key+'_'+format,label+' in '+format,'',true);
for(const copy of ['PRIMARY','BACKUP']) for(const [key,label] of Object.entries({BUCKET:'Storage bucket',REGION:'Storage region',ACCOUNT_ID:'Expected owner',ACCESS_KEY_ID:'Credential identifier',SECRET_ACCESS_KEY:'Storage signing secret',SESSION_TOKEN:'Temporary credential token'}))
  add('Waiver archive','WILDONES_WORM_'+copy+'_'+key,copy+' • '+label,'',true);
export const editable=key=>!!catalog.get(key)?.type && catalog.get(key).type!=='legacy';

