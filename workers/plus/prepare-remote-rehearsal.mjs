import {readFile,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
const prior=new Set([
  'f7b2167736614068aa6c5dfe69423778','5e685201b95f4011ac4fa0f919718965','c8ecaf606f704b0b9a898ba8786feb1b','2f3f81b010f449ec89373dccd6eec56e',
  'e355371b-c51a-4766-af6a-8e863dbfbb59','c9c6bed9-a857-4cda-bbb3-3d9655f1b1b8'
]);
const kvNames={LEGACY_USERS:'users-source',LEGACY_SUBS:'subs-source',RESTORE_USERS:'users-restore',
  RESTORE_SUBS:'subs-restore',PARTIAL_USERS:'users-partial'};
const d1Names={DB_STATS:'stats-source',RESTORE_STATS:'stats-restore'};
const prefix='carburant-migration-recette2-';
const name='carburant-migration-recette2';
function verifyBaseline(baseline){
  // Baseline is an inventory of IDs (no values/rows) captured before creation.
  // The operator must verify the official name-to-ID mapping independently.
  if(baseline?.plan!=='free'||!Array.isArray(baseline.d1)||!Array.isArray(baseline.kv)||
    baseline.d1.length+Object.keys(d1Names).length>10||baseline.kv.length+Object.keys(kvNames).length>1000)
    throw new Error('Free-plan capacity or baseline not verified');
  const oldIds=[...baseline.d1,...baseline.kv].map(id=>typeof id==='string'?id.toLowerCase():null);
  if(oldIds.includes(null)||new Set(oldIds).size!==oldIds.length||
    !baseline.d1.every(id=>/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id))||
    !baseline.kv.every(id=>/^[0-9a-f]{32}$/i.test(id)))throw new Error('Invalid baseline inventory');
  return oldIds;
}
export function remoteRehearsalPlan(baseline){
  verifyBaseline(baseline);
  return {existingD1:baseline.d1.length,newD1:Object.keys(d1Names).length,
    afterD1:baseline.d1.length+Object.keys(d1Names).length,remainingD1:10-baseline.d1.length-Object.keys(d1Names).length,
    existingKV:baseline.kv.length,newKV:Object.keys(kvNames).length,afterKV:baseline.kv.length+Object.keys(kvNames).length,
    worker:name,kvNames:Object.values(kvNames).map(s=>prefix+s),d1Names:Object.values(d1Names).map(s=>prefix+s)};
}
export function remoteRehearsalConfig(manifest){
  if(!manifest||!/^carburant-migration-recette2\.[a-z0-9-]+\.workers\.dev$/.test(manifest.host||''))throw new Error('Dedicated rehearsal hostname required');
  if(Object.keys(manifest.kv||{}).length!==5||Object.keys(manifest.d1||{}).length!==2)throw new Error('Seven distinct new resources required');
  const oldIds=verifyBaseline(manifest.baseline);
  const blocked=new Set([...prior,...oldIds]);
  const used=new Set();
  function resource(group,binding,suffix,pattern){
    const info=manifest[group]?.[binding],id=info?.id?.toLowerCase();
    if(info?.name!==prefix+suffix||typeof id!=='string'||!pattern.test(id)||blocked.has(id)||used.has(id))
      throw new Error('Resource does not match isolated recipe: '+binding);
    used.add(id);return {name:info.name,id};
  }
  const kv_namespaces=Object.entries(kvNames).map(([binding,suffix])=>({binding,id:resource('kv',binding,suffix,/^[0-9a-f]{32}$/).id}));
  const d1_databases=Object.entries(d1Names).map(([binding,suffix])=>{
    const item=resource('d1',binding,suffix,/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
    return {binding,database_name:item.name,database_id:item.id};
  });
  const classes={MIGRATION_REGISTRY:'FixtureRegistry',SECURE_ACCOUNTS:'FixtureAccounts',PLUS_STATE:'PlusState',FIXTURE_MAIL:'FixtureMail',
    ITALY_REFRESH:'FixtureItalyRefresh',FIXTURE_RUN_GATE:'FixtureRunGate'};
  return {name,main:'remote-runtime.mjs',compatibility_date:'2026-11-26',workers_dev:true,preview_urls:false,
    observability:{enabled:false},
    vars:{REHEARSAL_FIXTURE_ONLY:'1',REHEARSAL_HOST:manifest.host,PROXY_ALLOWED_ORIGIN:'https://'+manifest.host,PLUS_ALERTS_PREVIEW:'1'},
    kv_namespaces,d1_databases,durable_objects:{bindings:Object.entries(classes).map(([binding,class_name])=>({name:binding,class_name}))},
    migrations:[{tag:'recette2-v1',new_sqlite_classes:Object.values(classes)}]};
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
  if(process.argv[2]==='--plan'&&process.argv.length===4){
    console.log(JSON.stringify(remoteRehearsalPlan(JSON.parse(await readFile(process.argv[3],'utf8'))),null,2));
    process.exit(0);
  }
  if(process.argv.length!==3)throw new Error('Usage: node prepare-remote-rehearsal.mjs <verified-manifest.json>');
  const manifest=JSON.parse(await readFile(process.argv[2],'utf8'));
  const config=remoteRehearsalConfig(manifest);
  // Never deploy, create resources or consume the Cloudflare API from this script.
  await writeFile(new URL('test/wrangler.remote.generated.jsonc',import.meta.url),JSON.stringify(config,null,2)+'\n');
  console.log('Configuration isolée générée, aucune ressource Cloudflare modifiée.');
}
