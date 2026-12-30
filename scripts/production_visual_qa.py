#!/usr/bin/env python3
from __future__ import annotations
import argparse, hashlib, json, os, re, subprocess, sys, time
from dataclasses import dataclass
from html.parser import HTMLParser
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import urlparse
from urllib.request import Request, urlopen

BASE=os.environ.get("PRODUCTION_BASE_URL","https://enterwildones.com").rstrip("/")
OUT=Path(os.environ.get("VISUAL_RESULTS","visual-results"))
SITE=Path("site")

REALMS=[
 {"slug":"aureva","eventId":"aureva-2026","name":"AUREVA","realm":"light","year":2026,"accessMode":"invitation","minimumAge":18,"ticketSalesOpen":True,"copy":{"eyebrow":"REALM I · LIGHT","tagline":"Where the cycle begins in light."},"routes":{"event":"/events/aureva"}},
 {"slug":"halora","eventId":"halora-2027","name":"HALORA","realm":"balance","year":2027,"accessMode":"invitation","minimumAge":18,"ticketSalesOpen":True,"copy":{"eyebrow":"REALM II · BALANCE","tagline":"The equilibrium of opposites."},"routes":{"event":"/events/halora"}},
 {"slug":"sunveil","eventId":"sunveil-2027","name":"SUNVEIL","realm":"fire","year":2027,"accessMode":"public","minimumAge":18,"ticketSalesOpen":True,"copy":{"eyebrow":"REALM III · FIRE","tagline":"The realm where fire becomes becoming."},"routes":{"event":"/events/sunveil"}},
 {"slug":"nocturne","eventId":"nocturne-2027","name":"NOCTURNE","realm":"night","year":2027,"accessMode":"invitation","minimumAge":18,"ticketSalesOpen":True,"copy":{"eyebrow":"REALM IV · NIGHT","tagline":"The realm that begins after dark."},"routes":{"event":"/events/nocturne"}}
]

PASSPORT={"authenticated":True,"user":{"userId":"qa-user","preferredName":"Test Visitor","fullName":"Synthetic Test Guest"},"cycle":{"completed":2,"total":4},"realms":[
 {"event":REALMS[0],"checkedIn":True,"ticket":{"status":"checked_in","ticketId":"WLD-AUR-QA-1","ticketUrl":"/ticket?token=qa-aureva"},"waiverSigned":True,"entitlements":[{"status":"active","addonType":"drink_package"}],"purchaseAvailable":False},
 {"event":REALMS[1],"checkedIn":False,"ticket":{"status":"paid","ticketId":"WLD-HAL-QA-2","ticketUrl":"/ticket?token=qa-halora"},"waiverSigned":True,"entitlements":[{"status":"active","addonType":"late_stay"}],"purchaseAvailable":False},
 {"event":REALMS[2],"checkedIn":False,"application":{"status":"approved"},"waiverSigned":False,"entitlements":[],"purchaseAvailable":False},
 {"event":REALMS[3],"checkedIn":False,"waiverSigned":False,"entitlements":[],"purchaseAvailable":False}
]}

def passport_purchase_fixture(state):
 """Authenticated contracts for the three reviewed AUREVA purchase states."""
 if state not in {"redeemed-locked", "redeemed-eligible", "purchased"}:
  raise ValueError("Unknown Passport purchase state: " + state)
 paid = state == "purchased"
 eligible = state == "redeemed-eligible"
 realms = [{"event":{**event, "ticketSalesOpen":False}, "checkedIn":False,
            "waiverSigned":False, "entitlements":[], "purchaseAvailable":False}
           for event in REALMS]
 realms[0].update({
  "application":{"status":"approved"},
  "invitation":{"invitationId":"qa-invite-jane", "status":"fulfilled" if paid else "redeemed", "maxTickets":1},
  "purchaseAvailable":eligible, "commissioningAccess":eligible,
  "ticket":{"ticketId":"WLD-AUR-QA-JANE", "status":"paid", "ticketUrl":"/ticket?token=qa-jane"} if paid else None,
  "entitlements":[{"status":"active", "addonType":"drink_package", "creditsPurchased":6, "creditsRemaining":6},
                  {"status":"active", "addonType":"late_stay", "departureTime":"10:00 AM HST"}] if paid else []
 })
 return {"authenticated":True, "user":{"userId":"qa-jane", "preferredName":"Jane", "fullName":"Jane Doe"},
         "cycle":{"completed":0, "total":4}, "realms":realms}

PASSPORT_COMPLETE={
 "authenticated":True,
 "user":PASSPORT["user"],
 "cycle":{"completed":4,"total":4},
 "realms":[
  {
   **entry,
   "checkedIn":True,
   "ticket":{
    **(entry.get("ticket") or {}),
    "status":"checked_in",
    "ticketId":(entry.get("ticket") or {}).get("ticketId") or f"WLD-{entry['event']['slug'][:3].upper()}-QA-COMPLETE",
    "ticketUrl":(entry.get("ticket") or {}).get("ticketUrl") or f"/ticket?token=qa-{entry['event']['slug']}"
   },
   "waiverSigned":True,
   "purchaseAvailable":False
  }
  for entry in PASSPORT["realms"]
 ]
}

APPS=[
 {"applicationId":"qa-app-1","status":"pending","fullName":"Rehearsal Guest","preferredName":"Rehearsal","email":"qa@example.invalid","phone":"0000000001","location":"Test Region A","instagram":"QA-SAMPLE-A","referral":"Wild Ones","community":"Music and arts","whyAttend":"Validate the guest journey.","groupNames":"QA Crew","conductAck":True,"selectionAck":True,"privacyAck":True,"createdAt":"2026-09-17T12:00:00-10:00"},
 {"applicationId":"qa-app-2","status":"approved","fullName":"Approved Guest","preferredName":"Approved","email":"approved@example.invalid","phone":"0000000002","location":"QA B","instagram":"QA-SAMPLE-B","createdAt":"2026-09-16T12:00:00-10:00","invitationId":"qa-invite-2","invitationEmailSentAt":"2026-09-16T13:00:00-10:00"}
]
ADMIN_APPS={"event":REALMS[0],"events":REALMS,"applications":APPS}
OVERVIEW={"totals":{"applications":145,"approved":97,"tickets":82,"checkedIn":31,"admissionRevenueCents":287500,"addonRevenueCents":84200,"drinkCreditsRedeemed":47},"events":[{"event":e,"applications":40+i,"tickets":20+i,"checkedIn":10+i,"admissionRevenueCents":70000+i*2500,"addonRevenueCents":18000+i*1000,"drinkPackages":12+i,"lateStayPasses":7+i} for i,e in enumerate(REALMS)],"generatedAt":"2026-09-17T22:00:00Z"}
OVERVIEW["vip"]={"vipTicketSales":12,"vipUpgradeOrders":4,"activeVipGuests":14,"activeUpgradedVipGuests":3,"vipTicketNetRevenueCents":183500,"vipUpgradeNetRevenueCents":27500,"vipNetRevenueCents":211000,"vipReviewPayments":1,"vipGuestReconciliationCount":0}
PACKAGES={"event":REALMS[0],"summary":{"drinkPackages":21,"drinkCreditsPurchased":126,"drinkCreditsRedeemed":47,"drinkCreditsRemaining":79,"wristbandsActivated":18,"lateStayPasses":8,"addonRevenueCents":63800,"refundedOrDisputed":2},"entitlements":[{"ticketId":"WLD-AUR-001","addonType":"drink_package","status":"active","creditsPurchased":6,"creditsRedeemed":2,"creditsRemaining":4,"wristbandCode":"A042"},{"ticketId":"WLD-AUR-002","addonType":"late_stay","status":"active"}]}
OPS={"event":REALMS[0],"events":REALMS,"stats":{"applications":88,"ticketsActive":47,"checkedIn":31,"invitationsActive":9,"comps":3,"refunded":2,"admissionRevenueCents":164500,"addonRevenueCents":63800,"approved":62,"invitationsRedeemed":54,"invitationsFulfilled":47,"activeAddons":29,"checkins":31,"pending":14},"tickets":[{"ticketId":"WLD-AUR-001","guestName":"Rehearsal Guest","email":"qa@example.invalid","status":"paid","ticketSource":"stripe","amountTotal":3500,"issuedAt":"2026-09-17T12:00:00Z"},{"ticketId":"WLD-AUR-002","guestName":"Checked In Guest","email":"checked@example.invalid","status":"checked_in","ticketSource":"comp","amountTotal":0,"issuedAt":"2026-09-17T11:00:00Z","checkedInAt":"2026-09-17T19:00:00Z"}],"invitations":[{"invitationId":"qa-invite-1","guestName":"Invited Guest","email":"invite@example.invalid","status":"redeemed","createdAt":"2026-09-16T12:00:00Z","expiresAt":"2026-10-01T12:00:00Z","purchaseCount":0}],"entitlements":[{"entitlementId":"qa-ent-1","ticketId":"WLD-AUR-001","addonType":"drink_package","status":"active","priceCents":6000,"purchasedAt":"2026-09-17T12:30:00Z","creditsRedeemed":2,"creditsRemaining":4},{"entitlementId":"qa-ent-2","ticketId":"WLD-AUR-002","addonType":"late_stay","status":"active","priceCents":2000,"purchasedAt":"2026-09-17T12:40:00Z","departureTime":"10:00 AM"}]}
ADDONS={"event":REALMS[0],"ticketId":"WLD-AUR-QA","addons":[
 {"addonType":"drink_package","name":"Drink Package","priceCents":7500,"description":"Prepaid festival drink credits.","credits":6,"status":"available","purchased":True,"entitlement":{"status":"active","creditsRemaining":4}},
 {"addonType":"late_stay","name":"Late Checkout / Car Camping","priceCents":2500,"description":"Remain onsite after the festival.","departureTime":"10:00 AM","status":"available","purchased":False},
 {"addonType":"vip","name":"VIP Access","priceCents":9000,"description":"Priority entry and VIP areas.","status":"coming_soon","purchased":False},
 {"addonType":"parking","name":"Reserved Parking","priceCents":2500,"description":"Reserved event parking.","status":"sold_out","purchased":False}
]}
ADDONS["vipUpgrade"]={"state":"available","priceCents":2500,"missing":[{"addonType":"late_stay","name":"Late Checkout / Car Camping","priceCents":2500,"departureTime":"10:00 AM","enabled":True}]}
ADDONS["waiverDisclosure"]={"late_stay":{"waiverVersion":"qa-late","waiverTextHash":"b"*64}}
ACCESS={"event":REALMS[0],"eligible":True,"purchaseAvailable":True,"priceCents":5500,"currency":"usd","offer":{"phase":1,"name":"FIRST LIGHT RELEASE","priceCents":5500},"addons":[{"addonType":"drink_package","name":"Drink Package","priceCents":7500,"credits":6,"enabled":True,"description":"Six prepaid drink credits."},{"addonType":"late_stay","name":"Late Checkout / Car Camping","priceCents":2500,"departureTime":"10:00 AM","enabled":True,"description":"Stay until 10 AM."}],"vip":{"name":"AUREVA VIP Pass","priceCents":15500,"admissionPriceCents":5500,"addonTypes":["drink_package","late_stay"],"drinkCredits":6,"departureTime":"10:00 AM"},"invitation":{"invitationId":"qa-invite","status":"redeemed","maxTickets":1},"existingTicketId":None,"waiverDisclosure":{"participant":{"waiverVersion":"qa-participant","waiverTextHash":"a"*64},"late_stay":{"waiverVersion":"qa-late","waiverTextHash":"b"*64}}}
APP_CONFIG={"event":REALMS[2],"turnstileSiteKey":"qa","applicationsReady":True}
IND_EVENT=[{"id":"gate","label":"Gate readiness","state":"green","detail":"Scanner ready"},{"id":"waivers","label":"Unsigned waivers","state":"yellow","detail":"4 pending"},{"id":"bar","label":"Bartender console","state":"green","detail":"Ready"},{"id":"wallet","label":"Apple Wallet","state":"yellow","detail":"Physical verification pending"}]
IND_LAUNCH=[{"id":"core","label":"Core platform","state":"green","detail":"Configured"},{"id":"stripe","label":"Stripe live mode","state":"red","detail":"TEST mode"},{"id":"wallet","label":"Apple Wallet (optional)","state":"yellow","detail":"Not configured — browser QR remains available"},{"id":"google-wallet","label":"Google Wallet (optional)","state":"yellow","detail":"Not configured — browser QR remains available"},{"id":"rehearsal","label":"Full rehearsal","state":"yellow","detail":"6 passed · 4 pending"}]
READINESS={"event":{**REALMS[0],"ticketSalesOpen":False},"events":REALMS,"config":{"database":True,"admin":True,"stripe":True,"stripeMode":"test","turnstile":True,"email":True,"ticketSigning":True,"gate":True,"bar":True,"passport":True,"venue":True,"wallet":False,"googleWallet":False},"coreReady":True,"coreBlockers":[],"launchReady":False,"launchBlockers":["Stripe live mode","Complete rehearsal checklist"],"blockers":[],"decisions":{"eventDay":{"go":False,"label":"NO-GO","summary":"Action required."},"live":{"go":False,"label":"NO-GO","summary":"Action required."},"launch":{"go":False,"label":"NO-GO","summary":"Launch blocked."},"rehearsal":{"go":False,"label":"NO-GO","summary":"4 pending."}},"indicators":{"eventDay":IND_EVENT,"live":IND_EVENT,"launch":IND_LAUNCH,"rehearsal":IND_LAUNCH},"live":{"counts":{"applications":88,"approved":62,"invitations":54,"activeTickets":47,"checkedIn":31,"unsignedWaivers":4,"signedWaivers":43,"refundedTickets":2,"activeAddons":29,"activeDrinkPackages":21,"activeWristbands":18,"creditsRedeemed":47,"creditsRemaining":79,"checkinRecords":31},"revenue":{"admissionCents":164500,"addonCents":63800,"totalCents":228300},"recentCheckins":[{"guestName":"QA Guest","ticketId":"WLD-AUR-QA","checkedInAt":"2026-09-17T18:30:00-10:00"}],"recentWristbands":[{"ticketId":"WLD-AUR-QA","wristbandCode":"A042","creditsRedeemed":2,"creditsRemaining":4,"updatedAt":"2026-09-17T18:35:00-10:00"}]},"rehearsal":{"tester":"QA","passed":6,"failed":0,"pending":4,"percent":60,"ready":False,"items":[{"id":"wallet-install","label":"Apple Wallet (optional)","detail":"Optional device test","optional":True,"status":"pending","note":""},{"id":"gate-scan","label":"Gate scan","detail":"Physical test","status":"pending","note":""},{"id":"bartender-redemption","label":"Bartender redemption","detail":"Physical test","status":"pending","note":""},{"id":"refund","label":"Refund","detail":"Physical test","status":"pending","note":""}]},"generatedAt":"2026-09-17T22:00:00Z"}
# Synthetic production commissioning contract: no live account, payment or inventory.
READINESS["archive"]={"mode":"local_verified","configured":True,"required":False,"healthy":False,"checkedAt":None}
READINESS["commissioning"]={"applicable":True,"expected":{"admissionCents":5500,"drinkCents":7500,"lateStayCents":2500,"credits":6,"totalCents":15500,"departureTime":"10:00 AM"},"exactPricing":True,"allowlistCount":0,"publicSalesOpen":False,"inventoryReady":False,"checkoutReady":False}
READINESS["pricing"]={"ticketPriceCents":5500,"ticketOffer":{"phase":1,"name":"FIRST LIGHT RELEASE","priceCents":5500},"ticketPhases":[{"phase":1,"name":"FIRST LIGHT RELEASE","priceCents":5500},{"phase":2,"name":"FULL RADIANCE","priceCents":6500},{"phase":3,"name":"ZENITH","priceCents":7500}],"ticketScheduleComplete":True,"vip":{"applicable":True,"configured":True,"current":{"phase":1,"releaseName":"FIRST LIGHT RELEASE","priceCents":15500,"drinkCredits":6,"departureTime":"10:00 AM"},"phases":[{"phase":1,"releaseName":"FIRST LIGHT RELEASE","priceCents":15500,"drinkCredits":6,"departureTime":"10:00 AM"},{"phase":2,"releaseName":"FULL RADIANCE","priceCents":16500,"drinkCredits":6,"departureTime":"10:00 AM"},{"phase":3,"releaseName":"ZENITH","priceCents":17500,"drinkCredits":6,"departureTime":"10:00 AM"}]},"drinkPackagePriceCents":7500,"drinkPackageCredits":6,"lateStayPriceCents":2500,"lateStayDepartureTime":"10:00 AM","approved":False,"ready":False}
READINESS["inventory"]={"configured":True,"capacity":200,"commissioned":False,"ready":False,"remaining":None,"held":0,"issued":0,"expectedIssued":47}
READINESS["launchBlockers"].extend(["Admission capacity / inventory reconciliation","Evidence archive recovery verification missing or stale"])
READINESS["coreReady"]=False
READINESS["coreBlockers"]=["Admission capacity / inventory reconciliation"]

