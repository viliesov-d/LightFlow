export const FRESH_FOR_MS = 20 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

const formatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Kyiv', year: 'numeric', month: '2-digit',
  day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
});

export function kyivClock(at = new Date()) {
  const parts = Object.fromEntries(formatter.formatToParts(at).map(part => [part.type, part.value]));
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    minutes: Number(parts.hour) * 60 + Number(parts.minute)
  };
}

export function tomorrowOf(date) {
  const tomorrow = new Date(`${date}T12:00:00Z`);
  tomorrow.setTime(tomorrow.getTime() + DAY_MS);
  return tomorrow.toISOString().slice(0, 10);
}
