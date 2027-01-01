/** Amounts travel as whole kobo and are only turned into naira for display. */
export const COMPANY = { name: 'Ridgeline Building Supplies', tagline: 'Pipes, tiles, paint, roofing and everything between', phone: '0800 000 0000' };
export const BANKS = ['Access Bank', 'Ecobank', 'Fidelity Bank', 'First Bank', 'GTBank', 'Jaiz Bank', 'Keystone Bank', 'Sterling Bank', 'UBA', 'Union Bank', 'Unity Bank', 'Zenith Bank'];
const TZ = 'Africa/Lagos';
const amount = new Intl.NumberFormat('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const whole = new Intl.NumberFormat('en-NG', { maximumFractionDigits: 2 });

export const naira = (kobo) => `${kobo < 0 ? '−' : ''}₦${amount.format(Math.abs(kobo ?? 0) / 100)}`;
export const num = (n) => whole.format(n ?? 0);

/** "1,600.50" -> 160050. Returns NaN for anything that is not an amount. */
export function toKobo(text) {
  const clean = String(text ?? '').replaceAll(',', '').trim();
  if (!/^-?\d+(\.\d{0,2})?$/.test(clean)) return NaN;
  return Math.round(Number(clean) * 100);
}
export const fromKobo = (kobo) => (kobo ? whole.format(kobo / 100) : '');
/** Thousands separators while typing, one decimal point, two decimals. */
export function typeMoney(text) {
  const [int, ...rest] = String(text).replace(/[^\d.]/g, '').split('.');
  const grouped = int.replace(/^0+(?=\d)/, '').replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return rest.length ? `${grouped || '0'}.${rest.join('').slice(0, 2)}` : grouped;
}

export const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date());
export const count = (n, word) => `${num(n)} ${word}${n === 1 ? '' : 's'}`;
/** 2027-01-31 as 31-01-2027, the way the registers show dates. */
export const dmy = (day) => (day ? day.slice(0, 10).split('-').reverse().join('-') : '-');
export const dayText = (day) => (day ? new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${day}T12:00:00Z`)) : '');
export const timeText = (date) => new Intl.DateTimeFormat('en-US', { hour: '2-digit', minute: '2-digit', timeZone: TZ }).format(new Date(date));

export function ranges() {
  const t = today();
  const [y, m] = t.split('-').map(Number);
  const iso = (d) => d.toISOString().slice(0, 10);
  const at = (yy, mm, dd) => new Date(Date.UTC(yy, mm, dd));
  const now = new Date(`${t}T00:00:00Z`);
  const monday = new Date(now);
  monday.setUTCDate(now.getUTCDate() - ((now.getUTCDay() + 6) % 7));
  return [
    ['Today', t, t], ['This week', iso(monday), t], ['This month', iso(at(y, m - 1, 1)), t],
    ['Last month', iso(at(y, m - 2, 1)), iso(at(y, m - 1, 0))], ['This year', `${y}-01-01`, t],
  ];
}

const ONES = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
function under1000(n) {
  const rest = n % 100;
  const small = rest < 20 ? ONES[rest] : TENS[Math.floor(rest / 10)] + (rest % 10 ? `-${ONES[rest % 10]}` : '');
  const hundreds = Math.floor(n / 100);
  return hundreds ? `${ONES[hundreds]} hundred${small ? ` and ${small}` : ''}` : small;
}
export function inWords(kobo) {
  const say = (n) => {
    if (n === 0) return 'zero';
    const parts = [];
    for (const [size, word] of [[1e12, 'trillion'], [1e9, 'billion'], [1e6, 'million'], [1e3, 'thousand'], [1, '']]) {
      const k = Math.floor(n / size);
      n %= size;
      if (k) parts.push(`${size === 1 && k < 100 && parts.length ? 'and ' : ''}${under1000(k)}${word && ` ${word}`}`);
    }
    return parts.join(' ');
  };
  const abs = Math.abs(kobo);
  const words = `${say(Math.floor(abs / 100))} naira${abs % 100 ? `, ${say(abs % 100)} kobo` : ''} only`;
  return words[0].toUpperCase() + words.slice(1);
}
