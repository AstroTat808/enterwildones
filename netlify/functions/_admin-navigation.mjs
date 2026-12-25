// Only navigable GET pages belong here. Record-specific actions stay on their owning page.
export const ADMIN_GROUPS = [
  ['Command center', [
    ['/admin/overview', 'Master Dashboard'],
    ['/admin/interface-health', 'Admin Interface Health'],
    ['/admin/deployments', 'Deployment Center'],
    ['/admin/release-handoff', 'Release Handoff'],
    ['/admin/financials', 'Four Realms Financials'],
    ['/admin/accounting', 'Bills &amp; Payments'],
    ['/admin/aureva-insights', 'AUREVA Sales &amp; VIP Roster'],
    ['/admin/settings', 'Environment &amp; Settings'],
    ['/admin/launch', 'Launch Control'],
    ['/admin/commissioning', 'Commissioning Wizard'],
    ['/admin/launch-history', 'Launch History'],
  ]],
  ['Guest management', [
    ['/admin', 'Applications &amp; Invites'],
    ['/admin/people', 'People'],
    ['/admin/users', 'User Management'],
    ['/admin/operations', 'Guest Operations'],
    ['/admin/passport-identity', 'Passport Identity Repair'],
    ['/admin/community', 'Community Management'],
    ['/admin/passport-health', 'Passport Health &amp; Activation'],
    ['/admin/community-history', 'Community Launch History'],
    ['/admin/account-security', 'Account Security'],
    ['/admin/email', 'Email Health'],
    ['/admin/packages', 'Package Reporting'],
    ['/admin/wallet', 'Wallet Activity'],
  ]],
  ['Event operations', [
    ['/admin/rehearsal', 'Rehearsal Checklist'],
    ['/admin/rehearsal-lab', 'No-Charge Rehearsal Lab'],
    ['/admin/event-day', 'Event Day Readiness'],
    ['/admin/live', 'Live Festival Dashboard'],
  ]],
  ['Waivers &amp; incidents', [
    ['/admin/waivers', 'Waiver Center'],
    ['/admin/waiver-archive', 'Waiver Archive'],
    ['/admin/waiver-resign', 'Waiver Re-sign Campaign'],
    ['/admin/incidents', 'Incident Register'],
  ]],
  ['Staff &amp; site', [
    ['/check-in', 'Gate Check-In'],
    ['/bar', 'Bartender Console'],
    ['/', 'Public Site'],
  ]],
];

function link([href, label], current) {
  const active = href === current ? ' aria-current="page"' : '';
  return `<a href="${href}"${active}>${label}</a>`;
}

export function adminDirectory(current, topbar = false) {
  const sections = ADMIN_GROUPS.map(([heading, entries]) => {
    const links = entries.map(entry => link(entry, current));
    if (topbar && heading === 'Staff &amp; site' && ['/admin', '/admin/operations'].includes(current)) {
      links.push('<a href="#" id="logoutLink">Sign Out</a>');
    }
    const expanded = entries.some(([href]) => href === current) || heading === 'Command center';
    return `<details class="admin-nav-group" data-admin-nav-group${expanded?' open':''}><summary>${heading}</summary>
${links.join('\n')}
</details>`;
  });
  const classes = topbar ? 'admin-directory mobile-menu' : 'admin-directory no-print';
  return `<details class="${classes}" data-admin-directory><summary>Admin menu</summary>
<div class="admin-sidebar-panel">
  <div class="admin-sidebar-heading"><div><span>ENTER WILD ONES</span><strong>Master Admin</strong></div><button type="button" class="admin-sidebar-close" data-admin-nav-close hidden aria-label="Close Admin menu">Close</button></div>
  <div class="admin-sidebar-search" data-admin-nav-enhancement hidden><label for="admin-nav-search">Find a page</label><input id="admin-nav-search" data-admin-nav-search type="search" autocomplete="off" placeholder="Search by page or category"><p data-admin-nav-count aria-live="polite"></p></div>
  <div class="admin-sidebar-quick"><strong>Quick actions</strong><a href="/admin/operations">Guest operations</a><a href="/admin/launch">Launch control</a><a href="/admin/interface-health">Interface health</a></div>
  <nav aria-label="Master admin pages">
${sections.join('\n')}
  </nav>
</div></details><script defer src="/assets/js/admin-sidebar.js"></script>`;
}

