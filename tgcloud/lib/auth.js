import { EndpointError } from 'sdk';
import { COACH_CHAT_ID_NUM, MASTER_COACH_USERNAME } from './constants.js';

export function isCoachUser(user) {
  if (!user) return false;
  const uid = Number(user.id);
  const uname = String(user.username || '')
    .replace(/^@/, '')
    .trim()
    .toLowerCase();
  return uid === COACH_CHAT_ID_NUM || (Boolean(uname) && uname === MASTER_COACH_USERNAME);
}

export function requireAuth(ctx) {
  const user = ctx?.initData?.user;
  if (!user || !user.id) {
    throw new EndpointError('Unauthorized: valid Telegram initData required', {
      code: 'UNAUTHORIZED',
    });
  }
  return user;
}

export function requireCoach(ctx) {
  const user = requireAuth(ctx);
  if (!isCoachUser(user)) {
    throw new EndpointError('Forbidden: Coach/Admin access required', {
      code: 'FORBIDDEN',
    });
  }
  return user;
}
