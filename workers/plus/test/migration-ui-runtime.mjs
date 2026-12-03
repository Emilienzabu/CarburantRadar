import {FixtureAccounts,FixtureRegistry,FixtureMail,PlusState} from './proxy-runtime.mjs';
import {serveMigrationPreview} from '../src/migration-preview.mjs';
export {FixtureAccounts,FixtureRegistry,FixtureMail,PlusState};
const admin='fixture-only-never-deployed';
const email='mobile@example.invalid';
const fixtureProfile={favs:{42:true},names:{42:'Fixture France'},reps:[{name:'Point de test',lat:48.85,lon:2.35}],prefs:{fu:'E10',ra:5,vehicles:[]}};
const localEnv=env=>({...env,PLUS:{fetch:(url,options)=>env.PLUS_STATE.getByName('fixture-plus').fetch(url,options)},
  VERIFICATION_MAIL:{fetch:(url,options)=>env.FIXTURE_MAIL.getByName('fixture-mail').fetch(url,options)}});
function respond(value,status=200){return Response.json(value,{status,headers:{'Cache-Control':'no-store'}});}
export default {
  async fetch(request,env,ctx){
    const url=new URL(request.url);
    if(url.hostname!=='localhost')return new Response(null,{status:404});
    if(url.pathname.startsWith('/__fixture/')){
      if(request.method!=='POST'||request.headers.get('Authorization')!=='Bearer '+admin)return new Response(null,{status:404});
      const registry=env.MIGRATION_REGISTRY.getByName('independent-registry');
      const mail=env.FIXTURE_MAIL.getByName('fixture-mail');
      if(url.pathname==='/__fixture/prepare'){
        for(const kv of [env.LEGACY_USERS,env.LEGACY_SUBS])if((await kv.list({limit:1})).keys.length)return respond({error:'not_empty'},409);
        await env.LEGACY_USERS.put('user:'+email,JSON.stringify({email,cree:Date.now()-86400000,donnees:fixtureProfile,hash:'not-imported',sel:'not-imported'}));
        await registry.inventoryStep();return respond({ready:true});
      }
      if(url.pathname==='/__fixture/approve'){
        const {reference}=await request.json();const evidence=crypto.randomUUID();
        if(!await registry.resolveReview(email,reference,{decision:'approved',proofClass:'documented_prior_control',evidence,reviewer:crypto.randomUUID()}))return respond({error:'review'},400);
        return respond({claim:await registry.issueClaim(email,{method:'independent_review',evidence,reviewId:reference})});
      }
      if(url.pathname==='/__fixture/mail')return respond({code:await mail.code(email,'reset')});
      return new Response(null,{status:404});
    }
    // Synthetic price data only; no provider network calls from this UI test.
    if(['/', '/es','/it'].includes(url.pathname)&&url.searchParams.has('lat')){
      const lat=Number(url.searchParams.get('lat')),lon=Number(url.searchParams.get('lon'));
      return respond({results:[{id:'42',adresse:'Station fictive',ville:'Fixture',geom:{lat,lon},gazole_prix:1.65,e10_prix:1.65,
        gasoleoA_prix:1.6,benzina_prix:1.7}]});
    }
    const headers=new Headers(request.headers);headers.set('CF-Connecting-IP','198.51.100.77');
    return serveMigrationPreview(new Request(request,{headers}),localEnv(env),ctx);
  }
};
