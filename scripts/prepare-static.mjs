import { copyFile, mkdir, stat, writeFile } from 'node:fs/promises';
// Fail the build before publication if any approved campaign asset is absent or altered.
import './validate-campaign.mjs';
import './prepare-admin-navigation.mjs';
import {PURCHASE_ARTWORK} from '../netlify/functions/_purchase-artwork.mjs';
// The reviewed email-safe PNGs are materialized on every build. Their
// dimensions and digests are verified by the purchase-document tests.
const realmDir=new URL('../site/assets/images/realms/',import.meta.url);
await mkdir(realmDir,{recursive:true});
for(const [slug,art] of Object.entries(PURCHASE_ARTWORK)){
  await writeFile(new URL(slug+'-email.png',realmDir),Buffer.from(art.png,'base64'));
}

const vendorDir = new URL('../site/assets/vendor/', import.meta.url);
const source = new URL('../node_modules/html5-qrcode/html5-qrcode.min.js', import.meta.url);
const target = new URL('html5-qrcode.min.js', vendorDir);

await mkdir(vendorDir, { recursive: true });
await copyFile(source, target);

const info = await stat(target);
if (!info.isFile() || info.size < 10000) {
  throw new Error('html5-qrcode browser bundle was not copied correctly.');
}

console.log(`Prepared html5-qrcode browser bundle (${info.size} bytes).`);

// Synthetic builds and all tests must start with an inactive production marker.
await writeFile(new URL('../netlify/functions/_published-build.mjs',import.meta.url),"export const PUBLISHED_BUILD_SHA = '';\n");

