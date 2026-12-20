import { blobStore } from './_blob-store.mjs';
import { withOverrides } from './_env.mjs';
import { editable } from './_settings-catalog.mjs';
import { validate } from './_settings-validation.mjs';

const key = 'active-v1';
const storage = () => blobStore('wildones-business-settings');
export async function snapshot() {
  const store = storage();
  const result = await store.getWithMetadata(key,{type:'json',consistency:'strong'});
  if (result===null) return {values:{},history:[],revision:0};
  const {values,history,revision} = result.data;
  if (!result.etag || !Number.isSafeInteger(revision) || revision<1 || !Array.isArray(history) ||
      revision>=Number.MAX_SAFE_INTEGER || history.length!==Math.min(100,revision) ||
      history.some((h,i)=>!Array.isArray(h?.fields)||!h.fields.length||!h.fields.every(editable)||
        new Set(h.fields).size!==h.fields.length || h.revision!==revision-i ||
        typeof h.at!=='string'||new Date(h.at).toISOString()!==h.at||typeof h.actor!=='string'||
        !/^[a-f0-9]{12}$/.test(h.actor)||!Number.isSafeInteger(h.revision)||!Number.isFinite(Date.parse(h.at))) ||
      !values || typeof values!=='object'||Array.isArray(values)||
      Object.entries(values).some(([k,v])=>!editable(k)||typeof v!=='string'||!v||v!==v.trim()) ||
      (Object.keys(values).length && typeof validate(values,values)==='string'))
    throw new Error('Invalid business settings');
  return {values,history,revision,etag:result.etag};
}
export async function commit(previous,values,fields,actor) {
  const revision=previous.revision+1;
  const history=[{revision,fields,actor,at:new Date().toISOString()},...previous.history].slice(0,100);
  const result=await storage().setJSON(key,{revision,values,history},
    previous.etag?{onlyIfMatch:previous.etag}:{onlyIfNew:true});
  return result?.modified===true;
}
export const configuredHandler = handler => async (...args) => {
  if (globalThis.Netlify?.context?.deploy?.context!=='production') return handler(...args);
  let state;
  try { state=await snapshot(); }
  catch { return new Response('Settings unavailable',{status:503,headers:{'Cache-Control':'no-store'}}); }
  return withOverrides(state.values,()=>handler(...args));
};
