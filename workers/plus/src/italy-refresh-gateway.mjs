import {ItalyRefresh} from './italy-refresh-state.mjs';
import {boundedJson} from './migration-proxy.mjs';
export {ItalyRefresh};
async function authorized(request,env){
  // No route is active without an explicitly configured dedicated mode and
  // secret. This file is not part of the public proxy or deployed now.
  if(env.ITALY_REFRESH_APPROVED!=='1'||typeof env.ITALY_REFRESH_SECRET!=='string'||env.ITALY_REFRESH_SECRET.length<48)return false;
  const value=request.headers.get('Authorization')?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
  if(!value)return false;
  const encode=new TextEncoder();
  const [expected,actual]=await Promise.all([env.ITALY_REFRESH_SECRET,value].map(x=>crypto.subtle.digest('SHA-256',encode.encode(x)).then(b=>new Uint8Array(b))));
  return actual.reduce((n,b,i)=>n|(b^expected[i]),0)===0;
}
export default {
  async fetch(request,env){
    const path=new URL(request.url).pathname;
    if(request.method!=='POST'||!['/initialize','/begin','/append','/publish'].includes(path)||!await authorized(request,env))return new Response(null,{status:404});
    const data=await boundedJson(request,64000);
    if(!data)return Response.json({error:'invalid_request'},{status:400,headers:{'Cache-Control':'no-store'}});
    const job=env.ITALY_REFRESH.getByName('italy-daily-single-writer');
    try{
      const result=path==='/initialize'?await job.initialize():path==='/begin'?await job.begin(data):path==='/append'?await job.append(data):await job.publish(data.run);
      return Response.json(result??{ok:true},{headers:{'Cache-Control':'no-store'}});
    }catch{return Response.json({error:'import_rejected'},{status:409,headers:{'Cache-Control':'no-store'}});}
  }
};
