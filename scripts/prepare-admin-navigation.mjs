// Keep plain HTML navigable when served directly by the PR browser tests.
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { adminTopbar } from '../netlify/functions/_admin-navigation.mjs';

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