@dataclass(frozen=True)
class Case:
 name:str
 path:str
 state:str="plain"
 wait:str|None="h1"

SUITES={
 "public":[Case("home","/","home","main"),Case("realm-quiz","/find-your-realm","plain","#quizIntro:not([hidden])"),Case("realm-quiz-result","/find-your-realm?realm=nocturne","plain","#quizResult:not([hidden])"),*[Case("event-"+r["slug"],"/events/"+r["slug"]) for r in REALMS],*[Case("apply-"+r["slug"],"/apply/"+r["slug"],"apply-"+r["slug"],"#gateNotice") for r in REALMS]],
 "transactional":[Case("passport-auth","/passport","passport","#account:not([hidden])"),Case("passport-login","/passport","passport-login","#login:not([hidden])"),Case("invite","/invite","plain","#inviteForm"),Case("ticket-access","/ticket-access?event=aureva","ticket-access","#buy:not([hidden])"),Case("public-tickets","/public-tickets/sunveil","public-tickets","#public-ticket-form"),Case("ticket-addons","/ticket/addons?token=qa-token","ticket-addons","#addons .card")],
 "admin":[Case("admin-applications","/admin","admin-apps","#adminPanel:not(.hidden)"),Case("admin-overview","/admin/overview","overview","#events .event"),Case("admin-packages","/admin/packages","packages","#report .metric"),Case("admin-operations","/admin/operations","operations","#opsPanel:not(.hidden)"),Case("admin-event-day","/admin/event-day","command","#indicatorGrid > *"),Case("admin-live","/admin/live","command","#indicatorGrid > *"),Case("admin-launch","/admin/launch","command","#indicatorGrid > *"),Case("admin-rehearsal","/admin/rehearsal","command","#indicatorGrid > *")],
 "staff":[Case("check-in","/check-in","check-in","#gate:not([hidden])"),Case("bar","/bar","bar","#bar:not([hidden])")]
}
VIEWPORTS={
 "chromium":[("phone-small",320,568,2),("phone",390,844,2),("phone-large",430,932,3),("landscape",844,390,1),("tablet",768,1024,2),("laptop",1024,768,1),("desktop-small",1366,768,1),("desktop",1440,1000,1),("wide",1920,1080,1)],
 "webkit":[("phone-small",320,568,2),("phone",390,844,2),("phone-large",430,932,3),("tablet",768,1024,2),("laptop",1024,768,1),("desktop-small",1366,768,1),("desktop",1440,1000,1),("wide",1920,1080,1)]
}
SHOTS={"chromium":{"phone-small","phone","phone-large","tablet","laptop","desktop-small","desktop","wide"},"webkit":{"phone-small","phone","phone-large","tablet","laptop","desktop-small","desktop","wide"}}

def fulfill(route,payload,status=200):
 route.fulfill(status=status,content_type="application/json",body=json.dumps(payload))

def fixtures(page,state):
 # A geometry-faithful, inert Cloudflare test iframe: never solve or bypass real challenges.
 page.add_init_script("""(() => {
  window.turnstile={
   render:(selector,options={})=>{
    const host=document.querySelector(selector);
    if(!host)throw new Error('Missing Turnstile QA host: '+selector);
    const compact=options.size==='compact',frame=document.createElement('iframe');
    const w=compact?150:300,h=compact?140:65;
    frame.title='Cloudflare security verification QA fixture';
    frame.dataset.turnstileQaWidget=compact?'compact':'normal';
    frame.style.cssText='display:block;border:0;flex:0 0 '+w+'px;width:'+w+'px;height:'+h+'px;max-width:none';
    host.append(frame);
    return 1;
   },
   getResponse:()=>'qa',reset:()=>{},remove:()=>{}
  };
  document.addEventListener('DOMContentLoaded',()=>{
   if(typeof window.onTurnstileLoad==='function')window.onTurnstileLoad();
  },{once:true});
 })()""")
 page.route("https://challenges.cloudflare.com/**",lambda r:r.fulfill(status=200,content_type="application/javascript",body=""))
 if state.startswith("apply-"):
  slug=state.removeprefix("apply-")
  event=next((x for x in REALMS if x["slug"]==slug),REALMS[0])
  cfg={"event":dict(event,applicationOpen=(slug=="aureva"),routes={"event":event["routes"]["event"],"apply":"/apply/"+slug}),"applicationsReady":True,"turnstileSiteKey":"qa"}
  page.route("**/api/app-config?*",lambda r:fulfill(r,cfg))
 elif state in {"passport-redeemed-locked", "passport-redeemed-eligible", "passport-purchased"}:
  page.route("**/api/passport",lambda r:fulfill(r,passport_purchase_fixture(state.removeprefix("passport-"))))
 elif state=="passport": page.route("**/api/passport",lambda r:fulfill(r,PASSPORT))
 elif state=="passport-complete":
  page.add_init_script("""try { localStorage.setItem('wildones:passport:completion:qa-user', JSON.stringify({aureva:false,halora:false,sunveil:false,nocturne:false})); } catch {}""")
  page.route("**/api/passport",lambda r:fulfill(r,PASSPORT_COMPLETE))
 elif state=="passport-login":
  page.route("**/api/passport",lambda r:fulfill(r,{"authenticated":False},401)); page.route("**/api/passport/config",lambda r:fulfill(r,{"turnstileSiteKey":"qa"}))
 elif state=="ticket-access": page.route("**/api/ticket/access?*",lambda r:fulfill(r,ACCESS))
 elif state=="public-tickets": page.route("**/api/app-config?*",lambda r:fulfill(r,APP_CONFIG))
 elif state=="ticket-addons": page.route("**/api/ticket/addons?*",lambda r:fulfill(r,ADDONS))
 elif state=="admin-apps":
  page.route("**/api/admin/auth",lambda r:fulfill(r,{"authenticated":True})); page.route("**/api/admin/applications*",lambda r:fulfill(r,ADMIN_APPS))
 elif state=="overview": page.route("**/api/admin/overview",lambda r:fulfill(r,OVERVIEW))
 elif state=="packages": page.route("**/api/admin/package-report?*",lambda r:fulfill(r,PACKAGES))
 elif state=="operations":
  page.route("**/api/admin/auth",lambda r:fulfill(r,{"authenticated":True})); page.route("**/api/admin/operations?*",lambda r:fulfill(r,OPS)); page.route("**/api/admin/applications*",lambda r:fulfill(r,ADMIN_APPS))
 elif state=="command":
  page.route("**/api/admin/readiness*",lambda r:fulfill(r,READINESS)); page.route("**/api/admin/auth",lambda r:fulfill(r,{"authenticated":True}))
 elif state=="check-in": page.route("**/api/check-in",lambda r:fulfill(r,{"event":REALMS[0]}))
 elif state=="bar": page.route("**/api/bar",lambda r:fulfill(r,{"authenticated":True,"event":REALMS[0]}))

def same_origin(url):
 return urlparse(url).netloc==urlparse(BASE).netloc

