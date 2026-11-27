import { EndpointError } from 'sdk';
import { requireAuth } from '../lib/auth.js';
import { reportAppError } from '../lib/errorService.js';

export default async function reportErrorEndpoint(input, ctx) {
  // Valid Telegram user verified by gateway; non-recursive implementation!
  let user = null;
  try {
    user = requireAuth(ctx);
  } catch (err) {
    if (err instanceof EndpointError) throw err;
    user = ctx?.initData?.user || null;
  }

  const {
    source = 'client_ui',
    severity = 'error',
    code = 'CLIENT_ERROR',
    message = 'Unknown client error',
    stack = '',
    route = '',
    endpoint = '',
    appVersion = '',
    context = null,
    forceNotify = false,
  } = input || {};

  const result = await reportAppError({
    source,
    severity,
    code,
    message,
    stack,
    route,
    endpoint,
    user,
    context,
    appVersion,
    forceNotify: Boolean(forceNotify),
  });

  return { ok: true, ...result };
}
