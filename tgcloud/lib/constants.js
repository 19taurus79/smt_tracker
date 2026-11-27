export const COACH_CHAT_ID_NUM = Number(
  (typeof process !== 'undefined' && process.env?.COACH_CHAT_ID) || 548019148
);

export const COACH_CHAT_ID_STR = String(COACH_CHAT_ID_NUM);

export const MASTER_COACH_USERNAME = (
  (typeof process !== 'undefined' && process.env?.COACH_USERNAME) || 'onyshchenkosergey'
)
  .replace(/^@/, '')
  .toLowerCase();

export const APP_URL =
  (typeof process !== 'undefined' && process.env?.APP_URL) || 'https://app8814128552.tgcloud.ai';

const rawChannel =
  (typeof process !== 'undefined' && process.env?.TELEGRAM_CHALLENGE_CHANNEL_ID) || '@athletic_league';

export const CHANNEL_ID =
  rawChannel.startsWith('@') || rawChannel.startsWith('-') ? rawChannel : `@${rawChannel}`;

export const BOT_USERNAME = (
  (typeof process !== 'undefined' && process.env?.TELEGRAM_BOT_USERNAME) || 'athletic_smt_bot'
).replace(/^@/, '');