def dom(page):
 return page.evaluate("""() => {
 const vis=e=>{const s=getComputedStyle(e),r=e.getBoundingClientRect();return s.display!=='none'&&s.visibility!=='hidden'&&+s.opacity!==0&&r.width>0&&r.height>0};
 const ids=[...document.querySelectorAll('[id]')].map(e=>e.id).filter(Boolean);
 const dups=[...new Set(ids.filter((x,i)=>ids.indexOf(x)!==i))];
 const unlabeled=[...document.querySelectorAll('input:not([type=hidden]),select,textarea')].filter(e=>vis(e)&&!(e.labels?.length||e.getAttribute('aria-label')||e.getAttribute('aria-labelledby')||e.title)).map(e=>e.id||e.name||e.tagName);
 const unnamed=[...document.querySelectorAll('button,summary')].filter(e=>vis(e)&&!((e.innerText||'').trim()||e.getAttribute('aria-label')||e.getAttribute('aria-labelledby')||e.title)).map(e=>e.id||e.className||e.tagName);
 const broken=[...document.images].filter(i=>vis(i)&&(!i.complete||i.naturalWidth===0)).map(i=>i.src);
 const missingAlt=[...document.images].filter(i=>vis(i)&&!i.hasAttribute('alt')).map(i=>i.src);
 const tiny=[...document.querySelectorAll('button,input:not([type=hidden]),select,textarea,summary,.button')].filter(e=>{if(!vis(e))return false;const r=e.getBoundingClientRect();return r.width<30||r.height<30}).slice(0,20).map(e=>({tag:e.tagName,w:Math.round(e.getBoundingClientRect().width),h:Math.round(e.getBoundingClientRect().height)}));
 const h1=[...document.querySelectorAll('h1')].find(vis);
 return {title:document.title,h1:h1?.textContent?.trim()||'',overflow:document.documentElement.scrollWidth>document.documentElement.clientWidth+2,dups,unlabeled,unnamed,broken,missingAlt,tiny,text:(document.querySelector('main')?.innerText||'').trim().length};
 }""")


TRANSACTIONAL_TYPOGRAPHY={
 "passport-auth":{
   "tx-card-title":".passport-card .tx-card-title",
   "tx-body":".passport-card .tx-body",
   "tx-meta-label":".passport-card .tx-meta-label",
 },
 "passport-login":{
   "tx-section-title":"#login .tx-section-title",
   "tx-body":"#login .tx-body",
   "tx-label":".passport-header .tx-label",
 },
 "invite":{
   "tx-display-title":".invite-workflow .tx-display-title",
   "tx-subheadline":".invite-workflow > .tx-subheadline",
   "tx-meta-label":"#inviteForm .tx-meta-label",
 },
 "ticket-access":{
   "tx-page-title":".purchase .tx-page-title",
   "tx-body":"#status.tx-body",
   "tx-label":".purchase > .tx-label",
   "tx-meta-label":"#releaseCountdown.tx-meta-label",
 },
 "public-tickets":{
   "tx-page-title":".workflow-shell .tx-page-title",
   "tx-subheadline":".workflow-shell > .tx-subheadline",
   "tx-body":"#public-ticket-form .tx-body",
   "tx-meta-label":"#public-ticket-form .tx-meta-label",
 },
 "ticket-addons":{
   "tx-page-title":".workflow-shell .tx-page-title",
   "tx-subheadline":".workflow-shell > .tx-subheadline",
   "tx-card-title":"#addons .card .tx-card-title",
   "tx-body":"#addons .card .tx-body",
   "tx-meta-label":"#addons .card .tx-meta-label",
 },
}

def typography_contract_checks(page,case):
 cfg=TRANSACTIONAL_TYPOGRAPHY.get(case.name)
 if not cfg:return []
 payload=page.evaluate("""selectors => {
  const props=e=>{const s=getComputedStyle(e);return {
   family:s.fontFamily,size:s.fontSize,weight:s.fontWeight,line:s.lineHeight,
   tracking:s.letterSpacing,transform:s.textTransform,background:s.backgroundImage,
   fill:s.webkitTextFillColor,color:s.color
  }};
  const roles=['tx-display-title','tx-page-title','tx-section-title','tx-card-title','tx-subheadline','tx-body','tx-label','tx-meta-label'];
  const host=document.createElement('div');
  host.style.cssText='position:fixed;left:-200vw;top:0;visibility:hidden;pointer-events:none';
  for(const role of roles){const e=document.createElement('div');e.className=role;e.textContent='Typography contract';host.appendChild(e)}
  document.body.appendChild(host);
  const sample=Object.fromEntries(roles.map(role=>[role,props(host.querySelector('.'+role))]));
  const actual={};
  for(const [role,selector] of Object.entries(selectors)){
    const e=document.querySelector(selector);
    actual[role]=e?props(e):null;
  }
  host.remove();
  return {sample,actual};
 }""",cfg)
 f=[]
 sample=data=payload["sample"];actual=payload["actual"]
 def px(value):
  try:return float(str(value).replace("px",""))
  except Exception:return 0.0
 sizes={k:px(v["size"]) for k,v in sample.items()}
 if not (sizes["tx-display-title"]>sizes["tx-page-title"]>sizes["tx-section-title"]>sizes["tx-card-title"]>sizes["tx-subheadline"]>=sizes["tx-body"]>sizes["tx-label"]):
  f.append("shared transactional typography hierarchy is out of order")
 display_families={sample[x]["family"] for x in ("tx-display-title","tx-page-title","tx-section-title","tx-card-title")}
 ui_families={sample[x]["family"] for x in ("tx-subheadline","tx-body","tx-label","tx-meta-label")}
 if len(display_families)!=1:f.append("shared transactional display roles do not use one font family")
 if len(ui_families)!=1:f.append("shared transactional UI roles do not use one font family")
 for prop in ("family","size","weight","line","tracking","transform"):
  if sample["tx-label"][prop]!=sample["tx-meta-label"][prop]:f.append("tx-label and tx-meta-label diverged on "+prop)
 for role,style in actual.items():
  if style is None:
   f.append(case.name+" missing visible semantic typography role "+role)
   continue
  for prop in ("family","size","weight","line","tracking","transform"):
   if style[prop]!=sample[role][prop]:f.append(case.name+" "+role+" overrides shared "+prop+" ("+str(style[prop])+" != "+str(sample[role][prop])+")")
 if case.name.startswith("passport"):
  hero=page.evaluate("""() => {
   const h=document.querySelector('.passport-header .tx-display-title'),s=document.querySelector('.passport-header .tx-subheadline');
   if(!h||!s)return null;
   const hs=getComputedStyle(h),ss=getComputedStyle(s);
   return {headlineSize:parseFloat(hs.fontSize),subSize:parseFloat(ss.fontSize),headlineWeight:+hs.fontWeight,subWeight:+ss.fontWeight,subBackground:ss.backgroundImage,subFill:ss.webkitTextFillColor};
  }""")
  if not hero:f.append("Passport hero typography contract missing")
  else:
   if hero["subSize"]>=hero["headlineSize"]*.45:f.append("Passport subheadline competes with headline size")
   if hero["subWeight"]>=hero["headlineWeight"]:f.append("Passport subheadline must remain lighter than headline")
   if hero["subBackground"]!="none":f.append("Passport subheadline must not use a competing text gradient")
   if hero["subFill"] in ("transparent","rgba(0, 0, 0, 0)"):f.append("Passport subheadline must retain readable solid text fill")
 return f


def scroll_guest_masthead(page,browser_name,width,max_scroll):
 # Mobile WebKit cannot use Playwright Mouse.wheel(); standards-compliant
 # scrolling fires the real branding.js scroll handler at scrollY>72.
 top=min(220,max_scroll)
 if browser_name=="webkit" and width<900:
  page.evaluate("top=>window.scrollTo({top,behavior:'auto'})",top)
 else:
  page.mouse.wheel(0,top)
  page.wait_for_timeout(200)
  if page.evaluate("window.scrollY")<=72:
   page.evaluate("top=>window.scrollTo({top,behavior:'auto'})",top)
 page.wait_for_timeout(200)
 return page.evaluate("window.scrollY")

def wait_for_guest_masthead_styles(page):
 # Branding appends the shared stylesheets dynamically, with canonical masthead
 # geometry last. The body class can exist before any of those responses arrive.
 page.locator('body.wo-guest-masthead').wait_for(state='attached',timeout=10000)
 page.locator('head link[data-wild-ones-masthead][rel="stylesheet"]').wait_for(state='attached',timeout=10000)
 for _ in range(100):
  if page.evaluate("""() => {
   const canonical = document.querySelector('head link[data-wild-ones-masthead][rel="stylesheet"]');
   const sheets = [...document.querySelectorAll('head link[rel="stylesheet"]')]
     .filter(link => new URL(link.href, document.baseURI).origin === location.origin);
   return !!canonical && new URL(canonical.href, document.baseURI).pathname === '/assets/css/masthead-lockup.css'
     && !!canonical.sheet && !canonical.sheet.disabled && canonical.sheet.cssRules.length > 0
     && sheets.every(link => !!link.sheet && !link.sheet.disabled);
  }"""):
   return
  page.wait_for_timeout(100)
 raise RuntimeError("Guest masthead stylesheets did not load within 10 seconds")


