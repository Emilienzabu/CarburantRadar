import test from 'node:test';
import assert from 'node:assert/strict';
import {horloge} from './horloge.mjs';

test('Deux créneaux, date source conservée et aucun envoi périmé', async () => {
  const appels = [];
  for (const heure of [6, 16, 20]) {
    const scheduledTime = Date.UTC(2026, 11, 22, heure, 40);
    for (const retard of [100, 3600000]) {
      await horloge({cron:'40 '+heure+' * * *', scheduledTime}, (url, body) => {
        assert.equal(url, '/actions/workflows/video-du-jour.yml/dispatches');
        assert.equal(body.ref, 'main');
        assert.equal(body.inputs.horloge, new Date(scheduledTime).toISOString());
        appels.push(body.inputs.creneau);
      }, scheduledTime + retard);
    }
  }
  assert.deepEqual(appels, ['matin','soir']);
});
