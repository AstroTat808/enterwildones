import { NetlifyExtension } from '@netlify/sdk';

// No build hooks, function injection, scheduled work, publishing operations,
// environment access, or configuration writes are installed in qualification.
export const extension = new NetlifyExtension();