def state_checks(page,case,width=None,browser_name="chromium"):
 f=typography_contract_checks(page,case)
 guest_header=page.locator(".topbar .brand").count()>0 and not (case.name.startswith("admin-") or case.name in ("check-in","bar"))
 if guest_header:
  # Wait for the canonical branding initializer before measuring geometry, then
  # force a known expanded starting state. This prevents route/load timing from
  # contaminating the compact-state assertion in the broader browser matrix.
  wait_for_guest_masthead_styles(page)
  # Disable CSS smooth scroll for deterministic initial geometry.
  page.evaluate("""() => {
   document.documentElement.style.scrollBehavior='auto';
   window.scrollTo({top:0,behavior:'auto'});
   document.body.classList.remove('masthead-scrolled');
  }""")
  page.locator('body:not(.masthead-scrolled)').wait_for(state='attached',timeout=5000)
  for _ in range(20):
   if page.evaluate("window.scrollY < 2 && !document.body.classList.contains('masthead-scrolled')"):break
   page.wait_for_timeout(100)
  page.wait_for_timeout(140)
  metrics=page.evaluate("""() => {
   const r=e=>{const b=e?.getBoundingClientRect(),s=e?getComputedStyle(e):null;return e?{x:b.x,y:b.y,w:b.width,h:b.height,font:s.fontSize,tracking:s.letterSpacing,display:s.display,visibility:s.visibility,opacity:+s.opacity}:null};
   const header=document.querySelector('.topbar'),brand=header?.querySelector('.brand'),icon=header?.querySelector('.brand-icon'),img=icon?.querySelector('img'),label=header?.querySelector('.brand-label'),sub=label?.querySelector('span');
   const ims=img?getComputedStyle(img):null;
   return {header:r(header),brand:r(brand),icon:r(icon),image:r(img),label:r(label),sub:r(sub),labelText:(label?.childNodes?.[0]?.textContent||'').trim(),subText:(sub?.textContent||'').trim(),imageSrc:img?.getAttribute('src')||'',naturalW:img?.naturalWidth||0,naturalH:img?.naturalHeight||0,objectFit:ims?.objectFit||''};
  }""")
  def masthead_px(value):
   try:return float(str(value).replace("px",""))
   except Exception:return 0.0
  def masthead_center_delta(a,b):
   return abs((a["y"]+a["h"]/2)-(b["y"]+b["h"]/2))
  def masthead_minimums(w,compact=False):
   if w>=1024:return {"icon":96 if compact else 118,"label":10.8 if compact else 12.5,"sub":6.3 if compact else 7.2}
   if w>=700:return {"icon":72 if compact else 84,"label":8.4 if compact else 9.2,"sub":5.6 if compact else 6.0}
   if w>350:return {"icon":66 if compact else 76,"label":7.7 if compact else 8.4,"sub":5.2 if compact else 5.6}
   return {"icon":58 if compact else 64,"label":7.2 if compact else 7.7,"sub":4.9 if compact else 5.2}
  def validate_masthead(m,compact=False):
   phase="compact" if compact else "expanded";mins=masthead_minimums(width or 0,compact)
   header,brand,icon,image,label,sub=[m.get(k) for k in ("header","brand","icon","image","label","sub")]
   if not all((header,brand,icon,image,label,sub)):f.append("guest masthead structure incomplete in "+phase+" header");return
   if m["labelText"]!="ENTER WILD ONES":f.append("guest masthead ENTER WILD ONES label missing in "+phase+" header")
   if m["subText"]!="THE FOUR REALMS":f.append("guest masthead THE FOUR REALMS label missing in "+phase+" header")
   if m["imageSrc"]!="/assets/images/realms/enter-wild-ones-emblem.svg":f.append("guest masthead uses wrong emblem asset in "+phase+" header")
   if m["objectFit"]!="contain":f.append("guest masthead emblem must use object-fit contain in "+phase+" header")
   if icon["h"]<=0 or abs((icon["w"]/icon["h"])-(960/735))>.015:f.append("guest masthead emblem is stretched in "+phase+" header")
   if abs(image["w"]-icon["w"])>1 or abs(image["h"]-icon["h"])>1:f.append("guest masthead image does not fill its ratio-safe box in "+phase+" header")
   if icon["y"]<header["y"]-1.5 or icon["y"]+icon["h"]>header["y"]+header["h"]+1.5:f.append("guest masthead emblem is clipped in "+phase+" header")
   if brand["y"]<header["y"]-1.5 or brand["y"]+brand["h"]>header["y"]+header["h"]+1.5:f.append("guest masthead lockup is clipped in "+phase+" header")
   if min(icon["y"]-header["y"],header["y"]+header["h"]-(icon["y"]+icon["h"]))<4:f.append("guest masthead emblem lacks vertical breathing room in "+phase+" header")
   if masthead_center_delta(icon,label)>6:f.append("guest masthead emblem and wordmark are vertically misaligned in "+phase+" header")
   if masthead_center_delta(brand,header)>2:f.append("guest masthead lockup is not vertically centered in "+phase+" header")
   if icon["w"]<mins["icon"]:f.append("guest masthead emblem is undersized in "+phase+" header")
   if masthead_px(label["font"])<mins["label"]:f.append("guest masthead ENTER WILD ONES text is undersized in "+phase+" header")
   if masthead_px(sub["font"])<mins["sub"]:f.append("guest masthead THE FOUR REALMS text is undersized in "+phase+" header")
  validate_masthead(metrics,False)
  initial_h=metrics["header"]["h"] if metrics.get("header") else None
  # Exercise the real scroll-triggered compact state when the page is tall enough.
  # Short pages fall back to the same canonical class the branding controller uses.
  # Real scroll position and compact header class must both be present.
  max_scroll=page.evaluate("Math.max(document.documentElement.scrollHeight-innerHeight,0)")
  if max_scroll>90:
   position=scroll_guest_masthead(page,browser_name,width or 0,max_scroll)
   if position<=72:f.append("guest masthead did not reach scroll threshold")
  else:
   page.evaluate("document.body.classList.add('masthead-scrolled')")
  # Keep the original 5-second compact-state tolerance and log a
  # failed assertion without discarding the page's diagnostic state.
  try:page.locator('body.masthead-scrolled').wait_for(state='attached',timeout=5000)
  except Exception as e:f.append("guest masthead compact-state wait failed: "+str(e))
  scroll_details=page.evaluate("""() => ({
    scrollY:window.scrollY, bodyScroll:document.body.scrollTop,
    rootScroll:document.documentElement.scrollTop,
    scrollHeight:document.documentElement.scrollHeight,
    innerHeight:window.innerHeight, compact:document.body.classList.contains('masthead-scrolled'),
    guest:document.body.classList.contains('wo-guest-masthead'),
    brandingLoaded:!!document.querySelector('.topbar .brand'),
    bodyClass:document.body.className
  })""")
  if browser_name=="webkit":
   print("WEBKIT_SCROLL_STATE "+json.dumps({"case":case.name,"width":width,"details":scroll_details}),flush=True)
  if not scroll_details["compact"]:
   f.append("guest masthead did not enter compact state after real scrolling")
  page.wait_for_timeout(360)
  compact_metrics=page.evaluate("""() => {
   const r=e=>{const b=e?.getBoundingClientRect(),s=e?getComputedStyle(e):null;return e?{x:b.x,y:b.y,w:b.width,h:b.height,font:s.fontSize,tracking:s.letterSpacing,display:s.display,visibility:s.visibility,opacity:+s.opacity}:null};
   const header=document.querySelector('.topbar'),brand=header?.querySelector('.brand'),icon=header?.querySelector('.brand-icon'),img=icon?.querySelector('img'),label=header?.querySelector('.brand-label'),sub=label?.querySelector('span'),ims=img?getComputedStyle(img):null;
   return {header:r(header),brand:r(brand),icon:r(icon),image:r(img),label:r(label),sub:r(sub),labelText:(label?.childNodes?.[0]?.textContent||'').trim(),subText:(sub?.textContent||'').trim(),imageSrc:img?.getAttribute('src')||'',naturalW:img?.naturalWidth||0,naturalH:img?.naturalHeight||0,objectFit:ims?.objectFit||''};
  }""")
  validate_masthead(compact_metrics,True)
  compact_h=compact_metrics["header"]["h"] if compact_metrics.get("header") else None
  if initial_h and compact_h and compact_h>=initial_h-1:f.append("guest masthead did not compact after scroll")
  page.evaluate("""() => {
   document.documentElement.style.scrollBehavior='auto';
   window.scrollTo({top:0,behavior:'auto'});
   document.body.classList.remove('masthead-scrolled');
  }""")
  for _ in range(20):
   if page.evaluate("window.scrollY < 2 && !document.body.classList.contains('masthead-scrolled')"):break
   page.wait_for_timeout(100)
  page.wait_for_timeout(140)
 # Transactional typography is a release contract: semantic roles must resolve to one
 # shared hierarchy and live markup must not override the shared font metrics.
 transactional_required={
  "passport-auth":{
   "tx-display-title":".passport-header .tx-display-title",
   "tx-subheadline":".passport-header .tx-subheadline",
   "tx-section-title":".passport-account-copy .tx-section-title",
   "tx-card-title":"#realms .tx-card-title",
   "tx-body":"#progress.tx-body",
   "tx-label":".passport-member-kicker.tx-label",
   "tx-meta-label":".passport-cycle-meter-head .tx-meta-label",
  },
  "passport-login":{
   "tx-display-title":".passport-header .tx-display-title",
   "tx-subheadline":".passport-header .tx-subheadline",
   "tx-section-title":"#login .tx-section-title",
   "tx-body":"#login .tx-body",
   "tx-label":".passport-header .tx-label",
   "tx-meta-label":".passport-cycle-meter-head .tx-meta-label",
  },
  "invite":{
   "tx-display-title":".invite-workflow .tx-display-title",
   "tx-subheadline":".invite-workflow>.tx-subheadline",
   "tx-card-title":"[data-granted-name].tx-card-title",
   "tx-label":".invite-workflow>.tx-label",
   "tx-meta-label":".invite-workflow .tx-meta-label",
  },
  "ticket-access":{
   "tx-page-title":".ticket-access-page .tx-page-title",
   "tx-label":".ticket-access-page .tx-label",
   "tx-body":".ticket-access-page .tx-body",
  },
  "public-tickets":{
   "tx-page-title":".public-ticket-page .tx-page-title",
   "tx-subheadline":".public-ticket-page .tx-subheadline",
   "tx-label":".public-ticket-page .tx-label",
   "tx-meta-label":".public-ticket-page .tx-meta-label",
   "tx-body":".public-ticket-page .tx-body",
  },
  "ticket-addons":{
   "tx-page-title":".ticket-addons-page .tx-page-title",
   "tx-subheadline":".ticket-addons-page .tx-subheadline",
   "tx-card-title":"#addons .tx-card-title",
   "tx-meta-label":"#addons .tx-meta-label",
   "tx-body":"#addons .tx-body",
  },
 }
 if case.name in transactional_required:
  type_metrics=page.evaluate("""() => {
   const roles=['tx-display-title','tx-page-title','tx-section-title','tx-card-title','tx-subheadline','tx-body','tx-label','tx-meta-label'];
   const props=e=>{const s=getComputedStyle(e);return {family:s.fontFamily,size:s.fontSize,weight:s.fontWeight,line:s.lineHeight,tracking:s.letterSpacing,transform:s.textTransform}};
   const host=document.createElement('div');
   host.setAttribute('data-qa-type-contract','');
   host.style.cssText='position:fixed;left:-200vw;top:0;visibility:hidden;pointer-events:none';
   for(const role of roles){const e=document.createElement('div');e.className=role;e.textContent='Typography contract';host.appendChild(e)}
   document.body.appendChild(host);
   const sample=Object.fromEntries(roles.map(role=>[role,props(host.querySelector('.'+role))]));
   host.remove();
   return {sample};
  }""")
  sample=type_metrics["sample"]
  def px(v):
   try:return float(str(v).replace("px",""))
   except Exception:return 0.0
  display_group=[sample[x] for x in ("tx-display-title","tx-page-title","tx-section-title","tx-card-title")]
  ui_group=[sample[x] for x in ("tx-subheadline","tx-body","tx-label","tx-meta-label")]
  if len({x["family"] for x in display_group})!=1:f.append("transactional display roles do not share one font family")
  if len({x["family"] for x in ui_group})!=1:f.append("transactional UI roles do not share one font family")
  sizes={k:px(v["size"]) for k,v in sample.items()}
  if not (sizes["tx-display-title"]>sizes["tx-page-title"]>sizes["tx-section-title"]>sizes["tx-card-title"]>sizes["tx-subheadline"]>=sizes["tx-body"]>sizes["tx-label"]):
   f.append("transactional typography hierarchy is out of order: "+str(sizes))
  for prop in ("family","size","weight","line","tracking","transform"):
   if sample["tx-label"][prop]!=sample["tx-meta-label"][prop]:f.append("tx-label and tx-meta-label diverged on "+prop)
  for role,selector in transactional_required[case.name].items():
   loc=page.locator(selector).first
   if loc.count()==0:
    f.append(case.name+" missing semantic typography hook "+role+" at "+selector);continue
   actual=loc.evaluate("""e=>{const s=getComputedStyle(e);return {family:s.fontFamily,size:s.fontSize,weight:s.fontWeight,line:s.lineHeight,tracking:s.letterSpacing,transform:s.textTransform}}""")
   for prop in ("family","size","weight","line","tracking","transform"):
    if actual[prop]!=sample[role][prop]:f.append(case.name+" "+role+" overrides shared "+prop+": "+str(actual[prop])+" != "+str(sample[role][prop]))
 if case.state=="home":
  for s in ("#aureva","#halora","#sunveil","#nocturne"):
   if page.locator(s).count()!=1:f.append("missing "+s)
  # Homepage chrome geometry is a release contract, not a subjective screenshot check.
  vp=page.viewport_size or {}
  w=vp.get("width",width or 0)
  header=page.locator(".topbar").first
  icon=page.locator(".topbar .brand-icon").first
  footer=page.locator(".site-footer").first
  footer_logo=page.locator(".site-footer .footer-brand").first
  hb=header.bounding_box() if header.count() else None
  ib=icon.bounding_box() if icon.count() else None
  fb=footer.bounding_box() if footer.count() else None
  flb=footer_logo.bounding_box() if footer_logo.count() else None
  if w>=1024:
   if not hb or hb["height"]<110:f.append("homepage desktop header must remain at least 110px tall")
   if not ib or ib["width"]<118 or ib["height"]<90:f.append("homepage desktop emblem must remain visually prominent and proportionate")
   if fb and fb["height"]>82:f.append("homepage desktop footer exceeded 82px end-credit limit")
   if flb and (flb["width"]>52 or flb["height"]>52):f.append("homepage desktop footer logo exceeded compact size")
  elif w>=700:
   if not hb or hb["height"]<94:f.append("homepage tablet header must remain at least 94px tall")
   if not ib or ib["width"]<84:f.append("homepage tablet emblem is too small")
   if fb and fb["height"]>104:f.append("homepage tablet footer exceeded compact height")
  else:
   min_header=86 if w<=350 else 90
   min_icon=66 if w<=350 else 76
   if not hb or hb["height"]<min_header:f.append("homepage mobile header is too short")
   if not ib or ib["width"]<min_icon:f.append("homepage mobile emblem is too small")
   if fb and fb["height"]>112:f.append("homepage mobile footer exceeded compact height")
   if flb and (flb["width"]>48 or flb["height"]>48):f.append("homepage mobile footer logo exceeded compact size")
  gradient=page.evaluate("""() => {
 const q=s=>getComputedStyle(document.querySelector(s));
 const read=s=>{const x=q(s);return {bg:x.backgroundImage,fill:x.webkitTextFillColor,color:x.color}};
 return {
  kicker:read('.v2-passport .v2-kicker'),
  title:read('.v2-passport h2'),
  copy:read('.v2-passport .v2-passport-copy'),
  feature:read('.v2-passport .v2-passport-features span'),
  note:read('.v2-passport .v2-passport-note')
 };
}""")
  for name,style in gradient.items():
   if "gradient" not in style["bg"]:f.append("homepage Passport "+name+" is missing gradient text paint")
   if style["fill"] not in ("transparent","rgba(0, 0, 0, 0)"):f.append("homepage Passport "+name+" gradient text fill is not transparent")
  credential=page.evaluate("""() => {
    const section=document.querySelector('.v2-passport');
    const card=section.querySelector('.v2-passport-credential');
    const art=card?.querySelector('img');
    const copy=section.querySelector('.v2-passport-inner');
    const link=copy?.querySelector('a.button[href="/passport"]');
    if (!art || !copy || !link) return ['missing credential, copy or Passport link'];
    const [frame,mark,text,button,bounds]=[card,art,copy,link,section].map(el=>el.getBoundingClientRect());
    const issues=[];
    if (!art.naturalWidth || art.naturalWidth!==art.naturalHeight ||
        getComputedStyle(art).objectFit!=='contain' || mark.width<=0 || mark.height<=0 ||
        mark.left<frame.left || mark.right>frame.right || mark.top<frame.top || mark.bottom>frame.bottom)
      issues.push('master artwork missing, cropped or distorted');
    if (matchMedia('(min-width:861px)').matches ? text.right>frame.left : text.bottom>frame.top)
      issues.push('incorrect column or stacked layout');
    if ([frame,button].some(r=>r.left<bounds.left-1 || r.right>bounds.right+1 ||
        r.top<bounds.top-1 || r.bottom>bounds.bottom+1 || r.width<=0 || r.height<=0))
      issues.push('credential or link outside section');
    return issues;
  }""")
  f.extend("homepage Passport "+issue for issue in credential)
 elif case.name=="realm-quiz":
  vp=page.viewport_size or {}
  if vp.get("height",0)>=768:
   cta=page.locator("#quizStart")
   if not cta.is_visible():f.append("Find My Realm CTA missing")
   else:
    box=cta.bounding_box()
    if not box or box["y"]+box["height"]>vp["height"]:f.append("Find My Realm CTA must be visible above the fold")
 elif case.state.startswith("apply-"):
  slug=case.path.rsplit("/",1)[-1]
  form_visible=page.locator("#applyForm").is_visible()
  if slug=="aureva" and not form_visible:f.append("AUREVA application form should be open in QA fixture")
  if slug!="aureva" and form_visible:f.append(slug+" application form should remain gated in QA fixture")
 elif case.state=="passport":
  if page.locator("#realms .passport-card").count()!=5:f.append("Passport must render 4 realms + Master Cycle")
  if page.locator('[data-master-cycle="locked"]').count()!=1:f.append("Master Cycle credential missing")
  if page.locator("#cycleNodes .passport-cycle-node").count()!=4:f.append("cycle meter missing nodes")
  if page.locator(".passport-header .realm-gradient-title").count()!=1:f.append("premium title class missing")
  if page.locator(".passport-header .tx-subheadline").count()!=1:f.append("premium subheadline class missing")
  if (width or 0)>=901:
   master=page.locator('[data-master-cycle]').first
   grid=page.locator("#realms").first
   if master.count() and grid.count():
    mb=master.bounding_box();gb=grid.bounding_box()
    if not mb or not gb or abs(mb["x"]-gb["x"])>2 or abs(mb["width"]-gb["width"])>3:
     f.append("desktop Master Cycle credential must span the full Passport grid")
    layout=master.evaluate("""e=>{const s=getComputedStyle(e);return {display:s.display,cols:s.gridTemplateColumns}}""")
    if layout["display"]!="grid" or layout["cols"] in ("none",""):
     f.append("desktop Master Cycle credential must use the prestige two-column layout")
 elif case.state=="ticket-access":
  if "$55" not in page.locator("#price").inner_text():f.append("ticket price did not render")
  if page.locator("#participant-waiver-ack").count():
   if not page.locator("#waiver-disclosure").is_visible():f.append("Pre-purchase waiver disclosure missing")
   if not page.locator("#buy").is_disabled():f.append("Checkout enabled before acknowledgement")
   page.locator("#participant-waiver-ack").check()
   if page.locator("#buy").is_disabled():f.append("Checkout did not enable after acknowledgement")
   page.locator("#participant-waiver-ack").uncheck()
   if not page.locator("#buy").is_disabled():f.append("Checkout enabled after acknowledgement was withdrawn")
   if not page.locator("#vip-select").is_visible():f.append("VIP selector missing")
   else:
    page.locator("#vip-select").click()
    if "$155" not in page.locator("#bundle-total-price").inner_text():f.append("VIP total incorrect")
    if page.locator("#addon-options input:checked").count()!=2:f.append("VIP did not select both entitlements")
    page.locator("#participant-waiver-ack").check()
    if not page.locator("#buy").is_disabled():f.append("VIP bypassed late-stay disclosure")
    page.locator("#late-waiver-ack").check()
    if page.locator("#buy").is_disabled():f.append("VIP checkout disabled after both acknowledgements")
    page.locator("#standard-select").click()
    if "$55" not in page.locator("#bundle-total-price").inner_text():f.append("General admission total incorrect")
    page.locator("#participant-waiver-ack").uncheck()
    page.locator("#late-waiver-ack").uncheck(force=True) if page.locator("#late-waiver-ack").is_visible() else page.locator("#late-waiver-ack").evaluate("e=>{e.checked=false;e.dispatchEvent(new Event(\"change\"));}")
 elif case.state=="public-tickets":
  if "SUNVEIL" not in page.locator("[data-name]").inner_text():f.append("SUNVEIL branding missing")
 elif case.state=="ticket-addons":
  if page.locator("#addons .card").count()!=5:f.append("add-on state matrix incomplete")
  if "$25.00" not in page.locator(".vip-upgrade-price").inner_text():f.append("VIP remaining amount incorrect")
  if not page.locator(".vip-upgrade-card button").is_disabled():f.append("VIP late waiver acknowledgement missing")
  page.locator(".vip-upgrade-card input").check()
  if page.locator(".vip-upgrade-card button").is_disabled():f.append("VIP upgrade did not enable after waiver acknowledgement")
  page.locator(".vip-upgrade-card input").uncheck()
  for x in ("active","available","sold-out","coming-soon"):
   if page.locator(".addon-status-badge--"+x).count()<1:f.append("missing add-on state "+x)
 elif case.state=="admin-apps" and page.locator("#applicationList [data-select-id]").count()<2:f.append("admin application rows missing")
 elif case.state=="overview":
  if page.locator("#events .event").count()!=4:f.append("dashboard realm summaries missing")
  if not page.locator("#vip-overview").is_visible() or page.locator("#vip-metrics .card").count()!=9:f.append("VIP dashboard metrics missing")
  if "$2,110.00" not in page.locator("#vip-metrics").inner_text():f.append("VIP net revenue incorrect")
 elif case.state=="packages" and page.locator("#report .metric").count()<8:f.append("package metrics missing")
 elif case.state=="operations":
  if page.locator("#ticketRows .ops-row").count()<2:f.append("operations rows missing")
  for t in ("invites","comps","addons","reports","tickets"):
   page.locator('[data-tab="'+t+'"]').click(); page.wait_for_timeout(40)
   if not page.locator("#view"+t[0].upper()+t[1:]).is_visible():f.append("tab failed "+t)
 elif case.state=="command" and page.locator("#indicatorGrid > *").count()<3:f.append("command indicators missing")
 if case.name=="admin-launch":
  vip=page.locator("#vipPricingGrid .vip-commercial-card")
  if vip.count()!=3:f.append("VIP commercial release cards missing")
  else:
   expected=[("$155.00","FIRST LIGHT RELEASE"),("$165.00","FULL RADIANCE"),("$175.00","ZENITH")]
   for i,(price,label) in enumerate(expected):
    if vip.nth(i).locator("strong").inner_text()!=price or label not in vip.nth(i).locator("small").inner_text():f.append("VIP release price or label mismatch")
   if page.locator('#vipPricingGrid [data-current="true"]').count()!=1 or "CURRENT VIP PRICE" not in vip.first.inner_text():f.append("Current VIP release missing")
   note=page.locator("#vipPricingNote").inner_text()
   if "6 prepaid drink credits" not in note or "10:00 AM HST" not in note:f.append("VIP benefit details missing")
   if not vip.evaluate_all("(cards)=>cards.every(c=>c.scrollWidth<=c.clientWidth+1)"):f.append("VIP pricing cards overflow")

 elif case.state=="check-in" and not page.locator("#gate").is_visible():f.append("gate console missing")
 elif case.state=="bar" and not page.locator("#bar").is_visible():f.append("bar console missing")
 if case.name in ("passport-login","apply-aureva","public-tickets"):
  # Audit the rendered 300x65 / 150x140 iframe, not only the 100%-wide host.
  specs={
   "passport-login":{"widget":"#passport-turnstile-widget","button":"#send","order":"after"},
   "apply-aureva":{"widget":"#turnstile-widget","button":"#submitButton","order":"before"},
   "public-tickets":{"widget":"#public-turnstile-widget","button":"#public-ticket-form button[type=submit]","order":"before"},
  }
  spec=specs[case.name]
  try:page.locator(spec["widget"]+" iframe[data-turnstile-qa-widget]").wait_for(state="attached",timeout=5000)
  except Exception as e:f.append(case.name+" Turnstile mock did not render: "+str(e))
  layout=page.evaluate("""({widget:sel,button:target,order}) => {
   const host=document.querySelector(sel),button=document.querySelector(target),
         frame=host?.querySelector('iframe[data-turnstile-qa-widget]');
   if(!host||!button||!frame)return null;
   const w=host.getBoundingClientRect(),b=button.getBoundingClientRect(),
         i=frame.getBoundingClientRect(),margin=2;
   return {
    clearance:order==='after'?w.top-b.bottom:b.top-w.bottom,
    centerDelta:Math.abs((i.left+i.width/2)-(w.left+w.width/2)),
    fits:i.left>=w.left-margin&&i.right<=w.right+margin,
    availableWidth:w.width,iframeWidth:i.width,iframeHeight:i.height,
    widgetSize:frame.dataset.turnstileQaWidget,visible:getComputedStyle(host).display!=='none'
   };
  }""",spec)
  print("TURNSTILE_LAYOUT "+json.dumps({"case":case.name,"browser":browser_name,"viewport":width,"measurements":layout}),flush=True)
  if not layout:f.append(case.name+" Turnstile verification widget is missing")
  else:
   if not layout["visible"]:f.append(case.name+" Turnstile verification is hidden")
   if layout["clearance"]<20:f.append(case.name+" Turnstile must have 20px clearance from the submit button")
   if layout["centerDelta"]>2:f.append(case.name+" Turnstile iframe is not centered under the form")
   if not layout["fits"]:f.append(case.name+" Turnstile iframe overflows its container")
   expect="compact" if layout["availableWidth"]<300 else "normal"
   if layout["widgetSize"]!=expect:f.append(case.name+" Turnstile should render "+expect+" at this viewport")
   if expect=="compact" and layout["iframeHeight"]<130:f.append(case.name+" compact widget height was clipped")
 if width==320:
  if case.name=="realm-quiz-result":
   result_name=page.locator("#resultName")
   if not result_name.is_visible() or not result_name.inner_text().strip():f.append("320px realm result H1 regression: resultName must be visible and populated")
  overflow=page.evaluate("document.documentElement.scrollWidth>document.documentElement.clientWidth+2")
  if overflow:f.append("320px horizontal overflow regression")
  if case.name.startswith("event-"):
   header=page.locator(".topbar").first
   brand=page.locator(".topbar .brand").first
   menu=page.locator(".topbar .mobile-menu summary").first
   access=page.locator(".event-access").first
   if header.count() and brand.count() and menu.count():
    hb=header.bounding_box();bb=brand.bounding_box();mb=menu.bounding_box()
    if hb and bb and (bb["y"]<hb["y"]-1 or bb["y"]+bb["height"]>hb["y"]+hb["height"]+1):f.append("320px event header brand is clipped")
    if hb and mb and abs((mb["y"]+mb["height"]/2)-(hb["y"]+hb["height"]/2))>6:f.append("320px mobile menu is not vertically centered")
   if access.count():
    ab=access.bounding_box()
    if ab and (ab["x"]<-1 or ab["x"]+ab["width"]>321):f.append("320px event access card is not centered within viewport")
 if case.state=="passport":
  unloaded=page.locator("#realms img").evaluate_all("els=>els.filter(i=>!i.complete||i.naturalWidth===0).map(i=>i.src)")
  if unloaded:f.append("Passport realm images must be fully decoded before audit")
 return f

