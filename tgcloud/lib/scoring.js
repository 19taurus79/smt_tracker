export function getTierKey(score) {
  const s = Number(score) || 0;
  if (s >= 90) return 'titan';
  if (s >= 80) return 'power_master';
  if (s >= 70) return 'iron_pro';
  return 'active';
}

export function getTierLabel(score) {
  const s = Number(score) || 0;
  if (s >= 90) return 'ТИТАН СИЛИ ⚡';
  if (s >= 80) return 'Майстер Потужності 💥';
  if (s >= 70) return 'Залізний Профі 🦾';
  return 'Активний Атлет 🏋️‍♂️';
}
