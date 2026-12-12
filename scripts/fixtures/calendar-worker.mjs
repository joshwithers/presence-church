// Local regression harness only. The deployed entry point always uses the real clock.
import { serve } from '../../worker/index.mjs';

export default {
  fetch(request, env) {
    return serve(request, env, new Date(request.headers.get('X-Test-Now')));
  },
};
