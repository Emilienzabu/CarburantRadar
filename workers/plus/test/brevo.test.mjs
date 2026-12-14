import {test} from 'node:test';
import assert from 'node:assert/strict';
import {sendBrevo, messageFor, safeBrevoError, compensationGiftMessage} from '../src/brevo.mjs';
import verificationMail from '../src/verification-mail.mjs';
import {readFile} from 'node:fs/promises';
import {allowedTestRecipient} from '../src/brevo.mjs';

test('la configuration de préproduction autorise exactement les deux boîtes de recette', async () => {
  const {vars} = JSON.parse(await readFile(new URL('../wrangler.preprod.jsonc', import.meta.url), 'utf8'));
  for (const email of ['contact@carburantradar.fr', 'carburantradar@gmail.com']) {
    assert.equal(allowedTestRecipient(vars, email), true);
  }
  for (const email of ['carburantradar+test@gmail.com', 'someone@gmail.com', 'carburantradar@gmail.com.example.test']) {
    assert.equal(allowedTestRecipient(vars, email), false);
  }
});

test('le diagnostic conserve le statut et le code sans recopier le texte du fournisseur', () => {
  const error = safeBrevoError(401, {code: 'unauthorized', message: 'Unrecognized IP address 192.0.2.8'});
  assert.deepEqual(error, {stage: 'response', httpStatus: 401, code: 'unauthorized', message: 'Adresse IP refusée par Brevo'});
  const unknown = safeBrevoError(403, {code: 'credential-value', message: 'https://example.test/#reset=secret-value'});
  assert.equal(unknown.httpStatus, 403);
  assert.doesNotMatch(JSON.stringify(unknown), /secret|credential|example/);
});

test('Brevo refuse les adresses hors liste avant tout appel réseau', async () => {
  const never = () => assert.fail('unexpected network call');
  await assert.rejects(sendBrevo({BREVO_API_KEY: 'fixture'}, 'contact@carburantradar.fr', 'verified', null, never));
  await assert.rejects(sendBrevo({BREVO_API_KEY: 'fixture', BREVO_TEST_RECIPIENTS: 'contact@carburantradar.fr'},
    'contact@carburantradar.fr.example.test', 'verified', null, never));
});

test('les trois liens restent dans le fragment de la préproduction et les reçus ne contiennent aucun jeton', async () => {
  const email = 'contact@carburantradar.fr';
  const code = 'a'.repeat(48);
  const env = {BREVO_API_KEY: 'fixture', BREVO_TEST_RECIPIENTS: email};
  for (const kind of ['verify', 'reset', 'delete']) {
    await sendBrevo(env, email, kind, code, async (url, options) => {
      assert.equal(url, 'https://api.brevo.com/v3/smtp/email');
      assert.equal(options.headers['api-key'], 'fixture');
      assert.equal(options.redirect, 'manual');
      const mail = JSON.parse(options.body);
      assert.deepEqual(mail.to, [{email}]);
      assert.match(mail.htmlContent, /lang="fr"/);
      const link = new URL(mail.htmlContent.match(/href="([^"]+)"/)[1]);
      assert.equal(link.search, '');
      assert.equal(link.hash, '#' + kind + '=' + code);
      assert.equal(link.hostname, 'carburant-plus-preprod.emilienzabukovec09.workers.dev');
      assert.ok(mail.textContent.includes(link.href));
      return new Response('{}', {status: 201});
    });
  }
  for (const kind of ['verified', 'reset-done', 'deleted']) {
    assert.doesNotMatch(messageFor(email, kind, code).htmlContent, /href=|a{48}/);
  }
  await assert.rejects(sendBrevo(env, email, 'verify', code, async () => new Response('{}', {status: 429})));
  let requests = 0;
  await assert.rejects(sendBrevo(env, email, 'verify', code, async () => {
    requests++;
    return new Response(null, {status: 302, headers: {Location: 'https://example.test/'}});
  }));
  assert.equal(requests, 1);
});

test('la liaison privée Brevo valide le mode et les messages avant tout envoi', async t => {
  const email = 'owner@example.invalid';
  const code = 'a'.repeat(48);
  const env = {ACCOUNT_MAIL_LIVE: '1', BREVO_API_KEY: 'synthetic-only'};
  const messages = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, 'https://api.brevo.com/v3/smtp/email');
    assert.equal(options.redirect, 'manual');
    messages.push(JSON.parse(options.body));
    return new Response('{}', {status: 201});
  });
  const call = (data, config = env, url = 'https://mail.internal/send') => verificationMail.fetch(
    new Request(url, {method: 'POST', body: JSON.stringify({email, code, ...data})}), config);
  assert.equal((await call({kind: 'verify'}, env, 'https://carburantradar.fr/send')).status, 404);
  assert.equal((await call({kind: 'verify'}, {...env, ACCOUNT_MAIL_LIVE: '0'})).status, 503);
  assert.equal((await call({kind: 'verify', email: 'invalid'})).status, 503);
  assert.equal((await call({kind: 'verify', code: 'invalid'})).status, 503);
  assert.equal((await call({kind: 'toString'})).status, 503);
  assert.equal(messages.length, 0);
  for (const kind of ['verify', 'reset', 'delete']) {
    assert.equal((await call({kind})).status, 204);
    const mail = messages.at(-1);
    assert.deepEqual(mail.to, [{email}]);
    assert.match(mail.htmlContent, new RegExp('https://carburantradar\\.fr/france/compte\\.html#' + kind + '=' + code));
    assert.doesNotMatch(mail.htmlContent, /préproduction|workers\.dev/i);
    assert.deepEqual(mail.tags, ['carburantradar-account']);
  }
  assert.equal((await call({kind: 'deleted'})).status, 204);
  const receipt = messages.at(-1);
  assert.doesNotMatch(receipt.htmlContent, /href=|a{48}|préproduction/i);
});

test('le contrôle Brevo vérifie uniquement l’expéditeur actif en lecture', async t => {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push(url);
    assert.equal(url, 'https://api.brevo.com/v3/senders');
    assert.equal(options.headers['api-key'], 'synthetic-only');
    assert.equal(options.redirect, 'manual');
    return Response.json({senders: [{email: 'contact@carburantradar.fr', active: true}]});
  });
  const result = await verificationMail.fetch(new Request('https://mail.internal/check'),
    {BREVO_API_KEY: 'synthetic-only'});
  assert.equal(result.status, 200);
  assert.deepEqual(await result.json(), {provider: 200, senderVerified: true, live: false});
  assert.equal(calls.length, 1);
});

test('le mail cadeau propose deux liens directs et refuse les codes mal formés', () => {
  const code = 'ABCD-1234-EF56-7890-ABCD-EF12';
  const gift = compensationGiftMessage('fixture@example.invalid', code);
  assert.ok(gift.htmlContent.includes('/france/#cadeau=' + code));
  assert.ok(gift.htmlContent.includes('/france/#copier-cadeau=' + code));
  assert.ok(gift.textContent.includes(code));
  assert.throws(() => compensationGiftMessage('fixture@example.invalid', '<script>'));
});
