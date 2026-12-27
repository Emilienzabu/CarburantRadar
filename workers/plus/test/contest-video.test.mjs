import {test} from 'node:test';
import assert from 'node:assert/strict';
import {contestVideo} from '../src/contest-video.mjs';
for (const status of [401,503,200]) for(const delivery of ['pending','review','sent']){
  test('accès vidéo '+status+' livraison '+delivery,async()=>{
    let calls=0;
    const r=await contestVideo(new Request('https://test',{headers:{authorization:'Bearer test'}}),{
      CONTEST_VIDEO:{fetch:async()=>new Response(null,{status})},
      PLUS:{fetch:async u=>{
        calls++;
        return Response.json(u.endsWith('status')?{opensAt:1,closesAt:2}:
          {canDraw:true,entries:['private'],winner:{delivery,name:'Test',instagram:'private'}});
      }}
    });
    const data=await r.json();
    assert.equal(r.status,status);
    if(status!==200)assert.equal(calls,0);
    assert.equal(data.name,status===200&&delivery==='sent'?'Test':undefined);
    assert.ok(!JSON.stringify(data).includes('private'));
  });
}
