import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from 'node:test';
import {runInNewContext} from 'node:vm';

const html = await readFile(new URL('../../../france/index.html', import.meta.url), 'utf8');
const sources = [
  html.slice(html.indexOf('function stationsAnalyseZone('), html.indexOf('function afficherResultatStation(')),
  html.slice(html.indexOf('function chargerSerieZone('), html.indexOf('function afficherResultatZone(')),
].join('\n');

test('Analyse publique trace les premières et dernières dates et pagine des moyennes journalières', async () => {
  const requests = [];
  let drawn;
  const context = {
    URL, URLSearchParams, Date, analyseReqId: 1, pkHist: {E10:'price_e10'},
    PROXY:'https://fixture.invalid/proxy', ANALYSE_BASE:'https://fixture.invalid/history', STATION_ZONE_RAYON_KM:5,
    afficherResultatZone(dates, prices) { drawn = {dates, prices}; },
    afficherResultatStation(dates, prices, average, period, ranking) { drawn = {dates, prices, average, ranking}; },
    document:{getElementById() { assert.fail('L’analyse ne doit pas échouer'); }},
    async fetch(input) {
      const url = new URL(input);
      if (url.pathname === '/proxy') return Response.json({results:[{id:75001001},{id:75001002}]});
      requests.push(url.searchParams);
      const group = url.searchParams.get('group_by');
      assert.ok(group, 'Le fournisseur doit agréger avant de paginer');
      const where = url.searchParams.get('where');
      assert.match(where, /price_e10 > 0$/);
      if (group === 'id') return Response.json({results:[{id:75001002,price:1.55},{id:75001001,price:1.62}]});
      const since = where.match(/update >= "(\d{4}-\d{2}-\d{2})"/)[1];
      const offset = Number(url.searchParams.get('offset'));
      const dates = [];
      for (let d = new Date(since + 'T00:00:00Z'); d <= new Date(); d.setUTCDate(d.getUTCDate()+1)) {
        dates.push({date:d.toISOString().slice(0,10),price:1.62});
      }
      return Response.json({results:dates.slice(offset, offset+100)});
    },
  };
  runInNewContext(sources, context);
  for (const period of [7,30,90,365]) {
    const start = requests.length;
    await context.chargerSerieZone(48.85, 2.35, 5, period, 'E10', 1);
    assert.equal(drawn.dates.length, period);
    assert.equal(drawn.prices[0], 1.62);
    assert.equal(drawn.prices.at(-1), 1.62);
    assert.equal(requests.length - start, Math.ceil(period / 100));
  }
  await context.chargerSerieStation({id:'75001001',lat:48.85,lon:2.35},365,'E10',1);
  assert.equal(drawn.prices[0], 1.62);
  assert.equal(drawn.average[0], 1.62);
  assert.equal(drawn.ranking.rang, 2);
});
