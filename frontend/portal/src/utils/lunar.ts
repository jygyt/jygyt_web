import { Solar } from 'lunar-javascript';

const WEEKDAYS = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];

export function formatClockDate(now: Date, showLunar: boolean): string {
  const month = now.getMonth() + 1;
  const day = now.getDate();
  const weekday = WEEKDAYS[now.getDay()];
  if (!showLunar) {
    return `${month}月${day}日 ${weekday}`;
  }
  try {
    const lunar = Solar.fromDate(now).getLunar();
    return `${month}月${day}日 ${weekday} ${lunar.getMonthInChinese()}月${lunar.getDayInChinese()}`;
  } catch {
    return `${month}月${day}日 ${weekday}`;
  }
}

export function formatClockTime(now: Date, is24Hour: boolean, showSeconds: boolean): string {
  let hours = now.getHours();
  if (!is24Hour) {
    hours = hours % 12 || 12;
  }
  const hh = String(hours).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  if (!showSeconds) {
    return `${hh}:${mm}`;
  }
  const ss = String(now.getSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}
