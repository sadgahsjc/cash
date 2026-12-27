export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function check(condition, message = 'Некорректные данные.', status = 400) {
  if (!condition) throw new ApiError(status, message);
}

export function text(value, max, label) {
  check(typeof value === 'string' && value.trim() && [...value.trim()].length <= max && !value.includes('\0'),
    `${label}: укажите от 1 до ${max} символов.`);
  return value.trim();
}

export function nickname(value) {
  const nick = text(value, 24, 'Ник').normalize('NFC');
  check(/^[\p{Script=Latin}\p{Script=Cyrillic}0-9_]{3,24}$/u.test(nick) && /^[\p{L}0-9_]+$/u.test(nick),
    'Ник: от 3 до 24 символов, латиница, кириллица, цифры и знак подчёркивания.');
  return nick;
}

export function idOf(value) {
  check(Number.isSafeInteger(value) && value > 0, 'Некорректный идентификатор.');
  return value;
}

function validDate(value) {
  if (typeof value !== 'string' || !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function goalFields({ name, emoji, target, initial, amount, frequency, deadline }) {
  check([target, initial, amount].every(Number.isSafeInteger) && target > 0 && initial >= 0 && amount >= 0,
    'Укажите корректные суммы в целых копейках.');
  check(['day', 'week', 'month'].includes(frequency), 'Неверная периодичность.');
  check(amount > 0 ? deadline === '' : validDate(deadline), 'Укажите либо размер взноса, либо дату цели.');
  return [text(name, 100, 'Название'), text(emoji, 32, 'Значок'), target, initial, amount, frequency, deadline];
}

export function reminderValue(value) {
  if (value === null) return null;
  check(value && typeof value === 'object', 'Неверные параметры напоминания.');
  const { mode, days = [], count = 1, time, zone } = value;
  check(['days', 'count'].includes(mode) && (mode !== 'count' || value.count !== undefined),
    'Выберите режим напоминаний.');
  const validDay = day => Number.isInteger(day) && day >= 1 && day <= 31;
  check(Array.isArray(days) && days.length <= 31 && (mode !== 'days' || days.length > 0) && days.every(validDay),
    'Выберите числа месяца от 1 до 31.');
  check(validDay(count), 'Количество напоминаний должно быть от 1 до 31.');
  check(typeof time === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time), 'Неверное время напоминания.');
  check(typeof zone === 'string' && zone.length > 0 && zone.length <= 100, 'Неверный часовой пояс.');
  try {
    new Intl.DateTimeFormat('en', { timeZone: zone });
  } catch {
    throw new ApiError(400, 'Неверный часовой пояс.');
  }
  return JSON.stringify({ mode, days: [...new Set(days)], count, time, zone });
}
