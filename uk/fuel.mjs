// Feed values are pence per litre. Keep tenths of a penny as integers.
export const fuels = {E10:'Unleaded (E10)', E5:'Super unleaded (E5)', B7S:'Diesel (B7)', B7P:'Premium diesel'};
export const price = ticks => (ticks / 10).toFixed(1) + 'p/L';
export function difference(low, high, litres=50) {
  return '£' + (Math.round((high-low)*litres/10)/100).toFixed(2);
}
export const source = 'https://raw.githubusercontent.com/matthewgall/fuelfinder-archive/main/data.csv';

function* rows(csv) {
  let row=[], value='', quoted=false;
  for(let i=0;i<csv.length;i++){
    const c=csv[i];
    if(c==='"'){
      if(quoted && csv[i+1]==='"'){ value+='"'; i++; }
      else quoted=!quoted;
    } else if(!quoted && (c===',' || c==='\n')){
      row.push(value.trim()); value='';
      if(c==='\n'){ yield row; row=[]; }
    } else value+=c;
  }
  if(quoted) throw Error('Incomplete file');
  if(row.length) yield [...row,value.trim()];
}

export function parse(csv) {
  const stream=rows(csv), header=stream.next().value;
  const columns=new Map(header.map((key,i)=>[key.replace(/^forecourts\./,''),i]));
  const stations=[], ids=new Set();
  let latest=0;
  for(const row of stream){
    const read=key=>row[columns.get(key)]||'';
    const loc=key=>read('location.'+key);
    const id=read('node_id'), lat=Number(loc('latitude')), lon=Number(loc('longitude'));
    if(!id || ids.has(id) || row.length!==header.length ||
       [read('temporary_closure'),read('permanent_closure')].some(x=>/^(true|1|yes)$/i.test(x)) ||
       !loc('longitude') || !(lat>=49 && lat<=61 && lon>=-9 && lon<=2)) continue;
    const prices={};
    for(const code of Object.keys(fuels)){
      const ticks=Math.round(Number(read('fuel_price.'+code))*10);
      const time=Date.parse(read('price_change_effective_timestamp.'+code).split(' (')[0]);
      if(!(ticks>=500 && ticks<=4000 && time>0 && time<=Date.now()+60000)) continue;
      prices[code]={ticks,time};
      latest=Math.max(latest,time);
    }
    if(!Object.keys(prices).length) continue;
    ids.add(id);
    const name=read('trading_name')||read('brand_name')||'Petrol station';
    const address=['address_line_1','address_line_2','city','county','postcode'].map(loc).filter(Boolean).join(', ');
    stations.push({id,postcode:loc('postcode'),allDay:read('amenities.twenty_four_hour_fuel')==='true',name,address,lat,lon,prices,search:normal([name,read('brand_name'),address].join(' '))});
  }
  return {stations,latest};
}
export const normal=s=>s.toLowerCase().replace(/\s+/g,'');
export function miles(a,b){
  const r=Math.PI/180;
  const h=Math.sin((a.lat-b.lat)*r/2)**2+Math.cos(a.lat*r)*Math.cos(b.lat*r)*Math.sin((a.lon-b.lon)*r/2)**2;
  return 7918*Math.asin(Math.sqrt(h));
}
