import assert from 'node:assert/strict';
import {validateProfile} from '../netlify/functions/_member-profile.mjs';
assert.deepEqual(validateProfile({birthday:'02-29',photo:null,vip:true,blocked:false}),{birthday:'02-29',photo:null});
assert.deepEqual(validateProfile({birthday:'',photo:''}),{birthday:'',photo:''});
for(const birthday of ['02-30','04-31','2001-01-02','12-00'])assert.throws(()=>validateProfile({birthday,photo:null}));
for(const photo of ['data:image/svg+xml;base64,AA==','data:image/jpeg;base64,AA==','https://example.org'])assert.throws(()=>validateProfile({birthday:'',photo}));
