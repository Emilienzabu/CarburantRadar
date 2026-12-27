// Service vidéo seulement. Ne jamais transmettre les inscriptions au générateur.
export async function contestVideo(request, env) {
  const reply = (data,status=200) => Response.json(data,{status,headers:{'Cache-Control':'private, no-store'}});
  const auth = request.headers.get('Authorization');
  if (request.method !== 'GET' || !/^Bearer [^\s]+$/.test(auth || '')) return reply({},401);
  try {
    const guard = await env.CONTEST_VIDEO.fetch('https://video.internal/api/stats/editorial', {
      headers:{Authorization:auth},redirect:'manual'
    });
    await guard.body?.cancel();
    if (guard.status !== 200) return reply({},guard.status===401 ? 401 : 503);
    const read = async action => {
      const r = await env.PLUS.fetch('https://plus.internal/contest/'+action, {
        method:'POST', headers:{authorization:'Bearer '+env.PLUS_ADMIN_TOKEN,'Content-Type':'application/json'},
        body:'{}',redirect:'manual'
      });
      if(!r.ok) throw Error();
      return r.json();
    };
    const {opensAt,closesAt} = await read('status');
    if(!Number.isSafeInteger(opensAt) || !Number.isSafeInteger(closesAt) || Date.now()<closesAt) return reply({});
    const {winner,canDraw} = await read('admin');
    if(!canDraw || !winner || winner.delivery!=='sent') return reply({opensAt,closesAt,ready:false});
    if((await read('status')).opensAt!==opensAt) return reply({},409);
    return reply({opensAt,closesAt,ready:true,name:winner.name});
  } catch { return reply({},503); }
}
