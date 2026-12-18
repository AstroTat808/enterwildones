import { blobStore } from './_blob-store.mjs';
import { withOverrides } from './_env.mjs';
import { editable } from './_settings-catalog.mjs';

const key = 'active-v1';
const storage = () => blobStore('wildones-business-settings');
export async function snapshot() {
  const store = storage();
  const result = await store.getWithMetadata(key,{type:'json',consistency:'strong'});
  if (!result) return {values:{},history:[],revision:0};
  const {values,history,revision} = result.data;
  if (!result.etag || !Number.isSafeInteger(revision) || !Array.isArray(history) ||
      !values || Object.entries(values).some(([k,v])=>!editable(k)||typeof v!=='string'||!v))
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
