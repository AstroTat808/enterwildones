// Candidate permalinks can render pages and selected public read-only APIs;
// they cannot invoke transactional functions or production webhooks. The
// canonical live domain is unaffected. Use the exact permalink for QA.
const pinned=/^[a-f0-9]{24}--enterwildones\.netlify\.app$/;
const publicReads=new Set(['/api/release-identity','/api/events','/api/app-config']);
export default async (req:Request,context:{next:()=>Promise<Response>})=>{
  const url=new URL(req.url);
  if(!pinned.test(url.hostname))return context.next();
  const path=url.pathname.replace(/\/+$/,'')||'/';
  const safeMethod=req.method==='GET'||req.method==='HEAD';
  const authRoute=path==='/api/admin/auth'&&['GET','POST','DELETE'].includes(req.method);
  const handoffRoute=path==='/admin/release-handoff'&&['GET','POST'].includes(req.method);
  // The AUREVA page reads its public price schedule even while sales are
  // closed. Permit only the exact GET used by the page and the canonical
  // event-ID read; the pricing handler's runtime gate keeps candidates closed.
  const pricingRead=req.method==='GET'&&url.pathname==='/api/public/pricing'&&url.searchParams.size===1&&
    (url.searchParams.get('event')==='aureva'||url.searchParams.get('eventId')==='aureva-2026');
  const safeRead=(safeMethod&&publicReads.has(path))||pricingRead;
  // Protect direct provider paths, API aliases and function-rendered/token
  // pages. Static assets & ordinary pages remain testable.
  const unsafePath=/^\/(?:api(?:\/|$)|\.netlify(?:\/|$)|ticket(?:$|\/(?!addons$))|passport\/(?:verify|confirm|login|activate)(?:\/|$)|admin\/(?:passport-identity|launch-history|community-history|request-archive)(?:\/|$)|unsubscribe(?:\/|$)|endorsement(?:\/|$))/i.test(path);
  if(authRoute||handoffRoute||safeRead||safeMethod&&!unsafePath)return context.next();
  return new Response('Candidate deployment: live actions are unavailable.',{status:403,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex, nofollow'}});
};
export const config={path:'/*'};
