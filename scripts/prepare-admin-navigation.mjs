// Keep plain HTML navigable when served directly by the PR browser tests.
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { adminTopbar, adminDirectoryStyles, adminSidebarStyles } from '../netlify/functions/_admin-navigation.mjs';

const site = new URL('../site/', import.meta.url);
const pages = (await readdir(site)).filter(name => /^admin(?:-[\w-]+)?\.html$/.test(name));
const region = /<!-- admin-navigation -->[\s\S]*?<!-- \/admin-navigation -->/;
for (const name of pages) {
  const path = new URL(name, site);
  const html = await readFile(path, 'utf8');
  if (!region.test(html)) throw new Error('Missing admin navigation region in ' + name);
  const route = '/' + name.slice(0, -5).replace(/^admin-/, 'admin/');
  const markup = '<!-- admin-navigation -->\n' + adminTopbar(route) + '\n<!-- /admin-navigation -->';
  const result = html.replace(region, () => markup);
  if (result !== html) await writeFile(path, result);
}

// Community Management uses a stricter style-src 'self' CSP; serve the same design as a local asset.
await writeFile(new URL('assets/css/admin-surface.css', site), '/* Generated from _admin-navigation.mjs; do not hand edit. */\n' + adminDirectoryStyles + '\n');

await writeFile(new URL('assets/css/admin-navigation.css',site),'/* Generated from _admin-navigation.mjs; do not hand edit. */\n'+adminSidebarStyles+`
.topbar > .desktop-nav { margin-left:auto }
.topbar > .admin-directory { display:block; position:static; flex:0 0 auto; margin:0; padding:0; background:none; border:0 }
.topbar > .admin-directory>summary { justify-content:center; min-height:44px; border:1px solid #524734; border-radius:999px; padding:8px 14px; font:600 12px/1.25 system-ui,sans-serif; color:#f2d49c; text-transform:none }
.topbar > .admin-directory.sidebar-enhanced .admin-sidebar-panel { inset:0 auto 0 0; top:0; }
.topbar > .admin-directory:not(.sidebar-enhanced) .admin-sidebar-panel { position:absolute; inset:100% 0 auto auto; width:min(390px,100vw); max-height:calc(100dvh - var(--bar-height)); }
.topbar > .admin-directory .admin-sidebar-panel nav a { min-height:44px; text-align:left }
.topbar > .admin-directory[open] .admin-sidebar-panel { padding-top:76px }
.topbar > .admin-directory[open]>summary { position:fixed; z-index:1102; top:max(14px,env(safe-area-inset-top)); right:max(14px,env(safe-area-inset-right)); bottom:auto; left:auto; transform:none; max-width:calc(100vw - 112px) }
.topbar > .admin-directory[open] .admin-sidebar-close { position:fixed; z-index:1103; top:max(14px,env(safe-area-inset-top)); left:max(14px,env(safe-area-inset-left)); right:auto }
@media(max-width:600px){.topbar>.admin-directory>summary{padding-inline:10px}}
`);
