import { withNetlifySDKContext } from '@netlify/sdk/ui/functions';
import { metadataEndpoint } from '../metadata.mjs';

// The SDK authenticates its own extension context. Do not expose an anonymous
// endpoint or copy an SDK bearer token to GitHub, build env, or application.
export default withNetlifySDKContext((req, context) => metadataEndpoint(req, context));
