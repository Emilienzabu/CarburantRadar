import {DurableObject} from 'cloudflare:workers';
import {exercise,FixtureRegistry,FixtureAccounts,FixtureMail,FixtureItalyRefresh as SeparateItalyRefresh,PlusState} from './proxy-runtime.mjs';
export {FixtureRegistry,FixtureAccounts,FixtureMail,PlusState};

// The compact remote recipe deliberately shares only one newly created
// disposable D1: stats restoration and the synthetic Italian tables have
// different names and no production connection.
export class FixtureItalyRefresh extends SeparateItalyRefresh {
  constructor(ctx,env){super(ctx,{...env,DB_ITALIE:env.RESTORE_STATS});}
}
function compactFixtureEnv(env){
  // No actual partial SUBS namespace is necessary. The injected error occurs
  // during the second USERS write. Any SUBS mutation fails closed instead
  // of borrowing the valid restore target.
  const noWriteSubs={list:async()=>({keys:[],list_complete:true}),
    put:async()=>{throw new Error('Partial SUBS must not be written');},
    delete:async()=>{throw new Error('Partial SUBS must not be deleted');}};
  return {...env,DB_ITALIE:env.RESTORE_STATS,PARTIAL_SUBS:noWriteSubs};
}

export class FixtureRunGate extends DurableObject {
  start(){return this.ctx.storage.transaction(async tx=>{
    if(await tx.get('started'))return false;
    await tx.put('started',true);return true;
  });}
}
async function authorized(request,env){
  if(env.REHEARSAL_FIXTURE_ONLY!=='1'||!/^carburant-migration-recette2\.[a-z0-9-]+\.workers\.dev$/.test(env.REHEARSAL_HOST||'')||
     new URL(request.url).hostname!==env.REHEARSAL_HOST||!/^([0-9a-f]{64})$/.test(env.MIGRATION_REHEARSAL_SHA256||''))return false;
  const token=request.headers.get('Authorization')?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
  if(!token)return false;
  const got=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token)));
  const expected=Uint8Array.from(env.MIGRATION_REHEARSAL_SHA256.match(/../g),v=>parseInt(v,16));
  return got.reduce((n,b,i)=>n|(b^expected[i]),0)===0;
}
const json=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store','X-Robots-Tag':'noindex, nofollow','X-Content-Type-Options':'nosniff'}});
export default {
  async fetch(request,env,ctx){
    if(request.method!=='POST'||new URL(request.url).pathname!=='/internal/migration-rehearsal'||!await authorized(request,env))return json({error:'not_found'},404);
    if(!await env.FIXTURE_RUN_GATE.getByName('recette2-once').start())return json({error:'already_started'},409);
    // Every fixture store is inspected for emptiness by exercise before any
    // seed write. The runner returns only aggregate booleans, never records.
    try{return json(await exercise(compactFixtureEnv(env),ctx));}catch(error){
      const stage=typeof error?.message==='string'&&error.message.match(/^Fixture failed: ([a-z ]{1,70})$/);
      return json({error:'isolated_rehearsal_failed',...(stage&&{stage:stage[1]})},409);
    }
  }
};