_startup_retry_used = False

def launch_browser(browser_type, **options):
 """Retry one confirmed pre-session SIGSEGV per QA process, never a test."""
 global _startup_retry_used
 try:
  return browser_type.launch(**options)
 except Exception as error:
  details=str(error)
  if (_startup_retry_used or type(error).__name__ != "TargetClosedError"
      or not details.startswith("BrowserType.launch:")
      or "<process did exit: exitCode=null, signal=SIGSEGV>" not in details):
   raise
  _startup_retry_used=True
  print(f"::warning::Browser startup SIGSEGV ({browser_type.name}). Retrying launch once before any page is created.",flush=True)
  time.sleep(1)
  return browser_type.launch(**options)


def scroll_menu_control(control):
 # WebKit may never report compositor stability on an animated masthead.
 # Scroll synchronously, then require a real unobstructed hit in the panel.
 return control.evaluate("""el=>{
   el.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});
   const panel=el.closest('dialog:modal .admin-sidebar-panel');
   if (!panel) return false;
   const r=el.getBoundingClientRect(), b=panel.getBoundingClientRect();
   const x=r.left+r.width/2, y=r.top+r.height/2;
   return r.width>0 && r.height>0 && r.top>=b.top-1 && r.bottom<=b.bottom+1 &&
          x>=0 && x<innerWidth && y>=0 && y<innerHeight &&
          el.contains(document.elementFromPoint(x,y));
 }""",timeout=4000)