// Shared drawer intentionally remains a native disclosure when JavaScript is unavailable.
export const adminSidebarStyles = `
.admin-directory { margin:0 0 1.5rem; border:1px solid #4e4230; border-radius:14px; background:#141210; padding:0 1rem }
.admin-directory>summary { cursor:pointer; min-height:44px; display:flex; align-items:center; padding:.65rem 0; font-weight:650; color:#f2d49c; white-space:nowrap }
.admin-directory>summary::before { content:"☰"; margin-right:.6rem; font-size:1.05rem }
.admin-directory[open]>summary::before { content:"×" }
.admin-directory .admin-sidebar-panel { box-sizing:border-box; position:fixed; inset:0 auto 0 0; z-index:1100; width:min(390px,100vw); max-width:100%; overflow:auto; overscroll-behavior:contain; background:#11100f; border-right:1px solid #524734; box-shadow:12px 0 48px #0009; padding:20px clamp(14px,4vw,25px) 30px; color:#f8f0e3; text-align:left; letter-spacing:normal; text-transform:none; font:15px/1.45 system-ui,sans-serif }
.admin-directory:not(.sidebar-enhanced) .admin-sidebar-panel { position:static; max-height:70vh; width:100%; box-shadow:none; border:0 }
/* The enhanced drawer lives in a native modal top layer, outside filtered,
   transformed, or clipped mastheads. Never position the trigger over it. */
dialog.admin-sidebar-dialog { position:fixed; inset:0 auto 0 0; margin:0; padding:0; border:0; border-radius:0; width:min(390px,100%); max-width:100%; height:100vh; height:100dvh; max-height:none; overflow:hidden; background:#11100f; color:#f8f0e3; box-shadow:12px 0 48px #0009 }
dialog.admin-sidebar-dialog:not([open]) { display:none }
dialog.admin-sidebar-dialog::backdrop { background:rgba(0,0,0,.72) }
dialog.admin-sidebar-dialog .admin-sidebar-panel { position:static; inset:auto; width:100%; max-width:100%; height:100%; max-height:none; overflow-y:auto; overflow-x:hidden; overscroll-behavior:contain; -webkit-overflow-scrolling:touch; box-shadow:none; padding:max(20px,env(safe-area-inset-top)) max(clamp(14px,4vw,25px),env(safe-area-inset-right)) max(30px,env(safe-area-inset-bottom)) max(clamp(14px,4vw,25px),env(safe-area-inset-left)) }
html.admin-drawer-open,html.admin-drawer-open body { overflow:hidden; overscroll-behavior:none }
@media(max-width:600px){ dialog.admin-sidebar-dialog { width:100% } dialog.admin-sidebar-dialog .admin-sidebar-panel { border-right:0 } }
.admin-directory .admin-sidebar-panel[hidden],.admin-directory [hidden] { display:none!important }
.admin-directory:not([open]) .admin-sidebar-panel { display:none }
.admin-directory .admin-sidebar-heading { display:flex; align-items:center; justify-content:space-between; gap:12px; padding-bottom:16px; border-bottom:1px solid #42392c }
.admin-directory .admin-sidebar-heading span { display:block; color:#e1c18d; font-size:10px; letter-spacing:.16em; font-weight:700 }
.admin-directory .admin-sidebar-heading strong { display:block; color:#fff1d9; font:26px/1.3 Georgia,serif }
.admin-directory .admin-sidebar-close { flex:0 0 auto; min-width:44px; min-height:44px; border:1px solid #68583e; color:#e9ca91; background:#211b15; border-radius:8px; padding:8px 12px; font:600 13px/1.4 system-ui,sans-serif; cursor:pointer }
.admin-directory .admin-sidebar-search { padding:16px 0 4px }
.admin-directory .admin-sidebar-search label { display:block; font-size:13px; color:#e9ca91; margin-bottom:7px }
.admin-directory .admin-sidebar-search input { width:100%; min-width:0; min-height:44px; padding:10px 12px; background:#090908; color:#f8f0e3; border:1px solid #695b47; border-radius:8px; font:16px/1.4 system-ui,sans-serif }
.admin-directory .admin-sidebar-search p { font-size:12px; color:#c5b69f; min-height:18px; margin:8px 0 }
.admin-directory .admin-sidebar-quick { display:grid; grid-template-columns:1fr 1fr; gap:8px; margin:14px 0 20px }
.admin-directory .admin-sidebar-quick strong { grid-column:1/-1; font-size:11px; font-weight:650; letter-spacing:.09em; color:#e9c98e; text-transform:uppercase }
.admin-directory .admin-sidebar-quick a { display:flex; align-items:center; min-height:44px; padding:8px 10px; background:#221c14; border:1px solid #524734; border-radius:7px; color:#f2d49c; text-decoration:none; font:600 13px/1.35 system-ui,sans-serif }
.admin-directory .admin-sidebar-panel nav[aria-label="Master admin pages"] { display:block; position:static; inset:auto; width:100%; max-height:none; overflow:visible; padding:0; margin:0; background:none; border:0; box-shadow:none; text-align:left; text-transform:none; letter-spacing:normal }
.admin-directory .admin-sidebar-panel .admin-nav-group { border:0; border-bottom:1px solid #38332b; margin:0; padding:5px 0; min-width:0 }
.admin-directory .admin-sidebar-panel .admin-nav-group>summary { display:flex; align-items:center; gap:8px; min-height:44px; padding:8px 5px; color:#e6c58f; font:600 13px/1.45 system-ui,sans-serif; cursor:pointer; white-space:normal }
.admin-directory .admin-sidebar-panel .admin-nav-group>summary::before { content:"▸"; font-size:14px;color:#b9a68b }
.admin-directory .admin-sidebar-panel .admin-nav-group[open]>summary::before { content:"▾" }
.admin-directory .admin-sidebar-panel nav a { display:flex; align-items:center; min-height:44px; margin:3px 0; padding:10px 12px; border-radius:7px; color:#eee5d8; text-decoration:none; white-space:normal; overflow-wrap:anywhere; text-transform:none; letter-spacing:normal; font:500 14px/1.4 system-ui,sans-serif }
.admin-directory .admin-sidebar-panel nav .admin-nav-group:not([open]) a { display:none }
.admin-directory .admin-sidebar-panel a:hover,.admin-directory .admin-sidebar-panel [aria-current="page"] { background:#302719; color:#fff2d6 }
.admin-directory .admin-sidebar-panel [aria-current="page"] { border-left:3px solid #e8c78b; font-weight:bold; text-decoration:underline; text-underline-offset:3px }
.admin-directory :is(a,button,input,summary):focus-visible { outline:2px solid #ffe8b6; outline-offset:2px }
@media print { .admin-directory { display:none!important } }
`;

