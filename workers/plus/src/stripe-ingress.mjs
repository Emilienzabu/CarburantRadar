import {forwardPlus} from './proxy.mjs';

export default {
  fetch(request, env) {
    if (new URL(request.url).pathname !== '/plus/stripe/webhook') {
      return new Response(null, {status: 404, headers: {'Cache-Control': 'no-store'}});
    }
    return forwardPlus(request, env, {});
  },
};
