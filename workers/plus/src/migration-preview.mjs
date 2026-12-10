import {migrationProxyFetch} from './migration-proxy.mjs';

const appPath=/^\/(france|espagne|italie)(?:\/|$)/;
export async function serveMigrationPreview(request,env,ctx){
  const url=new URL(request.url);
  if(url.pathname==='/'&&!url.searchParams.has('lat'))return Response.redirect(new URL('/france/',url),302);
  if(request.method==='GET'&&(appPath.test(url.pathname)||url.pathname.startsWith('/icons/'))){
    const asset=await env.ASSETS.fetch(request);
    const headers=new Headers(asset.headers);
    headers.set('Cache-Control','no-store');headers.set('X-Robots-Tag','noindex, nofollow');
    headers.set('X-Content-Type-Options','nosniff');headers.set('Referrer-Policy','no-referrer');
    headers.set('Content-Security-Policy',/\/compte(?:\.html)?$/.test(url.pathname)?
      "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'":
      "object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'");
    return new Response(asset.body,{status:asset.status,headers});
  }
  return migrationProxyFetch(request,env,ctx);
}
