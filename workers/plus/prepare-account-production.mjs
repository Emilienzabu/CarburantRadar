import {copyFile, mkdir, readFile, writeFile} from 'node:fs/promises';

const preview = new URL('./preview/', import.meta.url);
const output = new URL('./.account-production-assets/', import.meta.url);
const proxy = 'https://carburant-proxy.emilienzabukovec09.workers.dev';
const source = await readFile(new URL('migration-account.html', preview), 'utf8');
const policy = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src " + proxy +
  "; base-uri 'none'; form-action 'none'";
const html = source
  .replace('<html lang="fr">', '<html lang="fr" data-account-proxy="' + proxy + '">')
  .replace('<title>', '<meta http-equiv="Content-Security-Policy" content="' + policy + '">\n  <title>');

for (const country of ['france', 'espagne', 'italie']) {
  const directory = new URL(country + '/', output);
  await mkdir(directory, {recursive: true});
  await writeFile(new URL('compte.html', directory), html);
  for (const asset of ['migration-locales.js', 'migration-account.js', 'compte-preprod.css']) {
    await copyFile(new URL(asset, preview), new URL(asset, directory));
  }
}
