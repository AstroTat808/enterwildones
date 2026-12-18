// Only navigable GET pages belong here. Record-specific actions stay on their owning page.
const groups = [
  ['Guest management', [
    ['/admin/overview', 'Master Dashboard'],
    ['/admin', 'Applications &amp; Invites'],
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
    ['/admin/launch', 'Launch Control'],
    ['/admin/commissioning', 'Commissioning Wizard'],
    ['/admin/launch-history', 'Launch History'],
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
  const sections = groups.map(([heading, entries]) => {
    const links = entries.map(entry => link(entry, current));
    if (topbar && heading === 'Staff &amp; site' && ['/admin', '/admin/operations'].includes(current)) {
      links.push('<a href="#" id="logoutLink">Sign Out</a>');
    }
    return `<div><strong>${heading}</strong>\n${links.join('\n')}\n</div>`;
  });
  const classes = topbar ? 'admin-directory mobile-menu' : 'admin-directory no-print';
  return `<details class="${classes}"><summary>Admin menu</summary>
<nav aria-label="Master admin pages">
${sections.join('\n')}
</nav></details>`;
}

// The function-rendered pages use inline styles to support their script-free CSP.
export const adminDirectoryStyles = `
.admin-directory summary { cursor:pointer; padding:.6rem 0; font-weight:600 }
.admin-directory nav { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(100%,12rem),1fr)); gap:1rem; padding:.75rem 0; align-items:start }
.admin-directory nav strong,.admin-directory nav a { display:block }
.admin-directory nav a { padding:.35rem 0 }
.admin-directory [aria-current="page"] { font-weight:bold; text-decoration:underline }
@media print { .admin-directory { display:none } }`;

export function adminTopbar(current) {
  return `<nav class="desktop-nav" aria-label="Admin shortcuts">
${link(['/admin/overview', 'Dashboard'], current)}
${link(['/admin/operations', 'Operations'], current)}
${link(['/admin/passport-identity', 'Identity Repair'], current)}
</nav>
${adminDirectory(current, true)}`;
}
