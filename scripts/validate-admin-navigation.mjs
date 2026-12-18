// Exercise the HTML a signed-in administrator actually receives, including function routes.
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { registerHooks } from 'node:module';
import { createAdminSession } from '../netlify/functions/_admin-auth.mjs';

const root = new URL('../', import.meta.url);
const read = name => readFile(new URL(name, root), 'utf8');
const pages = new Map();
const redirects = (await read('netlify.toml')).split('[[redirects]]').slice(1);
for (const rule of redirects) {
  const route = rule.match(/^\s*from\s*=\s*"(\/admin(?:\/[^"]*)?)"/m)?.[1];
  if (route) {
    const file = rule.match(/^\s*to\s*=\s*"(\/[^"]+\.html)"/m)[1];
    pages.set(route, await read('site' + file));
  }
}

// Landing pages may record access in the audit log. All business stores are read-only.
const blobs = `export const getStore = name => ({
  list: ({paginate}={}) => paginate ? (async function*(){yield {blobs:[]};})() : Promise.resolve({blobs: []}), get: async () => null, getWithMetadata: async () => null,
  ...(name === 'wildones-audit' ? {setJSON: async () => ({modified: true})} : {})
}); export const getDeployStore = getStore;`;
registerHooks({ resolve(name, context, next) {
  return name === '@netlify/blobs'
    ? { url: 'data:text/javascript,' + encodeURIComponent(blobs), shortCircuit: true }
    : next(name, context);
}});
globalThis.Netlify = { context: { deploy: { context: 'production' } } };
process.env.WILDONES_ADMIN_SESSION_SECRET = 'local-navigation-test-fixture';
const cookie = 'wildones_admin=' + createAdminSession();
for (const file of await readdir(new URL('netlify/functions/', root))) {
  if (!file.endsWith('.mjs')) continue;
  const modulePath = 'netlify/functions/' + file;
  if (!/\bpath\s*:\s*['"]\/admin\//.test(await read(modulePath))) continue;
  const { default: handler, config } = await import(new URL(modulePath, root));
  const url = 'https://enterwildones.com' + config.path;
  assert.equal((await handler(new Request(url))).status, 401, config.path);
  const response = await handler(new Request(url, { headers: { cookie } }));
  assert.equal(response.status, 200, config.path + ' must open directly from the menu');
  assert.match(response.headers.get('content-type'), /text\/html/, config.path);
  pages.set(config.path, await response.text());
}

const expected = new Set([...pages.keys(), '/check-in', '/bar', '/']);
assert.ok(expected.has('/admin/passport-identity'));
assert.ok(expected.has('/admin/launch-history'));
assert.ok(expected.has('/admin/commissioning'));
assert.match(pages.get('/admin/commissioning'), /Operation First Light/);
for (const [route, html] of pages) {
  const menu = html.match(/<nav aria-label="Master admin pages">([\s\S]*?)<\/nav>/)?.[1];
  assert.ok(menu, 'Missing admin menu on ' + route);
  const links = [...menu.matchAll(/<a href="([^"]+)"([^>]*)>/g)].filter(match => match[1] !== '#');
  assert.equal(links.length, expected.size, route + ' destination count');
  assert.deepEqual(new Set(links.map(match => match[1])), expected, route + ' destinations');
  assert.deepEqual(links.filter(match => match[2].includes('aria-current="page"')).map(match => match[1]), [route]);
}
assert.match(pages.get('/admin/passport-identity'), /Inspect identity/);
assert.match(pages.get('/admin/waiver-archive'), /<input name="ticketId" required/);
assert.match(pages.get('/admin/community-history'), /History data unavailable/);
assert.doesNotMatch(pages.get('/admin/community-history'), /Active Passport identities: 0/);
console.log(`PASS: ${pages.size} admin pages each expose all ${expected.size} destinations.`);
