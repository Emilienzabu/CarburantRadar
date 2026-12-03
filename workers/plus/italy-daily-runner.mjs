import {prepareItalianDaily,expectedItalianSourceDay} from './src/italy-daily-node.mjs';
import {runDailyItalyImport} from './src/italy-import.mjs';
const day=new Date().toISOString().slice(0,10);
const mode=process.argv[2]||'--check-fixture';
if(mode==='--check-fixture'){
  const files=process.argv.slice(3);
  if(files.length!==2)throw new Error('Two local fixture CSV files required');
  const {manifest}=await prepareItalianDaily({day,files,minStations:1});
  console.log(JSON.stringify({mode:'fixture-check',count:manifest.count}));
}else if(mode==='--approved-daily'){
  // This mode is disabled by default. It is intended for a separately
  // approved daily public price task, never for account/notification data.
  if(process.env.CR_ITALY_REFRESH_APPROVED!=='1')throw new Error('Daily refresh not approved');
  const origin=new URL(process.env.ITALY_REFRESH_ORIGIN||'');
  const secret=process.env.ITALY_REFRESH_SECRET;
  if(origin.protocol!=='https:'||origin.pathname!=='/'||origin.search||origin.hash||origin.username||origin.password||
      !/^carburant-italie-refresh\.[a-z0-9-]+\.workers\.dev$/.test(origin.hostname)||! /^[0-9a-f]{64}$/.test(secret||''))throw new Error('Dedicated refresh endpoint required');
  const sourceDay=expectedItalianSourceDay();
  const {rows}=await prepareItalianDaily({day:sourceDay});
  const call=async(path,body)=>{
    const response=await fetch(new URL(path,origin),{method:'POST',redirect:'manual',signal:AbortSignal.timeout(20000),
      headers:{'Content-Type':'application/json',Authorization:'Bearer '+secret},body:JSON.stringify(body)});
    if(!response.ok)throw new Error('Private refresh rejected: '+response.status);
    return response.json();
  };
  const client={begin:data=>call('/begin',data),append:data=>call('/append',data),publish:run=>call('/publish',{run})};
  // Schema initialization is an explicit, separate operator step.
  const result=await runDailyItalyImport(rows,client,day,sourceDay);
  console.log(JSON.stringify({published:result.published===true,alreadyPublished:result.alreadyPublished===true,count:rows.length,sourceDay}));
}else throw new Error('Unknown refresh mode');