def touch_menu_control(page,target):
 # Mobile WebKit can keep the topbar animating, preventing Locator.tap()
 # from achieving Playwright's "stable" actionability condition. A real
 # coordinate-based touchscreen tap must still hit a visible, unobstructed
 # summary; never fire synthetic click/DOM events or force an element open.
 hit=target.evaluate("""el=>{
  const r=el.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;
  const front=document.elementFromPoint(x,y);
  return {x,y,w:r.width,h:r.height,viewportW:innerWidth,viewportH:innerHeight,
    visible:!!r.width&&!!r.height&&!!front&&(front===el||el.contains(front)),
    front:front?.tagName||null};
 }""")
 if not hit["visible"] or not (0<=hit["x"]<hit["viewportW"] and 0<=hit["y"]<hit["viewportH"]):
  raise AssertionError("Mobile menu control is hidden, obscured, or outside the viewport: "+json.dumps(hit))
 print("WEBKIT_MENU_TOUCH_TARGET "+json.dumps(hit),flush=True)
 page.touchscreen.tap(hit["x"],hit["y"])

def mobile_menu(page,width,browser_name="chromium"):
 if width>850 or page.locator("details.mobile-menu summary").count()==0:return None
 s=page.locator("details.mobile-menu summary").first
 def activate():
  # Exercise a real touch gesture while preserving the visible/hit-target
  # assertion, instead of waiting forever for a CSS-animated stable element.
  if browser_name=="webkit" and width<900:touch_menu_control(page,s)
  else:s.click(timeout=10000)
 directory=page.locator("details.mobile-menu").first
 admin=directory.get_attribute("data-admin-directory") is not None
 activate()
 if admin and page.evaluate("typeof HTMLDialogElement !== 'undefined' && typeof HTMLDialogElement.prototype.showModal === 'function'"):
  # The admin panel is reparented to the top layer. The original trigger
  # is inert until dismissal, so a second tap must target the modal itself.
  dialog=page.locator("dialog[data-admin-sidebar-dialog][open]")
  dialog.wait_for(state="visible",timeout=4000)
  if not s.evaluate("""trigger=>{
   const modal=document.getElementById(trigger.getAttribute('aria-controls'));
   if (!trigger.parentElement.open || trigger.getAttribute('aria-expanded')!=='true' ||
       !modal?.matches('dialog[data-admin-sidebar-dialog]:modal') ||
       !document.documentElement.classList.contains('admin-drawer-open')) return false;
   const panel=modal.querySelector('.admin-sidebar-panel');
   if (!panel || !panel.contains(document.activeElement)) return false;
   const r=panel.getBoundingClientRect();
   return Math.abs(r.top)<=2 && Math.abs(r.bottom-innerHeight)<=2 &&
      r.left>=-2 && r.right<=innerWidth+2 && r.width>0 &&
      panel.contains(document.elementFromPoint(r.left+r.width/2,r.bottom-12));
  }"""):return False
  link=dialog.locator('nav[aria-label="Master admin pages"] a:visible').first
  link.wait_for(state="visible",timeout=4000)
  if not scroll_menu_control(link):return False
  close=dialog.locator("[data-admin-nav-close]")
  if not scroll_menu_control(close):return False
  if browser_name=="webkit":touch_menu_control(page,close)
  else:close.click(timeout=4000)
  dialog.wait_for(state="detached",timeout=4000)
  return s.evaluate("""trigger=>!trigger.parentElement.open &&
    trigger.getAttribute('aria-expanded')==='false' && trigger===document.activeElement &&
    !document.documentElement.classList.contains('admin-drawer-open') &&
    !!trigger.parentElement.querySelector('.admin-sidebar-panel')""")
 # Public navigation and browsers without native dialog support retain
 # the original disclosure contract.
 page.wait_for_timeout(120)
 ok=page.locator("details.mobile-menu").first.get_attribute("open") is not None and page.locator("details.mobile-menu[open] nav a:visible").count()>0
 if ok:activate()
 return ok

def viewport_groups(browser_name, group):
 if group == "all": return VIEWPORTS[browser_name]
 if browser_name != "webkit" or group not in ("0","1","2","3"):
  raise ValueError("Sharding is supported only for named WebKit viewport groups")
 selected=[vp for index,vp in enumerate(VIEWPORTS[browser_name]) if index % 4 == int(group)]
 if not selected: raise ValueError("Empty viewport shard")
 return selected

def guarded_browser_cleanup(close, root, label, browser_name):
 if browser_name!="webkit": return close()
 # Playwright WebKit's MiniBrowser can freeze when closing a failed renderer;
 # kill this check with evidence instead of timing out the entire CI job.
 from threading import Timer
 def watchdog_fail():
  details={"kind":"webkit_cleanup_timeout","step":label,"limit_seconds":20}
  print("WEBKIT_CLEANUP_TIMEOUT "+json.dumps(details),flush=True)
  (root/"cleanup-timeout.json").write_text(json.dumps(details,indent=2),encoding="utf-8")
  os._exit(1)
 watchdog=Timer(20,watchdog_fail);watchdog.daemon=True;watchdog.start()
 try: return close()
 finally: watchdog.cancel()

