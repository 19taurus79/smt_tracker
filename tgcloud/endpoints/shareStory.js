import { api, EndpointError, InputFile } from 'sdk';
import { requireAuth } from '../lib/auth.js';
import { APP_URL } from '../lib/constants.js';
import { withErrorGuard } from '../lib/errorService.js';

export default withErrorGuard('shareStory', async function shareStory(input, ctx) {
  const user = requireAuth(ctx);
  const targetChatId = Number(user.id);
  const {
    photoBase64,
    caption,
    workoutNumber = 1,
    language = 'uk',
  } = input || {};

  if (!photoBase64 || typeof photoBase64 !== 'string') {
    throw new EndpointError('photoBase64 is required', { code: 'INVALID_INPUT' });
  }

  const base64Data = photoBase64.replace(/^data:image\/\w+;base64,/, '');
  const binaryStr = atob(base64Data);
  const bytes = new Uint8Array(binaryStr.length);
  for (let i = 0; i < binaryStr.length; i++) {
    bytes[i] = binaryStr.charCodeAt(i);
  }

  const isUk = language === 'uk';
  const cleanCaption =
    caption ||
    (isUk
      ? `📸 <b>Ваша картка для Instagram Stories готова!</b>\n\n` +
        `🏋️‍♂️ <i>Тренування #${workoutNumber}</i>\n\n` +
        `📌 <b>Як опублікувати за 5 секунд:</b>\n` +
        `1️⃣ Натисніть на це фото, щоб відкрити на весь екран\n` +
        `2️⃣ Натисніть <b>⋮</b> → <b>«Поділитися»</b> → <b>Instagram Stories</b>`
      : `📸 <b>Ваша карточка для Instagram Stories готова!</b>\n\n` +
        `🏋️‍♂️ <i>Тренировка #${workoutNumber}</i>\n\n` +
        `📌 <b>Как опубликовать за 5 секунд:</b>\n` +
        `1️⃣ Нажмите на это фото, чтобы открыть на весь экран\n` +
        `2️⃣ Нажмите <b>⋮</b> → <b>«Поделиться»</b> → <b>Instagram Stories</b>`);

  const photoFile = new InputFile(bytes, `smt_story_${workoutNumber}_${Date.now()}.png`, {
    type: 'image/png',
  });

  const sent = await api.sendPhoto({
    chat_id: targetChatId,
    photo: photoFile,
    caption: cleanCaption,
    parse_mode: 'HTML',
    reply_markup: {
      inline_keyboard: [
        [
          {
            text: isUk ? '⚡️ Повернутися до трекера' : '⚡️ Вернуться в трекер',
            web_app: { url: APP_URL },
          },
        ],
      ],
    },
  });

  return {
    ok: true,
    messageId: sent?.message_id || null,
    chatId: sent?.chat?.id || targetChatId,
  };
});
