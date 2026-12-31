import {createHash} from 'node:crypto';
import {copyFile, mkdir, readFile, writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {Script} from 'node:vm';
const root=fileURLToPath(new URL('../../',import.meta.url));
const production=process.argv.includes('--production');
const out=fileURLToPath(new URL(production?'.account-production-assets/':'.migration-assets/',import.meta.url));
if(production)await import('./prepare-account-production.mjs');
const release = createHash('sha256');
async function versionAssets(html,country){
  // Une URL par contenu permet de retrouver exactement la bonne copie hors ligne.
  for(const [attribute,path] of html.matchAll(/(?:src|href)="((?:\.\.?\/)*(?:france\/)?[\w.-]+\.(?:js|css))"/g)){
    const file = path==='../track.js' ? resolve(root,'track.js') : resolve(out,country,path);
    const digest = createHash('sha256').update(await readFile(file)).digest('hex').slice(0,16);
    html=html.replaceAll(attribute,attribute.slice(0,-1)+'?v='+digest+'"');
  }
  release.update(html);
  return html;
}
const countries=['france','espagne','italie'];
const profileKeys=['cr_favs','cr_names','cr_reps','cr_fu','cr_ra','cr_vehicles','cr_vehicle_default','cr_preferred_fuel','cr_alert_key','cr_alert_info','cr_dest_favs','cr_consumption','cr_fill_pct','cr_tank_size'];
await Promise.all([...countries,'icons'].map(dir=>mkdir(resolve(out,dir),{recursive:true})));
const shared=['france/plus.js','france/guest-credits.js','france/plus.css','france/plus-rewarded.mjs','france/ui.js','france/ui.css','france/swipe.js','france/swipe.css','france/app-navigation.js','france/app-navigation.css','france/radar.js','france/radar.css','france/app-country.js','france/app-country.css','icons/icon-96.png','icons/icon-192.png','icons/icon-512.png','icons/icon-512-maskable.png'];
await Promise.all(shared.map(path=>copyFile(resolve(root,path),resolve(out,path))));
const uiFiles=['migration-locales.js','migration-account.js','migration-account-bridge.js','migration-international.js','migration-ui.css','compte-preprod.css'];
for(const country of countries){
  const source=await readFile(resolve(root,country,'index.html'),'utf8');
  const base=production?source:source
    .replace(/<script\b[^>]*\bsrc=["'][^"']*(?:googlesyndication\.com|googletagmanager\.com|track\.js)[^"']*["'][^>]*>\s*<\/script>/gi,'')
    .replace(/<meta\b[^>]*name=["']google-adsense-account["'][^>]*>/gi,'')
    .replace(/<script>\s*window\.dataLayer\b[\s\S]*?<\/script>/,'')
    .replace(/<link\b[^>]*rel=["']manifest["'][^>]*>/gi,'')
    .replace(/var PROXY='https:\/\/carburant-proxy\.[^']+';/,'var PROXY=location.origin;')
    .replace(/var SNAPSHOT_V2_URL=[^;]+;/,"var SNAPSHOT_V2_URL='';")
    .replace(/if\('serviceWorker' in navigator\)\{[\s\S]*?\n\}\s*(?=window\.addEventListener\('load',function\(\)\{)/,'')
    .replace(/^[ \t]*fetch\(PROXY\+'\/track'[^\n]+$/gm,'');
  let html=base
    .replace(/function synchroniserVersServeur\(\)\{/,'function synchroniserVersServeur(){if(window.CR_ACCOUNT_MIGRATION)return;')
    .replace(/fetch\(PROXY\+'\/account',\{headers:/g,"fetch(PROXY+'/account?country="+country+"',{headers:")
    .replace(/if\(d\.ok\)\{appliquerDonneesServeur\(d\.data\);rafraichirApresSync\(\);\}/g,'if(d.ok){window.crMigrationProfile(d);}')
    .replace(/else if\(d\.error==='Non authentifié'\|\|d\.error==='Compte introuvable'\)\{localStorage\.removeItem\(CR_TOKEN_KEY\);localStorage\.removeItem\(CR_EMAIL_KEY\);\}/g,
      "else if(d.error==='authentication_required'||d.error==='Non authentifié'||d.error==='Compte introuvable'){window.crMigrationExpire();}")
    .replace(/(id="compteAvertRecup"[^>]*>)[^<]*/,'$1')
    .replace(/<title>/,production?'<title>':'<title>Recette isolée · ')
    .replace('</head>', '<link rel="stylesheet" href="./migration-ui.css">'+(country==='france'?'':'<link rel="stylesheet" href="../france/plus.css">')+
      '<script src="./migration-locales.js"></script><script>window.CR_ACCOUNT_MIGRATION=true;window.CR_FREE_ACCESS=true;'+(country==='france'?'window.CR_PLUS_PREVIEW=true;':'')+'</script></head>')
    .replace('</body>','<script src="./migration-account-bridge.js"></script>'+(country==='france'?'':'<script src="./migration-international.js"></script>')+'</body>');
  for(const key of profileKeys)html=html.replaceAll("'"+key+"'","'cr_migration_profile_"+country+"_"+key+"'").replaceAll('"'+key+'"','"cr_migration_profile_'+country+'_'+key+'"');
  if(production){
    const preferences=profileKeys.filter(key=>!['cr_alert_key','cr_alert_info'].includes(key));
    // Keep anonymous preferences available after cutover, without importing an old account into a new one.
    const setup=`<script>try{
      const marker='cr_migration_anonymous_${country}';
      if(!localStorage.getItem(marker)){
        if(!localStorage.getItem('cr_account_token')){
          for(const key of ${JSON.stringify(preferences)}){
            const value=localStorage.getItem(key),target='cr_migration_profile_${country}_'+key;
            if(value!==null&&localStorage.getItem(target)===null)localStorage.setItem(target,value);
          }
        }
        localStorage.setItem(marker,'1');
      }
    }catch{}</script>`;
    html=html.replace(/<html([^>]*)>/i,'<html$1 data-account-proxy="https://carburant-proxy.emilienzabukovec09.workers.dev">')
      .replace('<script src="./migration-locales.js">',setup+'<script src="./migration-locales.js">');
    if(!html.includes("var PROXY='https://carburant-proxy.emilienzabukovec09.workers.dev';") ||
        /pagead2\.googlesyndication\.com|var PROXY=location\.origin/.test(html))throw new Error('Production account build is misconfigured: '+country);
  }
  if(!production&&(!html.includes('var PROXY=location.origin;')||!html.includes('window.crMigrationProfile(d)')||
      /googlesyndication\.com|googletagmanager\.com|googletagservices\.com|securepubads\.g\.doubleclick\.net|gtag\(|serviceWorker\.register\(|carburant-proxy\./i.test(html)))throw new Error('Unsafe preview asset: '+country);
  // Catch a broken inline script before the browser ever receives this copy.
  for(const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)){
    if(/\bsrc=|\btype=/i.test(match[1]))continue;
    new Script(match[2],{filename:country+'/inline-preview.js'});
  }

  if(!production)await copyFile(resolve(root,'workers/plus/preview/migration-account.html'),resolve(out,country,'compte.html'));
  await Promise.all(uiFiles.map(file=>copyFile(resolve(root,'workers/plus/preview',file),resolve(out,country,file))));
  if(production){
    html=await versionAssets(html,country);
    if(!html.includes('window.CR_FREE_ACCESS=true;'))throw Error('Missing free access flag');
  }
  await writeFile(resolve(out,country,'index.html'),html);
}
if(production){
  // Une modification de l'app déclenche controllerchange même si le worker est inchangé.
  const worker=await readFile(resolve(root,'service-worker.js'),'utf8');
  await writeFile(resolve(out,'service-worker.js'),worker+'\n// App '+release.digest('hex').slice(0,16)+'\n');
}