def browser_mode(suite,browser_name,viewport_group="all",case_name=None,viewport_name=None):
 from playwright.sync_api import sync_playwright
 groups=viewport_groups(browser_name,viewport_group)
 if viewport_name:
  groups=[vp for vp in groups if vp[0]==viewport_name]
  if not groups:raise ValueError("Requested viewport is not in the selected browser shard")
 cases=SUITES[suite]
 if case_name:
  cases=[case for case in cases if case.name==case_name]
  if not cases:raise ValueError("Requested test case is not in the selected suite")
 suffix="" if viewport_group=="all" else "-shard"+viewport_group
 if viewport_name:suffix+="-"+viewport_name
 if case_name:suffix+="-"+case_name
 root=OUT/(suite+"-"+browser_name+suffix);root.mkdir(parents=True,exist_ok=True);results=[]
 progress=root/"progress.jsonl"
 with sync_playwright() as p:
  browser=launch_browser(getattr(p,browser_name))
  for vp,w,h,dpr in groups:
   ctx=browser.new_context(viewport={"width":w,"height":h},device_scale_factor=dpr,is_mobile=w<900,has_touch=w<900,color_scheme="dark")
   for case in cases:
    page=ctx.new_page();errors=[];console=[];reqfail=[];assetfail=[];crashes=[]
    page.on("crash",lambda _:crashes.append("WebKit renderer crashed"))
    page.on("pageerror",lambda e:errors.append(str(e)))
    page.on("console",lambda m:console.append(m.text) if m.type=="error" and "challenges.cloudflare.com" not in m.text and not (case.state=="passport-login" and "401 (Unauthorized)" in m.text) else None)
    page.on("requestfailed",lambda r:reqfail.append(r.url) if same_origin(r.url) and not (r.resource_type=="image" and "ERR_ABORTED" in str(r.failure).upper()) else None)
    page.on("response",lambda r:assetfail.append({"url":r.url,"status":r.status}) if same_origin(r.url) and r.status>=400 and r.request.resource_type in {"document","script","stylesheet","image","font"} else None)
    fixtures(page,case.state);rep={"suite":suite,"browser":browser_name,"viewport":vp,"width":w,"case":case.name,"path":case.path}
    try:
     if browser_name=="webkit":print(f"WEBKIT_STAGE begin suite={suite} case={case.name} viewport={vp}",flush=True)
     resp=page.goto(BASE+case.path,wait_until="domcontentloaded",timeout=45000);rep["status"]=resp.status if resp else 0
     if browser_name=="webkit":print(f"WEBKIT_STAGE domcontentloaded suite={suite} case={case.name} viewport={vp} status={rep['status']}",flush=True)
     if case.wait:page.wait_for_selector(case.wait,state="visible",timeout=15000)
     page.wait_for_timeout(250)
     if browser_name=="webkit":print(f"WEBKIT_STAGE before-content-sweep suite={suite} case={case.name} viewport={vp}",flush=True)
     height=page.evaluate("document.documentElement.scrollHeight")
     for y in range(0,int(height),700):page.evaluate("y=>window.scrollTo(0,y)",y);page.wait_for_timeout(25)
     page.evaluate("window.scrollTo(0,0)");page.wait_for_timeout(100)
     if browser_name=="webkit":print(f"WEBKIT_STAGE after-content-sweep suite={suite} case={case.name} viewport={vp} height={height}",flush=True)
     # Preserve production CSP: Playwright string-based wait_for_function uses
     # unsafe-eval in Chromium. Use CSP-compatible evaluate + explicit polling.
     images_ready=False
     for _ in range(20):
      images_ready=page.evaluate("""() => {
 const vis=e=>{const s=getComputedStyle(e),r=e.getBoundingClientRect();return s.display!=='none'&&s.visibility!=='hidden'&&+s.opacity!==0&&r.width>0&&r.height>0};
 return [...document.images].filter(vis).every(i=>i.complete&&i.naturalWidth>0);
}""")
      if images_ready:break
      page.wait_for_timeout(500)
     if browser_name=="webkit":print(f"WEBKIT_STAGE before-state-checks suite={suite} case={case.name} viewport={vp} images_ready={images_ready}",flush=True)
     checks=state_checks(page,case,w,browser_name)
     if browser_name=="webkit":print(f"WEBKIT_STAGE after-state-checks suite={suite} case={case.name} viewport={vp} failures={len(checks)}",flush=True)
     if not images_ready:checks.append("visible images did not finish decoding within 10 seconds")
     if browser_name=="webkit":print(f"WEBKIT_STAGE before-dom-menu suite={suite} case={case.name} viewport={vp}",flush=True)
     audit=dom(page)
     audit["buttonGeometry"]=page.evaluate((Path(__file__).with_name("button_geometry.js")).read_text(encoding="utf-8"))
     menu=mobile_menu(page,w,browser_name)
     if browser_name=="webkit":print(f"WEBKIT_STAGE after-dom-menu suite={suite} case={case.name} viewport={vp} menu={menu}",flush=True)
     rep.update(audit);rep.update({"pageErrors":errors,"consoleErrors":console,"requestFailures":reqfail,"assetFailures":assetfail,"stateFailures":checks,"mobileMenuOk":menu})
     rep["failed"]=any([rep["status"]>=400,errors,console,reqfail,assetfail,audit["overflow"],audit["dups"],audit["unlabeled"],audit["unnamed"],audit["broken"],audit["missingAlt"],not audit["title"],not audit["h1"],audit["text"]<20,checks,menu is False])
    except Exception as e:
     rep["exception"]=str(e);rep["failed"]=True
    if vp in SHOTS[browser_name] or rep["failed"]:
     # DOM assertions still scan the full page. Full-page regression images
     # are captured separately; cap WebKit browser evidence at viewport size.
     try:page.screenshot(path=str(root/(vp+"-"+case.name+".png")),full_page=(browser_name!="webkit"),animations="disabled",caret="hide",timeout=12000)
     except Exception as e:rep["screenshotError"]=str(e);rep["failed"]=True
    # Assert a real guest click transition in both browsers, at phone and desktop
    # widths, without changing the screenshot or other existing browser gates.
    if case.name=="home" and vp in ("phone","desktop") and not rep.get("failed"):
     try:
      access=page.locator('#aureva .v2-meta a[data-event-status]')
      if access.count()!=1 or access.get_attribute("href")!="/apply/aureva":
       raise AssertionError("AUREVA Request Access must be a unique link to /apply/aureva")
      with page.expect_navigation(wait_until="domcontentloaded",timeout=15000) as nav:
       access.click(timeout=12000)
      res=nav.value
      if not res or res.status>=400 or not page.url.split("?")[0].endswith("/apply/aureva"):
       raise AssertionError("AUREVA access click did not load the application route successfully")
      page.locator("#gateNotice").wait_for(state="visible",timeout=10000)
      rep["aurevaAccessNavigation"]={"url":page.url,"status":res.status}
     except Exception as e:
      rep["aurevaAccessNavigationError"]=str(e)
      rep["failed"]=True
    if crashes:rep["crashes"]=crashes;rep["failed"]=True
    if browser_name=="webkit" and rep.get("failed"):
     try:
      rep["scrollDiagnostics"]=page.evaluate("""() => ({scrollY:window.scrollY,scrollHeight:document.documentElement.scrollHeight,viewportHeight:innerHeight,compact:document.body.classList.contains('masthead-scrolled')})""")
     except Exception as e:rep["diagnosticError"]=str(e)
    results.append(rep)
    with progress.open("a",encoding="utf-8") as evidence:
     evidence.write(json.dumps({"suite":suite,"browser":browser_name,"shard":viewport_group,"viewport":vp,"case":case.name,"failed":rep.get("failed"),"exception":rep.get("exception")})+"\n")
    print(f'BROWSER_PROGRESS suite={suite} browser={browser_name} shard={viewport_group} viewport={vp} case={case.name} failed={rep.get("failed")}',flush=True)
    if browser_name=="webkit" and rep.get("failed"):
     (root/"report.json").write_text(json.dumps(results,indent=2),encoding="utf-8")
     print("WEBKIT_FAIL_FAST "+json.dumps(rep),flush=True)
     sys.stdout.flush();sys.stderr.flush()
     # The check must fail, never hang in page.close() and appear incomplete.
     os._exit(1)
    guarded_browser_cleanup(page.close,root,f"page:{vp}:{case.name}",browser_name)
   guarded_browser_cleanup(ctx.close,root,f"context:{vp}",browser_name)
  guarded_browser_cleanup(browser.close,root,"browser",browser_name)
 with sync_playwright() as p:
  b=launch_browser(getattr(p,browser_name));c=b.new_context(viewport={"width":390,"height":844},is_mobile=True,has_touch=True,reduced_motion="reduce");page=c.new_page();case=SUITES[suite][0];fixtures(page,case.state)
  motion={"suite":suite,"browser":browser_name,"case":case.name,"reducedMotion":True}
  try:
   r=page.goto(BASE+case.path,wait_until="domcontentloaded",timeout=45000)
   if case.wait:page.wait_for_selector(case.wait,state="visible",timeout=15000)
   page.wait_for_timeout(300);motion_state=page.evaluate("""() => {
 const candidates=[...document.querySelectorAll('.orbit,.reveal,.wo-stars i')];
 const badElements=candidates.filter(e=>{const s=getComputedStyle(e);return s.animationName&&s.animationName!=='none'&&s.animationPlayState!=='paused'}).length;
 const pseudoHosts=[...document.querySelectorAll('.hero-logo-wrap,.realm-logo-frame')];
 const badPseudo=pseudoHosts.filter(e=>{const s=getComputedStyle(e,'::after');return s.animationName&&s.animationName!=='none'&&s.animationPlayState!=='paused'}).length;
 return {candidateCount:candidates.length+pseudoHosts.length,activeAnimatedCandidates:badElements+badPseudo,media:matchMedia('(prefers-reduced-motion: reduce)').matches};
}""");motion.update(status=r.status if r else 0,**motion_state,failed=(not motion_state["media"] or motion_state["activeAnimatedCandidates"]>0))
  except Exception as e:motion.update(exception=str(e),failed=True)
  results.append(motion)
  if browser_name=="webkit" and motion.get("failed"):
   (root/"report.json").write_text(json.dumps(results,indent=2),encoding="utf-8")
   print("WEBKIT_MOTION_FAILURE "+json.dumps(motion),flush=True)
   os._exit(1)
  guarded_browser_cleanup(page.close,root,"motion_page",browser_name)
  guarded_browser_cleanup(c.close,root,"motion_context",browser_name)
  guarded_browser_cleanup(b.close,root,"motion_browser",browser_name)
 (root/"report.json").write_text(json.dumps(results,indent=2),encoding="utf-8")
 expected=len(groups)*len(cases)+1
 if len(results)!=expected: raise RuntimeError(f"Missing browser cases: expected {expected}, got {len(results)}")
 button_findings=[f for r in results for f in r.get("buttonGeometry",{}).get("findings",[])]
 button_counts={severity:sum(f["severity"]==severity for f in button_findings) for severity in ("high","review")}
 if button_counts["high"]:print(f'::warning::Live button geometry scan reported {button_counts["high"]} high-priority findings; inspect report.json.')
 failures=[r for r in results if r.get("failed")];print(json.dumps({"checks":len(results),"failures":len(failures),"tinyWarnings":sum(len(r.get("tiny",[])) for r in results),"buttonGeometryFindings":button_counts},indent=2))
 if failures:print(json.dumps(failures[:12],indent=2))
 return 1 if failures else 0

class Audit(HTMLParser):
 def __init__(self):super().__init__();self.ids=[];self.refs=[];self.viewport=False;self.title=False
 def handle_starttag(self,tag,attrs):
  d=dict(attrs)
  if d.get("id"):self.ids.append(d["id"])
  if tag=="meta" and d.get("name","").lower()=="viewport":self.viewport=True
  if tag=="title":self.title=True
  for k in ("src","href"):
   v=d.get(k)
   if v and v.startswith("/") and not v.startswith("//"):self.refs.append(v)

