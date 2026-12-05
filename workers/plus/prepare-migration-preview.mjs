import {copyFile, mkdir, readFile, writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {Script} from 'node:vm';
const root=fileURLToPath(new URL('../../',import.meta.url));
const out=fileURLToPath(new URL('.migration-assets/',import.meta.url));
const countries=['france','espagne','italie'];
const profileKeys=['cr_favs','cr_names','cr_reps','cr_fu','cr_ra','cr_vehicles','cr_vehicle_default','cr_preferred_fuel','cr_alert_key','cr_alert_info','cr_dest_favs','cr_consumption','cr_fill_pct','cr_tank_size'];
await Promise.all([...countries,'icons'].map(dir=>mkdir(resolve(out,dir),{recursive:true})));
const shared=['france/plus.js','france/plus.css','france/plus-rewarded.mjs','france/ui.js','france/ui.css','france/swipe.js','france/swipe.css','icons/icon-96.png','icons/icon-192.png','icons/icon-512.png','icons/icon-512-maskable.png'];
await Promise.all(shared.map(path=>copyFile(resolve(root,path),resolve(out,path))));
const uiFiles=['migration-locales.js','migration-account.js','migration-account-bridge.js','migration-international.js','migration-ui.css','compte-preprod.css'];
for(const country of countries){
  const source=await readFile(resolve(root,country,'index.html'),'utf8');
  let html=source
    .replace(/<script\b[^>]*\bsrc=["'][^"']*(?:googlesyndication\.com|googletagmanager\.com|track\.js)[^"']*["'][^>]*>\s*<\/script>/gi,'')
    .replace(/<meta\b[^>]*name=["']google-adsense-account["'][^>]*>/gi,'')
    .replace(/<script>\s*window\.dataLayer\b[\s\S]*?<\/script>/,'')
    .replace(/<link\b[^>]*rel=["']manifest["'][^>]*>/gi,'')
    .replace(/var PROXY='https:\/\/carburant-proxy\.[^']+';/,'var PROXY=location.origin;')
    .replace(/var SNAPSHOT_V2_URL=[^;]+;/,"var SNAPSHOT_V2_URL='';")
    .replace(/if\('serviceWorker' in navigator\)\{[\s\S]*?\n\}\s*(?=window\.addEventListener\('load',function\(\)\{)/,'')
    .replace(/^[ \t]*fetch\(PROXY\+'\/track'[^\n]+$/gm,'')
    .replace(/function synchroniserVersServeur\(\)\{/,'function synchroniserVersServeur(){if(window.CR_MIGRATION_PREVIEW)return;')
    .replace(/fetch\(PROXY\+'\/account',\{headers:/g,"fetch(PROXY+'/account?country="+country+"',{headers:")
    .replace(/if\(d\.ok\)\{appliquerDonneesServeur\(d\.data\);rafraichirApresSync\(\);\}/g,'if(d.ok){window.crMigrationProfile(d);}')
    .replace(/else if\(d\.error==='Non authentifié'\|\|d\.error==='Compte introuvable'\)\{localStorage\.removeItem\(CR_TOKEN_KEY\);localStorage\.removeItem\(CR_EMAIL_KEY\);\}/g,
      "else if(d.error==='authentication_required'||d.error==='Non authentifié'||d.error==='Compte introuvable'){window.crMigrationExpire();}")
    .replace(/(id="compteAvertRecup"[^>]*>)[^<]*/,'$1')
    .replace(/<title>/,'<title>Recette isolée · ')
    .replace('</head>', '<link rel="stylesheet" href="./migration-ui.css">'+(country==='france'?'':'<link rel="stylesheet" href="../france/plus.css">')+
      '<script src="./migration-locales.js"></script><script>window.CR_MIGRATION_PREVIEW=true;'+(country==='france'?'window.CR_PLUS_PREVIEW=true;':'')+'</script></head>')
    .replace('</body>','<script src="./migration-account-bridge.js"></script>'+(country==='france'?'':'<script src="./migration-international.js"></script>')+'</body>');
  for(const key of profileKeys)html=html.replaceAll("'"+key+"'","'cr_migration_profile_"+country+"_"+key+"'").replaceAll('"'+key+'"','"cr_migration_profile_'+country+'_'+key+'"');
  if(!html.includes('var PROXY=location.origin;')||!html.includes('window.crMigrationProfile(d)')||
      /googlesyndication\.com|googletagmanager\.com|googletagservices\.com|securepubads\.g\.doubleclick\.net|gtag\(|serviceWorker\.register\(|carburant-proxy\./i.test(html))throw new Error('Unsafe preview asset: '+country);
  // Catch a broken inline script before the browser ever receives this copy.
  for(const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)){
    if(/\bsrc=|\btype=/i.test(match[1]))continue;
    new Script(match[2],{filename:country+'/inline-preview.js'});
  }
  await writeFile(resolve(out,country,'index.html'),html);
  await copyFile(resolve(root,'workers/plus/preview/migration-account.html'),resolve(out,country,'compte.html'));
  await Promise.all(uiFiles.map(file=>copyFile(resolve(root,'workers/plus/preview',file),resolve(out,country,file))));
}
