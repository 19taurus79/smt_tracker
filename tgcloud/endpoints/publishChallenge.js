import { api, EndpointError } from 'sdk';
import { requireAuth } from '../lib/auth.js';
import { APP_URL, BOT_USERNAME, CHANNEL_ID } from '../lib/constants.js';
import { escapeHtml } from '../lib/html.js';
import { withErrorGuard } from '../lib/errorService.js';

function resolveTierTitle(scoreObj) {
  if (!scoreObj) return 'Активний Атлет';
  if (scoreObj.tierLabel && scoreObj.tierLabel !== 'undefined') {
    return escapeHtml(scoreObj.tierLabel);
  }
  const key = scoreObj.tierKey || scoreObj.tier;
  switch (key) {
    case 'titan':
      return 'ТИТАН СИЛИ ⚡';
    case 'iron_pro':
      return 'Залізний Профі 🦾';
    case 'power_master':
      return 'Майстер Потужності 💥';
    case 'active':
    default:
      return 'Активний Атлет 🏋️';
  }
}

export default withErrorGuard('publishChallenge', async function publishChallenge(input, ctx) {
  const user = requireAuth(ctx);
  const {
    workoutNumber = 1,
    microcycle = 1,
    durationSeconds = 0,
    tonnageKg = 0,
    powerKgPerMin = 0,
    athleticScore,
    athleteName = '',
    athleteUsername = '',
    notes = '',
    isPrep = false,
    prepSessionNumber = 1,
    targetRestSeconds = 30,
    completedSetsCount,
    totalSetsCount,
    isFinalGraduation = false,
    suggestedWeightsSummary = '',
  } = input || {};

  const effectiveName = athleteName || user.first_name || 'Атлет SMT';
  const effectiveUsername = athleteUsername || user.username || '';
  const athleteDisplay = effectiveUsername
    ? `@${escapeHtml(effectiveUsername.replace(/^@/, ''))}`
    : escapeHtml(effectiveName);

  const cleanDuration = Number(durationSeconds) || 0;
  const minutes = Math.floor(cleanDuration / 60);
  const seconds = cleanDuration % 60;
  const timeFormatted = `${minutes}:${seconds < 10 ? '0' : ''}${seconds}`;

  let lines = [];

  if (isPrep && (isFinalGraduation || prepSessionNumber === 6)) {
    lines = [
      `🎓 <b>ВИПУСКНИК АДАПТАЦІЇ! ГОТОВИЙ ДО СМТ-1</b>`,
      ``,
      `👤 <b>Атлет:</b> ${athleteDisplay}`,
      `🏆 <b>Результат:</b> Всі 6 вводних тренувань успішно пройдено!`,
      `⏱ <b>Паузи відпочинку:</b> 30 секунд підкорено`,
      `📦 <b>Тоннаж фінальної сесії:</b> ${Math.round(tonnageKg).toLocaleString()} кг`,
    ];
    if (suggestedWeightsSummary) {
      lines.push(`⚖️ <b>Стартові ваги СМТ-1:</b> ${escapeHtml(suggestedWeightsSummary)}`);
    }
    lines.push(
      ``,
      `💡 <i>Серце, судини та зв'язки повністю адаптовані до екстремальної щільності. Атлет офіційно розпочинає 12-тижневий цикл СМТ-1!</i>`
    );
  } else if (isPrep) {
    lines = [
      `🌱 <b>АДАПТАЦІЯ ДО СМТ-1 | КРОК #${prepSessionNumber}/6</b>`,
      ``,
      `👤 <b>Атлет:</b> ${athleteDisplay}`,
      `📅 <b>Вводне тренування:</b> #${prepSessionNumber} із 6`,
      `⏱ <b>Час роботи:</b> ${timeFormatted}`,
      `⏳ <b>Цільовий відпочинок:</b> ${targetRestSeconds}с (витримано!)`,
      `📦 <b>Тоннаж сесії:</b> ${Math.round(tonnageKg).toLocaleString()} кг`,
    ];
    if (completedSetsCount && totalSetsCount) {
      lines.push(`✅ <b>Закрито підходів:</b> ${completedSetsCount}/${totalSetsCount}`);
    }
    lines.push(
      ``,
      `💡 <i>Підготовка серцево-судинної системи та зв'язок перед стартом 12-тижневої програми.</i>`
    );
  } else {
    const tierTitle = resolveTierTitle(athleticScore);
    const scoreVal =
      typeof athleticScore === 'object' ? athleticScore.score : Number(athleticScore) || 70;
    const scoreDisplay = athleticScore
      ? `🏆 <b>ІНДЕКС АТЛЕТИЧНОСТІ:</b> ${scoreVal} / 100 [<b>${tierTitle}</b>]`
      : `⚡️ <b>Щільність:</b> ${Math.round(powerKgPerMin)} кг/хв`;

    lines = [
      `🔥 <b>НОВИЙ РЕЗУЛЬТАТ У SMT CHALLENGE!</b>`,
      ``,
      `👤 <b>Атлет:</b> ${athleteDisplay}`,
      `🏋️‍♂️ <b>Програма:</b> СМТ-1 (High-Density Training)`,
      `📅 <b>Тренування:</b> #${workoutNumber} (МКЦ-${microcycle})`,
      `⏱ <b>Час:</b> ${timeFormatted} (відпочинок суворо 30с)`,
      `📦 <b>Тоннаж:</b> ${Math.round(tonnageKg).toLocaleString()} кг`,
      `⚡️ <b>Щільність роботи:</b> ${Math.round(powerKgPerMin)} кг/хв`,
      ``,
      scoreDisplay,
    ];
  }

  if (notes) {
    lines.push(``, `💬 <i>"${escapeHtml(notes)}"</i>`);
  }

  lines.push(
    ``,
    `━━━━━━━━━━━━━━━━━━`,
    `🚀 <i>Приєднуйся до челенджу та забирай трекер:</i> @${escapeHtml(BOT_USERNAME)}`
  );

  try {
    const res = await api.sendMessage({
      chat_id: CHANNEL_ID,
      text: lines.join('\n'),
      parse_mode: 'HTML',
      reply_markup: {
        inline_keyboard: [
          [
            {
              text: '⚡️ Відкрити SMT-1 Трекер',
              web_app: { url: APP_URL },
            },
          ],
        ],
      },
    });

    return {
      ok: true,
      published: true,
      messageId: res?.message_id,
      channel: CHANNEL_ID,
    };
  } catch (err) {
    throw new EndpointError(`Failed to publish to channel: ${err?.message || String(err)}`, {
      code: 'CHANNEL_PUBLISH_FAILED',
    });
  }
});