def source_mode():
 OUT.mkdir(parents=True,exist_ok=True);fail=[];warn=[]
 html=sorted(SITE.rglob("*.html"))
 for p in html:
  a=Audit();a.feed(p.read_text(encoding="utf-8"))
  if not a.viewport:fail.append(str(p)+": missing viewport")
  if not a.title:fail.append(str(p)+": missing title")
  dup=sorted({x for x in a.ids if a.ids.count(x)>1})
  if dup:fail.append(str(p)+": duplicate ids "+str(dup))
  for ref in a.refs:
   ref=ref.split("?",1)[0].split("#",1)[0]
   if ref.startswith("/assets/") or ref=="/favicon.svg":
    if not (SITE/ref.lstrip("/")).exists():fail.append(str(p)+": missing "+ref)
 for p in sorted((SITE/"assets/css").glob("*.css")):
  for raw in re.findall(r"url\(([^)]+)\)",p.read_text(encoding="utf-8")):
   raw=raw.strip().strip("'\"")
   if raw.startswith("/") and not (SITE/raw.lstrip("/")).exists():fail.append(str(p)+": missing css asset "+raw)
 required={"/","/events/aureva","/events/halora","/events/sunveil","/events/nocturne","/apply/aureva","/apply/halora","/apply/sunveil","/apply/nocturne","/passport","/invite","/ticket-access","/public-tickets/sunveil","/ticket/addons","/admin","/admin/overview","/admin/packages","/admin/operations","/admin/event-day","/admin/live","/admin/launch","/admin/rehearsal","/check-in","/bar"}
 matrix={c.path.split("?",1)[0] for cases in SUITES.values() for c in cases}
 if required-matrix:fail.append("browser matrix missing "+str(sorted(required-matrix)))
 passport=(SITE/"assets/js/passport.js").read_text(encoding="utf-8");ph=(SITE/"passport.html").read_text(encoding="utf-8");css=(SITE/"assets/css/transactional-hero.css").read_text(encoding="utf-8");premium=(SITE/"assets/css/transactional-premium.css").read_text(encoding="utf-8");tv=Path("netlify/functions/ticket-view.mjs").read_text(encoding="utf-8")
 for s in ("MASTER CYCLE","passport-master-card"):
  if s not in passport:fail.append("passport regression guard missing "+s)
 masthead=(SITE/"assets/css/masthead-lockup.css").read_text(encoding="utf-8") if (SITE/"assets/css/masthead-lockup.css").exists() else ""
 branding=(SITE/"assets/js/branding.js").read_text(encoding="utf-8")
 emblem_svg=(SITE/"assets/images/realms/enter-wild-ones-emblem.svg").read_text(encoding="utf-8")
 for s in ('viewBox="60 0 1080 826.875"','width="960"','height="735"'):
  if s not in emblem_svg:fail.append("canonical masthead SVG dimension contract missing "+s)
 for s in (".wo-guest-masthead",".brand-icon",".brand-label","masthead-scrolled","--wo-masthead-icon-w","aspect-ratio:960 / 735","object-fit:contain","align-self:center"):
  if s not in masthead:fail.append("shared masthead regression guard missing "+s)
 for s in ("wo-guest-masthead","ENTER WILD ONES","THE FOUR REALMS","mastheadScrollState","/assets/images/realms/enter-wild-ones-emblem.svg"):
  if s not in branding:fail.append("branding masthead contract missing "+s)
 visual_regression=Path("scripts/visual_regression.py").read_text(encoding="utf-8")
 for s in ('("430",430,932,3)','("1366",1366,768,1)','("1920",1920,1080,1)','("realm-aureva","/events/aureva","plain")','("realm-halora","/events/halora","plain")','("realm-sunveil","/events/sunveil","plain")','("realm-nocturne","/events/nocturne","plain")',"master-cycle-card-320","master-cycle-card-390","master-cycle-card-430","master-cycle-card-pro-max","master-cycle-card-desktop","master-cycle-ceremony-320","master-cycle-ceremony-390","master-cycle-ceremony-430","master-cycle-ceremony-pro-max","master-cycle-ceremony-desktop","passport-complete","aspect ratio distorted","vertically misaligned","dimensions differ across routes"):
  if s not in visual_regression:fail.append("permanent masthead visual regression contract missing "+s)
 if "realm-gradient-title tx-display-title" not in ph:fail.append("premium Passport title markup missing")
 for s in (".tx-display-title",".tx-page-title",".tx-section-title",".tx-card-title",".tx-subheadline",".tx-body",".tx-label",".tx-meta-label"):
  if s not in css:fail.append("shared typography missing "+s)
 for s in ("TRANSACTIONAL_TYPOGRAPHY","typography_contract_checks","shared transactional typography hierarchy is out of order","Passport subheadline must not use a competing text gradient"):
  if s not in Path("scripts/production_visual_qa.py").read_text(encoding="utf-8"):fail.append("permanent transactional typography visual contract missing "+s)
 markup_contracts={
  "passport.html":((SITE/"passport.html").read_text(encoding="utf-8"),("tx-display-title","tx-section-title","tx-subheadline","tx-body","tx-label","tx-meta-label")),
  "invite.html":((SITE/"invite.html").read_text(encoding="utf-8"),("tx-display-title","tx-card-title","tx-subheadline","tx-label","tx-meta-label")),
  "ticket-access.html":((SITE/"ticket-access.html").read_text(encoding="utf-8"),("tx-page-title","tx-body","tx-label")),
  "public-tickets.html":((SITE/"public-tickets.html").read_text(encoding="utf-8"),("tx-page-title","tx-subheadline","tx-body","tx-label","tx-meta-label")),
  "ticket-addons.js":((SITE/"assets/js/ticket-addons.js").read_text(encoding="utf-8"),("tx-card-title","tx-body","tx-meta-label")),
  "passport.js":(passport,("tx-card-title","tx-body","tx-meta-label")),
  "ticket-view.mjs":(tv,("tx-page-title","tx-card-title","tx-subheadline","tx-body","tx-label","tx-meta-label")),
  "ticket-waiver.mjs":(Path("netlify/functions/ticket-waiver.mjs").read_text(encoding="utf-8"),("tx-page-title","tx-body","tx-label","tx-meta-label")),
 }
 for name,(source,roles) in markup_contracts.items():
  for role in roles:
   if role not in source:fail.append(name+" missing shared typography role "+role)
 # The shared semantic type scale is authoritative. Legacy component-level font metrics
 # must not shadow these roles, even when !important currently masks them at runtime.
 legacy_type_rules={
  "transactional-hero.css":[
   r"\.tx-hero-card h1,\s*\.tx-hero-card \.tx-title\s*\{[^}]*\bfont\s*:",
   r"\.passport-page \.passport-header h1\s*\{[^}]*(?:font-family|font-size|font-weight|line-height|letter-spacing)\s*:",
   r"\.passport-page \.passport-header \.lede\s*\{[^}]*(?:font-size|font-weight|line-height|letter-spacing)\s*:",
   r"\.passport-page #login\.panel h2\s*\{[^}]*font-size\s*:",
   r"\.passport-page \.passport-header>\.eyebrow\s*\{[^}]*letter-spacing\s*:",
   r"#releaseCountdown\s*\{[^}]*letter-spacing\s*:",
  ],
  "workflow-pages.css":[
   r"\.workflow-title\s*\{[^}]*\bfont\s*:",
   r"@media\(max-width:700px\)\{[^}]*\.workflow-title\s*\{[^}]*font-size\s*:",
  ],
  "ticket-addons.css":[
   r"\.addon-status-badge\s*\{[^}]*(?:font-size|font-weight|line-height|letter-spacing)\s*:",
   r"\.addon-status-badge--active\s*\{[^}]*font-size\s*:",
  ],
  "guest-transaction-detail.css":[
   r"\.ticket-page\.tx-page section h2\s*\{[^}]*\bfont\s*:",
   r"\.ticket-page\.tx-page section label\s*\{[^}]*(?:font-size|line-height)\s*:",
  ],
  "passport-card-polish.css":[
   r"body #realms\.passport-grid > article\.passport-card > h2\.realm-key\s*\{[^}]*(?:font-size|line-height|letter-spacing)\s*:",
   r"body #realms\.passport-grid > article\.passport-card > \.passport-state\s*\{[^}]*(?:font-size|font-weight|line-height|letter-spacing)\s*:",
   r"body #realms\.passport-grid > article\.passport-card > \.passport-card-tagline\s*\{[^}]*(?:font-size|line-height)\s*:",
   r"\.passport-page \.passport-cycle-meter-head span\s*\{[^}]*(?:font-size|font-weight|letter-spacing)\s*:",
   r"\.passport-page \.passport-cycle-node span\s*\{[^}]*(?:font-size|font-weight|letter-spacing)\s*:",
   r"\.passport-page \.passport-filter button\s*\{[^}]*(?:font-size|font-weight|line-height|letter-spacing)\s*:",
   r"\.passport-page \.passport-section-head p\s*\{[^}]*(?:font-size|line-height)\s*:",
  ],
  "transactional-premium.css":[
   r"\.passport-page \.passport-filter button\s*\{[^}]*(?:font-size|font-weight|letter-spacing)\s*:",
   r"\.passport-page \.passport-master-realms>span\s*\{[^}]*(?:font-size|font-weight|letter-spacing)\s*:",
   r"\.passport-page \.realm-complete-overlay strong\s*\{[^}]*\bfont\s*:",
   r"\.passport-page \.realm-complete-overlay span\s*\{[^}]*(?:font-size|font-weight|letter-spacing)\s*:",
   r"\.ticket-page\.tx-page \.ticket-qr-title\s*\{[^}]*(?:font-size|font-weight|letter-spacing)\s*:",
   r"\.ticket-page\.tx-page \.ticket-qr-panel \.muted\s*\{[^}]*(?:font-size|line-height)\s*:",
   r"\.master-cycle-kicker\s*\{[^}]*(?:font-size|font-weight|letter-spacing)\s*:",
   r"\.master-cycle-copy h2\s*\{[^}]*(?:font-family|font-size|font-weight|line-height|letter-spacing)\s*:",
   r"\.master-cycle-copy p\s*\{[^}]*(?:font-size|line-height)\s*:",
   r"\.master-cycle-motto\s*\{[^}]*(?:font-size|font-weight|letter-spacing)\s*:",
  ],
 }
 css_sources={name:(SITE/"assets/css"/name).read_text(encoding="utf-8") for name in legacy_type_rules}
 for name,patterns in legacy_type_rules.items():
  for pattern in patterns:
   if re.search(pattern,css_sources[name],re.S):fail.append(name+" contains legacy component typography override: "+pattern)
 if "ticket-entitlement-badge" not in tv:fail.append("ticket entitlement badge hook missing")
 if not re.search(r"\.ticket-page\.tx-page \.ticket-support-card>\.button\{[^}]*display:inline-flex;[^}]*align-items:center;[^}]*justify-content:center;[^}]*text-decoration:none",premium,re.S):fail.append("ticket support CTA centering regression guard missing")
 if not re.search(r"@media\(max-width:760px\)\{.*?\.ticket-page\.tx-page \.ticket-support-card\{min-height:0;",premium,re.S):fail.append("mobile ticket support cards must collapse fixed min-height")
 if "calc(72px + env(safe-area-inset-bottom))" not in premium:fail.append("mobile ticket footer safe-area spacing regression guard missing")
 report={"htmlFiles":len(html),"failures":fail,"warnings":warn};(OUT/"source-audit.json").write_text(json.dumps(report,indent=2),encoding="utf-8");print(json.dumps(report,indent=2));return 1 if fail else 0

def get(path,timeout=25):
 try:
  with urlopen(Request(BASE+path,headers={"User-Agent":"EnterWildOnes-Production-QA/2.0","Cache-Control":"no-cache"}),timeout=timeout) as r:return r.status,{k.lower():v for k,v in r.headers.items()},r.read()
 except HTTPError as e:return e.code,{k.lower():v for k,v in e.headers.items()},e.read()

def smoke_mode():
 OUT.mkdir(parents=True,exist_ok=True);checks=[];fail=[]
 routes=["/","/find-your-realm"]+[f"/events/{r['slug']}" for r in REALMS]+[f"/apply/{r['slug']}" for r in REALMS]+["/passport","/invite","/ticket-access","/public-tickets/sunveil","/ticket/addons","/admin","/admin/overview","/admin/packages","/admin/operations","/admin/event-day","/admin/live","/admin/launch","/admin/rehearsal","/check-in","/bar"]
 for path in routes:
  s,h,b=get(path);ok=s<400 and len(b)>100;checks.append({"path":path,"status":s,"bytes":len(b),"ok":ok})
  if not ok:fail.append(path+" unhealthy")
 for r in REALMS:
  path="/api/app-config?event="+r["slug"];s,h,b=get(path)
  try:ok=s==200 and json.loads(b.decode()).get("event",{}).get("name")==r["name"]
  except Exception:ok=False
  checks.append({"path":path,"status":s,"ok":ok})
  if not ok:fail.append(path+" event config failed")
 for path,expected in [("/api/admin/overview",{401,403}),("/api/admin/operations",{401,403}),("/admin/passport-identity",{401,403}),("/api/ticket/addons?token=invalid",{400,401,403}),("/ticket?token=invalid",{400,401,403}),("/api/check-in",{401,403}),("/api/bar",{401,403})]:
  s,h,b=get(path);ok=s in expected;checks.append({"path":path,"status":s,"expected":sorted(expected),"ok":ok})
  if not ok:fail.append(path+" did not fail closed")
 for path,private in [("/",False),("/passport",True),("/admin",True),("/ticket-access",True),("/check-in",True)]:
  s,h,b=get(path);missing=[x for x in ("strict-transport-security","content-security-policy","x-content-type-options","x-frame-options","referrer-policy") if not h.get(x)]
  if private and "no-store" not in h.get("cache-control","").lower():missing.append("cache-control:no-store")
  if private and "noindex" not in h.get("x-robots-tag","").lower():missing.append("x-robots-tag:noindex")
  ok=s<400 and not missing;checks.append({"path":path,"status":s,"missingHeaders":missing,"ok":ok})
  if not ok:fail.append(path+" header audit failed "+str(missing))
 report={"base":BASE,"checks":checks,"failures":fail};(OUT/"production-smoke.json").write_text(json.dumps(report,indent=2),encoding="utf-8");print(json.dumps({"checks":len(checks),"failures":fail},indent=2));return 1 if fail else 0

def wait_mode(before):
 before=(before or "").strip();candidates=[]
 if re.fullmatch(r"[0-9a-fA-F]{40}",before) and before!="0"*40:
  try:
   for name in subprocess.check_output(["git","diff","--name-only",before,"--","site"],text=True).splitlines():
    p=Path(name)
    if p.is_file() and p.stat().st_size<=5000000:candidates.append(p)
  except Exception:pass
 if candidates:
  p=candidates[0];remote="/"+str(p.relative_to(SITE)).replace(os.sep,"/");local=hashlib.sha256(p.read_bytes()).hexdigest();deadline=time.time()+600
  while time.time()<deadline:
   s,h,b=get(remote,20)
   if s==200 and hashlib.sha256(b).hexdigest()==local:print(json.dumps({"productionSynced":True,"path":remote},indent=2));return 0
   time.sleep(10)
  print(json.dumps({"productionSynced":False,"path":remote},indent=2));return 1
 if re.fullmatch(r"[0-9a-fA-F]{40}",before) and before!="0"*40:
  try:
   changed=subprocess.check_output(["git","diff","--name-only",before,"HEAD"],text=True).splitlines()
   if any(x.startswith("netlify/functions/") or x=="netlify.toml" for x in changed):time.sleep(45)
  except Exception:pass
 s,h,b=get("/");ok=s==200 and len(b)>100;print(json.dumps({"productionReachable":ok,"status":s},indent=2));return 0 if ok else 1

def main():
 p=argparse.ArgumentParser();p.add_argument("--mode",choices=("source","wait","smoke","browser"),required=True);p.add_argument("--suite",choices=tuple(SUITES),default="public");p.add_argument("--browser",choices=tuple(VIEWPORTS),default="chromium");p.add_argument("--viewport-group",choices=("all","0","1","2","3"),default="all");p.add_argument("--viewport-name",default=None);p.add_argument("--case-name",default=None);p.add_argument("--before",default=os.environ.get("BEFORE_SHA",""));a=p.parse_args()
 if a.mode=="source":return source_mode()
 if a.mode=="wait":return wait_mode(a.before)
 if a.mode=="smoke":return smoke_mode()
 return browser_mode(a.suite,a.browser,a.viewport_group,a.case_name,a.viewport_name)

if __name__=="__main__":sys.exit(main())
