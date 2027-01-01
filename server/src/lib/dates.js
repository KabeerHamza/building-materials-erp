import { config } from '../config.js';

const formatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: config.timezone, year: 'numeric', month: '2-digit', day: '2-digit',
});

/** Business day as YYYY-MM-DD. Stored on every record so daily reports never depend on the server's own time zone. */
export const dayOf = (date = new Date()) => formatter.format(date);

export const addDays = (day, n) => {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/** The moment this month began in Lagos, which is always one hour ahead of UTC. */
export const monthStart = () => new Date(Date.parse(`${dayOf().slice(0, 8)}01T00:00:00Z`) - 3600000);
