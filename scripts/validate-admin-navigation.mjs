// Exercise the HTML a signed-in administrator actually receives, including function routes.
import assert from 'node:assert/strict';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { registerHooks } from 'node:module';
import { createAdminSession } from '../netlify/functions/_admin-auth.mjs';

const root = new URL('../', import.meta.url);
const read = name => readFile(new URL(name, root), 'utf8');
const pages = new Map();
const rendered = {};
const redirects = (await read('netlify.toml')).split('[[redirects]]').slice(1);
for (const rule of redirects) {
  const route = rule.match(/^\s*from\s*=\s*"(\/admin(?:\/[^"]*)?)"/m)?.[1];
  if (route) {
    const file = rule.match(/^\s*to\s*=\s*"(\/[^"]+\.html)"/m)[1];
    pages.set(route, await read('site' + file));
  }
}

// Landing pages may record access in the audit log. All business stores are read-only.
const blobs = `const fixture = {userId:'usr_qa_mobile_directory_long_identifier',fullName:'Synthetic Mobile Guest',email:'synthetic.mobile.directory.long.email@example.test',phone:'8085550123',status:'active'};
const populated = name => globalThis.directoryQaFixture && name === 'wildones-users';
export const getStore = name => ({
  list: ({paginate}={}) => paginate ? (async function*(){yield {blobs:populated(name)?[{key:fixture.userId}]:[]};})() : Promise.resolve({blobs: []}), get: async key => populated(name)&&key===fixture.userId?fixture:null, getWithMetadata: async key => populated(name)&&key===fixture.userId?{data:fixture,etag:'qa-profile-version'}:null,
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
  globalThis.directoryQaFixture = config.path === '/admin/users';
  let response;
  try { response = await handler(new Request(url, { headers: { cookie } })); }
  finally { globalThis.directoryQaFixture = false; }
  assert.equal(response.status, 200, config.path + ' must open directly from the menu');
  assert.match(response.headers.get('content-type'), /text\/html/, config.path);
  const html=await response.text();
  pages.set(config.path,html);
  rendered[config.path]={html,headers:Object.fromEntries(response.headers)};
  if(config.path==='/admin/users'){
    globalThis.directoryQaFixture=true;
    try {
      const profile=await handler(new Request(url+'?user=usr_qa_mobile_directory_long_identifier',{headers:{cookie}}));
      assert.equal(profile.status,200,'Synthetic guest profile opens');
      const profileHtml=await profile.text();
      assert.match(profileHtml, /class="guest-profile-hero"/);
      rendered[config.path].profileFixture={html:profileHtml,headers:Object.fromEntries(profile.headers)};
    } finally {globalThis.directoryQaFixture=false;}
  }
}

const expected = new Set([...pages.keys(), '/check-in', '/bar', '/']);
assert.ok(expected.has('/admin/passport-identity'));
assert.ok(expected.has('/admin/people'));
assert.match(pages.get('/admin/users'), /<li class="user-directory-card">/);
assert.match(pages.get('/admin/users'), /Synthetic Mobile Guest/);
assert.match(pages.get('/admin/people'), /Unified directory/);
assert.ok(expected.has('/admin/launch-history'));
assert.ok(expected.has('/admin/commissioning'));
assert.ok(expected.has('/admin/settings'));
assert.match(pages.get('/admin/settings'), /Runtime changes are locked/);
assert.match(pages.get('/admin/commissioning'), /Operation First Light/);
for (const [route, html] of pages) {
  const menu = html.match(/<nav aria-label="Master admin pages">([\s\S]*?)<\/nav>/)?.[1];
  assert.ok(menu, 'Missing admin menu on ' + route);
  assert.match(html,/data-admin-nav-search/,route+' searchable navigation');
  assert.match(html,/data-admin-nav-close/,route+' close control');
  assert.match(html,/src="\/assets\/js\/admin-sidebar.js"/,route+' shared sidebar script');
  const links = [...menu.matchAll(/<a href="([^"]+)"([^>]*)>/g)].filter(match => match[1] !== '#');
  assert.equal(links.length, expected.size, route + ' destination count');
  assert.deepEqual(new Set(links.map(match => match[1])), expected, route + ' destinations');
  assert.deepEqual(links.filter(match => match[2].includes('aria-current="page"')).map(match => match[1]), [route]);
}
assert.match(pages.get('/admin/passport-identity'), /Inspect identity/);
assert.match(pages.get('/admin/waiver-archive'), /<input name="ticketId" required/);
assert.match(pages.get('/admin/community-history'), /History data unavailable/);
assert.doesNotMatch(pages.get('/admin/community-history'), /Active Passport identities: 0/);
const navigationCss=await read('site/assets/css/admin-navigation.css');
assert.match(navigationCss,/dialog\.admin-sidebar-dialog \{ position:fixed;/,'The drawer must be viewport-relative in the native modal top layer.');
assert.match(navigationCss,/height:100dvh/,'The drawer must track mobile browser chrome.');
assert.doesNotMatch(navigationCss,/\.topbar > \.admin-directory\[open\]>summary \{ position:fixed/,'The masthead trigger must not overlap the open drawer.');
const sidebarScript=await read('site/assets/js/admin-sidebar.js');
assert.match(sidebarScript,/dialog\.showModal\(\)/);
assert.match(sidebarScript,/document\.body\.append\(dialog\)/);
console.log(`PASS: ${pages.size} admin pages each expose all ${expected.size} destinations.`);

// Optional export for the offline browser geometry suite. No real records or credentials.
const render=process.argv.indexOf('--render');
if(render!==-1){
  assert.ok(process.argv[render+1],'A fixture output path is required');
  await writeFile(process.argv[render+1],JSON.stringify(rendered));
}
let apiCount=0;
for(const file of await readdir(new URL('netlify/functions/',root))){
  if(!file.endsWith('.mjs'))continue;
  const modulePath='netlify/functions/'+file;
  if(!/\bpath\s*:\s*['"]\/api\/admin\//.test(await read(modulePath)))continue;
  const {default:handler,config}=await import(new URL(modulePath,root));
  const url='https://enterwildones.com'+config.path;
  for(const method of ['GET','POST']){
    if(config.path==='/api/admin/auth'&&method==='POST')continue; // Login is intentionally public and rate-limited.
    const r=await handler(new Request(url,{method,headers:{origin:'https://enterwildones.com','content-type':'application/json'},...(method==='POST'?{body:'{}'}:{})}));
    assert.ok([401,403,405].includes(r.status),config.path+' '+method+' must reject an unauthenticated request, got '+r.status);
  }
  apiCount++;
}
console.log('PASS: '+apiCount+' administrator API endpoints reject unauthenticated access.');