export const adminDirectoryStyles = `
${adminSidebarStyles}
@media screen {
  :root { color-scheme:dark }
  *,*::before,*::after { box-sizing:border-box }
  body { margin:0; min-height:100vh; background:radial-gradient(ellipse at 12% 0%,#241c12 0%,transparent 34rem),#090908; color:#fff8eb; font:16px/1.55 system-ui,sans-serif }
  main { width:100%; max-width:1200px; padding:clamp(18px,3vw,40px); margin:0 auto; min-width:0; overflow-wrap:anywhere }
  main h1 { font:clamp(34px,5vw,56px)/1.12 Georgia,serif; color:#fff1d9; margin:0 0 1rem; letter-spacing:-.025em }
  main h2 { font:clamp(23px,3vw,32px)/1.2 Georgia,serif; color:#fff1d9; margin:0 0 .85rem }
  main h3 { font-size:1.1rem; margin:1.5rem 0 .65rem; color:#e9c98e }
  main p { line-height:1.6 }
  main section,main article.card,main>article { min-width:0; background:linear-gradient(145deg,#181510,#100f0c); border:1px solid #514533; border-radius:16px; padding:clamp(16px,3vw,26px); margin:1.25rem 0 }
  main section>section,main section>article { min-width:0 }
  main label { color:#e0d2be; min-width:0; line-height:1.5 }
  main fieldset { min-width:0; padding:1rem; border:1px solid #514533; border-radius:12px; margin:1rem 0 }
  main form { min-width:0; gap:12px; margin:1rem 0 }
  main input:not([type=hidden]):not([type=checkbox]):not([type=radio]),main select,main textarea { font:inherit; color:#fff8eb; background:#0c0b0a; border:1px solid #695b47; border-radius:9px; padding:10px 12px; min-height:46px; max-width:100%; min-width:0 }
  main input[type=checkbox],main input[type=radio] { accent-color:#e8c78b; width:20px; height:20px; vertical-align:middle; margin:0 .35rem 0 0 }
  main button,main .actions>a { min-height:44px; min-width:0; max-width:100%; display:inline-flex; align-items:center; justify-content:center; padding:10px 16px; border:1px solid #bfa16c; border-radius:9px; background:#e8c78b; color:#17110b; font:650 .875rem/1.4 system-ui,sans-serif; white-space:normal; text-align:center; text-decoration:none; cursor:pointer; overflow-wrap:anywhere }
  main .actions>a { background:#222019; color:#f2d49c }
  main button:hover:not(:disabled),main .actions>a:hover { border-color:#ffe4b3; filter:brightness(1.12) }
  main button:disabled { opacity:.55; cursor:not-allowed }
  main button[aria-current=step] { background:#382d1c; color:#fff2d6; border:2px solid #e8c78b }
  main .actions { display:flex; align-items:center; flex-wrap:wrap; gap:12px; margin:1rem 0 }
  main a { color:#e9ca91; text-underline-offset:3px; overflow-wrap:anywhere }
  main :is(a,button,input,select,textarea,summary):focus-visible { outline:2px solid #ffe8b6; outline-offset:3px }
  main :is(code,pre,td,th,dd) { overflow-wrap:anywhere }
  main pre { min-width:0; max-width:100%; white-space:pre-wrap; overflow:auto }
  main .table { min-width:0; max-width:100%; overflow:auto; border:1px solid #514533; border-radius:12px; overscroll-behavior-inline:contain }
  main table { font-size:.9rem; border-collapse:collapse }
  main th { background:#211c14; color:#e9c98e; text-align:left }
  main td,main th { padding:12px; vertical-align:top }
  main details:not(.admin-directory) { min-width:0 }
  main details:not(.admin-directory):not([open])>:not(summary) { display:none!important }
  main details:not(.admin-directory)>summary { min-height:44px; padding:.5rem 0; cursor:pointer; overflow-wrap:anywhere }
  main .grid,main .metric { min-width:0 }
  [hidden] { display:none!important }
  @media(max-width:560px) {
    main { padding:16px }
    main form { align-items:stretch }
    main form>label,main form>button,main .actions>button,main .actions>a { flex:1 1 100%; min-width:0 }
    main form input:not([type=hidden]):not([type=checkbox]):not([type=radio]),main form textarea,main form select { width:100% }
    main .table { max-width:100% }
    main h1 { overflow-wrap:normal }
  }
}
@media print { .admin-directory { display:none!important } }`;

export function adminTopbar(current) {
  return `<nav class="desktop-nav" aria-label="Admin shortcuts">
${link(['/admin/overview', 'Dashboard'], current)}
${link(['/admin/operations', 'Operations'], current)}
${link(['/admin/passport-identity', 'Identity Repair'], current)}
</nav>
${adminDirectory(current, true)}`;
}
