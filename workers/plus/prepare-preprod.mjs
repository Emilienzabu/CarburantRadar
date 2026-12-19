import {copyFile, mkdir, readFile, writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const out = fileURLToPath(new URL('.preprod-assets/', import.meta.url));
const files = [
  'france/plus.js','france/guest-credits.js', 'france/plus.css', 'france/plus-rewarded.mjs',
  'france/ui.js', 'france/ui.css', 'france/swipe.js', 'france/swipe.css', 'france/app-navigation.js', 'france/app-navigation.css','france/radar.js','france/radar.css', 'service-worker.js',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-512-maskable.png', 'icons/icon-96.png',
];
await Promise.all(['france', 'icons'].map(directory => mkdir(resolve(out, directory), {recursive: true})));
await Promise.all(files.map(file => copyFile(resolve(root, file), resolve(out, file))));
await Promise.all(['compte.html', 'compte-preprod.css', 'compte-preprod.js', 'compte-errors.js'].map(file =>
  copyFile(resolve(root, 'workers/plus/preview', file), resolve(out, 'france', file))));

const input = await readFile(resolve(root, 'france/index.html'), 'utf8');
const html = input
  .replace(/<script\b[^>]*\bsrc=["'][^"']*(?:googlesyndication\.com|googletagmanager\.com|track\.js)[^"']*["'][^>]*>\s*<\/script>/gi, '')
  .replace(/<meta\b[^>]*name=["']google-adsense-account["'][^>]*>/gi, '')
  .replace(/<script>\s*window\.dataLayer\b[\s\S]*?<\/script>/, '')
  .replace(/var PROXY='https:\/\/carburant-proxy\.[^']+';/, 'var PROXY=location.origin;');
if (!html.includes('var PROXY=location.origin;') ||
    /googlesyndication\.com|googletagmanager\.com|googletagservices\.com|securepubads\.g\.doubleclick\.net|gtag\(/i.test(html)) {
  throw new Error('La page de préproduction contient encore une intégration publicitaire ou analytique, ou le proxy historique.');
}
await writeFile(resolve(out, 'france/index.html'), html
  .replace(/(id="compteAvertRecup"[^>]*>)[^<]*/, '$1Les adresses de test autorisées reçoivent un lien par e-mail.')
  .replace('<div id="compteFormulaire">', '<div id="compteFormulaire"><p><a style="color:var(--accent)" href="./compte#recuperation">Mot de passe oublié</a></p>')
  .replace("res.body.error||'Erreur lors de la création du compte.'", "crAccountError(res.body.error,res.status,'La création du compte est indisponible. Réessaie plus tard.')")
  .replace("res.body.error||'Connexion impossible.'", "crAccountError(res.body.error,res.status,res.status===401?'Adresse e-mail ou mot de passe incorrect.':'La connexion est indisponible. Réessaie plus tard.')")
  .replace("d.error==='Non authentifié'||d.error==='Compte introuvable'", "d.error==='authentication_required'||d.error==='Non authentifié'||d.error==='Compte introuvable'")
  .replace('<div id="compteConnecte" style="display:none">', '<div id="compteConnecte" style="display:none"><p><a id="crPreviewDelete" style="color:var(--accent)" href="./compte#suppression" hidden>Supprimer mon compte de test</a></p>')
  .replace(/(function updateCompteUI\(\)\{)/, '$1\n  document.getElementById("crPreviewDelete").hidden = !/^[a-f0-9]{64}$/.test(localStorage.getItem(CR_TOKEN_KEY) || "");')
  .replace("    var mdpConfirm=document.getElementById('compteMdpConfirm').value;", "    if(!email.toLowerCase().endsWith('@carburantradar.invalid')){location.href='./compte#inscription';return;}\n    var mdpConfirm=document.getElementById('compteMdpConfirm').value;")
  .replace("localStorage.setItem(CR_EMAIL_KEY,email);", "localStorage.setItem(CR_EMAIL_KEY,email.trim().toLowerCase());")
  .replace("localStorage.setItem(CR_EMAIL_KEY,email);", "localStorage.setItem(CR_EMAIL_KEY,email.trim().toLowerCase());")
  .replace(/<title>/, '<title>Préproduction · ')
  .replace('</head>', '<script src="./compte-errors.js"></script><script>window.CR_PLUS_PREVIEW=true;\nwindow.addEventListener("load",function(){var url=new URL(location.href);if(url.searchParams.get("compte")==="connexion"){url.searchParams.delete("compte");history.replaceState(null,"",url);onboardingOuvrirCompte("login");}});</script></head>'));
const manifest = JSON.parse(await readFile(resolve(root, 'manifest.json'), 'utf8'));
Object.assign(manifest, {name: 'CarburantRadar Plus · Préproduction', short_name: 'CR Test', start_url: './france/'});
await writeFile(resolve(out, 'manifest.json'), JSON.stringify(manifest));
