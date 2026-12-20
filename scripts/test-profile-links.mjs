import assert from 'node:assert/strict';
import {normalizeLinks} from '../netlify/functions/_profile-links.mjs';
assert.deepEqual(normalizeLinks({website:'',spotify:'https://open.spotify.com/artist/abc?si=123',tiktok:'https://www.tiktok.com/@wild'}),{spotify:'https://open.spotify.com/artist/abc',tiktok:'https://www.tiktok.com/@wild'});
for(const url of ['javascript:alert(1)','https://facebook.com.evil.com/a','https://x@facebook.com/a','https://facebook.com/l.php?u=test'])assert.throws(()=>normalizeLinks({facebook:url}));
assert.deepEqual(normalizeLinks({}),{});
