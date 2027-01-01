import {miles} from './fuel.mjs?v=2';

export const gps=()=>new Promise((resolve,reject)=>{
  const fail=()=>reject(Error('Location unavailable. Enter a town or postcode instead.'));
  if(!navigator.geolocation)return fail();
  navigator.geolocation.getCurrentPosition(({coords})=>resolve({lat:coords.latitude,lon:coords.longitude}),fail,{timeout:10000});
});

let nextSearch=0;
const cache=new Map();
export async function locate(address){
  const key=address.trim().toLowerCase();
  if(!key) return gps();
  if(cache.has(key)) return cache.get(key);
  // Only on explicit submit. Space out Nominatim requests.
  const slot=Math.max(Date.now(),nextSearch);
  nextSearch=slot+1100;
  await new Promise(resolve=>setTimeout(resolve,slot-Date.now()));
  const url=new URL('https://nominatim.openstreetmap.org/search');
  url.search=new URLSearchParams({q:key,format:'jsonv2',countrycodes:'gb',limit:1});
  const response=await fetch(url,{signal:AbortSignal.timeout(12000)});
  if(!response.ok)throw Error('Address search unavailable. Try again later.');
  const [place]=await response.json();
  if(!place)throw Error('No UK location found. Try a postcode or town.');
  const point={lat:Number(place.lat),lon:Number(place.lon),label:place.display_name};
  cache.set(key,point);
  return point;
}

export async function route(start,end){
  const coords=[start,end].map(p=>p.lon.toFixed(5)+','+p.lat.toFixed(5)).join(';');
  for(const base of ['https://router.project-osrm.org/route/v1/driving/','https://routing.openstreetmap.de/routed-car/route/v1/driving/']){
    try{
      const response=await fetch(base+coords+'?overview=simplified&geometries=geojson',{signal:AbortSignal.timeout(12000)});
      if(!response.ok)continue;
      const path=(await response.json()).routes[0];
      if(path.distance>0)return {length:path.distance/1609.344,points:path.geometry.coordinates.map(([lon,lat])=>({lon,lat}))};
    }catch{}
  }
  throw Error('Could not find a driving route. Check the two locations or try again later.');
}

// Shortest distance to each segment of the road, in miles. This is not a driving detour.
export function along(stations,points,width){
  const matches=new Map();
  for(let i=1;i<points.length;i++){
    const a=points[i-1],b=points[i], scale=Math.cos(a.lat*Math.PI/180);
    const dx=(b.lon-a.lon)*scale,dy=b.lat-a.lat;
    const south=Math.min(a.lat,b.lat)-width/68,north=Math.max(a.lat,b.lat)+width/68;
    const west=Math.min(a.lon,b.lon)-width/32,east=Math.max(a.lon,b.lon)+width/32;
    for(const s of stations){
      if(s.lat<south||s.lat>north||s.lon<west||s.lon>east)continue;
      const t=Math.max(0,Math.min(1,((s.lon-a.lon)*scale*dx+(s.lat-a.lat)*dy)/(dx*dx+dy*dy||1)));
      const d=miles(s,{lat:a.lat+t*dy,lon:a.lon+t*(b.lon-a.lon)});
      if(d<=width && d<(matches.get(s)??Infinity))matches.set(s,d);
    }
  }
  return matches;
}
