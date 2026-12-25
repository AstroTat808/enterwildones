import {readVerifiedPassportSession} from './_passport-auth.mjs';
import {blobStore} from './_blob-store.mjs';
import {createPurchaseDocumentHandler} from './_purchase-document-handler.mjs';
export default createPurchaseDocumentHandler({sessionFor:readVerifiedPassportSession,read:(store,key)=>blobStore(store).get(key,{type:'json'})});
export const config={path:'/api/passport/purchase-document'};
