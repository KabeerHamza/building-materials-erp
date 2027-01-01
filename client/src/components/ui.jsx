import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, ChevronLeft, ChevronRight, Search, X } from 'lucide-react';
import { useDeferredValue, useEffect, useId, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { api, query } from '../lib/api.js';
import { COMPANY, balanceText, dayText, naira, num, ranges, toKobo, today, typeMoney } from '../lib/format.js';

export function Page({ area, title, pill, intro, actions, children }) {
  return (
    <div className="page-body">
      <header className="page-head no-print">
        <div><span className="eyebrow">{area}</span><h1>{title}{pill && <span className="title-pill">{pill}</span>}</h1>{intro && <p>{intro}</p>}</div>
        {actions && <div className="actions">{actions}</div>}
      </header>
      {children}
    </div>
  );
}
export const Card = ({ title, intro, children, className = '', ...rest }) => (
  <section className={`card ${className}`} {...rest}>{title && <header className="card-head"><h2>{title}</h2>{intro && <p>{intro}</p>}</header>}{children}</section>
);
/** The cards above a register: [label, value, note, feature]. Money is passed already formatted. */
export const Stats = ({ items }) => (
  <div className="stats">{items.map(([label, value, note, feature]) => <div key={label} className={feature ? 'is-feature' : ''}><span>{label}<i aria-hidden="true" /></span><strong>{value}</strong><small>{note}</small></div>)}</div>
);
/** Tabs are [key, label, count]. Extra filters go in `filters`, on a second row. `tools` stay at the top of the screen while the list scrolls. */
export function Register({ tabs, tab, onTab, search, placeholder, filters, note, tools, className = '', children }) {
  return (
    <section className={`register ${tools ? 'has-tools' : ''} ${className}`}>
      {tools && <div className="tool-bar no-print">{tools}</div>}
      <div className="register-bar no-print">
        {tabs && <div className="tabs" role="group" aria-label="Show">{tabs.map(([key, label, count]) => <button type="button" key={key} aria-pressed={tab === key} onClick={() => onTab(key)}>{label}{count !== undefined && <span>{num(count)}</span>}</button>)}</div>}
        {note && <span className="register-note">{note}</span>}
        {search && <SearchBox value={search.text} onChange={search.setText} placeholder={placeholder} />}
      </div>
      {filters && <div className="toolbar register-filters no-print">{filters}</div>}
      {children}
    </section>
  );
}
/** The green note shown on the page after something was added. */
export const Saved = ({ title, children, link, onClose }) => (
  <div className="saved" role="status"><span><Check size={18} /></span><div><strong>{title}</strong>{children}</div>{link}<button type="button" className="icon-btn" aria-label="Hide this note" onClick={onClose}><X size={18} /></button></div>
);
/** The tick drawn when something has been saved. */
export const Tick = () => <svg className="tick" viewBox="0 0 52 52" aria-hidden="true"><circle cx="26" cy="26" r="24" /><path d="m15 27 8 8 15-17" /></svg>;
export const Alert = ({ kind = 'error', children }) => (children ? <div className={`alert is-${kind}`} role={kind === 'error' ? 'alert' : 'status'}>{children}</div> : null);
export const Badge = ({ tone = 'ok', children }) => <span className={`badge is-${tone}`}>{children}</span>;
export const Button = ({ tone = 'primary', busy, children, type = 'button', disabled, ...rest }) => (
  <button type={type} className={`btn btn-${tone}`} disabled={disabled || busy} {...rest}>{busy ? 'Please wait...' : children}</button>
);

export function Field({ label, hint, as: Tag = 'input', wide, children, ...rest }) {
  const id = useId();
  return (
    <div className={`field ${wide ? 'is-wide' : ''}`}>
      <label htmlFor={id}>{label}</label>
      <Tag id={id} {...rest}>{children}</Tag>
      {hint && <small>{hint}</small>}
    </div>
  );
}
/** Holds text while typing; `value` and `onChange` use that text. Read it with toKobo(). */
export const MoneyField = ({ label = 'Amount (₦)', value, onChange, ...rest }) => (
  <Field label={label} inputMode="decimal" autoComplete="off" value={value} onChange={(e) => onChange(typeMoney(e.target.value))} {...rest} />
);

export function Dialog({ area, title, intro, onClose, children, wide }) {
  const ref = useRef(null);
  useEffect(() => { const d = ref.current; d.showModal(); return () => d.close(); }, []);
  return (
    <dialog ref={ref} className={wide ? 'is-wide' : ''} onCancel={(e) => { e.preventDefault(); onClose(); }}>
      <div className="dialog-head"><div>{area && <span className="eyebrow">{area}</span>}<h2>{title}</h2>{intro && <p>{intro}</p>}</div><button type="button" className="icon-btn" aria-label="Close" onClick={onClose}><X size={18} /></button></div>
      <div className="dialog-body">{children}</div>
    </dialog>
  );
}
/** A short question or message in the middle of the screen. */
export function Ask({ title, children, tone, onClose, actions }) {
  return (
    <Dialog title={title} onClose={onClose}>
      <div className="ask">{tone === 'error' && <span className="cross" aria-hidden="true"><X size={34} /></span>}{tone === 'ok' && <Tick />}<div role={tone === 'error' ? 'alert' : undefined}>{children}</div><div className="ask-actions">{actions}</div></div>
    </Dialog>
  );
}

/** Runs a save: keeps the button busy, shows the server's message, and refreshes every list afterwards. */
export function useSave() {
  const cache = useQueryClient();
  const [state, setState] = useState({ busy: false, error: '', done: '' });
  const running = useRef(false);
  const save = async (work, done = '') => {
    if (running.current) return undefined;
    running.current = true;
    setState({ busy: true, error: '', done: '' });
    try {
      const result = await work();
      cache.invalidateQueries();
      setState({ busy: false, error: '', done: typeof done === 'function' ? done(result) : done });
      return result ?? true;
    } catch (error) {
      setState({ busy: false, error: error.message, done: '' });
      return undefined;
    } finally { running.current = false; }
  };
  return { ...state, save, fail: (error) => setState({ busy: false, error, done: '' }) };
}

export function ReasonDialog({ title, intro, action, onClose, onConfirm }) {
  const { busy, error, save } = useSave();
  const [reason, setReason] = useState('');
  const submit = async (e) => { e.preventDefault(); if (await save(() => onConfirm(reason))) onClose(); };
  return (
    <Dialog title={title} intro={intro} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <Alert>{error}</Alert>
        <Field wide label="Reason" as="textarea" rows={3} required minLength={5} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
        <div className="form-actions"><Button tone="plain" onClick={onClose}>Keep it</Button><Button tone="danger" type="submit" busy={busy}>{action}</Button></div>
      </form>
    </Dialog>
  );
}

const SORT = { 1: 'ascending', '-1': 'descending' };
function Th({ column: c, sort, onSort }) {
  const way = !c.sort || !onSort ? 0 : sort === c.sort ? 1 : sort === `-${c.sort}` ? -1 : 0;
  return (
    <th className={c.num ? 'num' : ''} scope="col" aria-sort={SORT[way]}>
      {c.sort && onSort ? <button type="button" onClick={() => onSort(way === 1 ? `-${c.sort}` : c.sort)}>{c.label}<i aria-hidden="true">{way === 1 ? '▲' : way === -1 ? '▼' : '↕'}</i></button> : c.label || <span className="sr">{c.key}</span>}
    </th>
  );
}
export function Table({ columns, rows, empty = 'Nothing to show yet.', footer, rowClass, sort, onSort }) {
  return (
    <div className="table-wrap">
      <table>
        <thead><tr>{columns.map((c) => <Th key={c.label || c.key} column={c} sort={sort} onSort={onSort} />)}</tr></thead>
        <tbody>
          {rows.map((r, i) => <tr key={r._id ?? i} className={rowClass?.(r)}>{columns.map((c) => <td key={c.label || c.key} className={c.num ? 'num' : ''}>{c.render(r, i)}</td>)}</tr>)}
          {!rows.length && <tr><td colSpan={columns.length} className="empty">{empty}</td></tr>}
        </tbody>
        {footer && rows.length > 0 && <tfoot>{footer}</tfoot>}
      </table>
    </div>
  );
}
export const Two = ({ top, sub }) => <span className="two"><strong>{top}</strong>{sub && <small>{sub}</small>}</span>;
/** A name with a round initial in front, as the people registers show it. */
export const Who = ({ name, sub }) => <span className="who"><span className="avatar" aria-hidden="true">{(name ?? '?').trim()[0]?.toUpperCase()}</span><Two top={name} sub={sub} /></span>;
export const Balance = ({ value }) => <span className={value < 0 ? 'owing' : value > 0 ? 'credit' : ''}>{balanceText(value)}</span>;

/** Server-paged list. `filters` go to the API; `children(data)` can add totals above the table. */
export function useList(path, filters, options = {}) {
  const [sort, setSort] = useState('');
  const key = JSON.stringify([filters, sort]);
  const [at, setAt] = useState({ key, page: 1 });
  const page = at.key === key ? at.page : 1;   // a changed filter starts again at page 1
  const params = { ...filters, sort, page };
  const result = useQuery({ queryKey: [path, params], queryFn: ({ signal }) => api(path + query(params), { signal }), placeholderData: (old) => old, ...options });
  return { ...result, sort, setSort, page, setPage: (p) => setAt({ key, page: p }) };
}
export function ListTable({ list, ...table }) {
  const { data, error, isPending, isPlaceholderData, page, setPage } = list;
  if (error) return <Alert>{error.message}</Alert>;
  if (isPending) return <p className="loading">Loading...</p>;
  const pages = Math.max(1, Math.ceil(data.total / data.limit));
  return (
    <div className={isPlaceholderData ? 'is-stale' : ''}>
      <Table rows={data.items} sort={list.sort} onSort={list.setSort} {...table} />
      <Pager total={data.total} page={page} pages={pages} onPage={setPage} />
    </div>
  );
}

/**
 * For lists that arrive whole: searches, sorts and pages on this screen. A column's `sort` names the field.
 * While printing, every row is on the page.
 */
export function LocalTable({ rows, search, fields = [], columns, size = 50, ...table }) {
  const [sort, setSort] = useState('');
  const [at, setAt] = useState({ key: '', page: 1 });
  const printing = usePrinting();
  const words = (search?.q ?? '').toLowerCase().split(/\s+/).filter(Boolean);
  const read = (r, path) => path.split('.').reduce((o, k) => o?.[k], r);
  let list = words.length ? rows.filter((r) => { const text = fields.map((f) => read(r, f) ?? '').join(' ').toLowerCase(); return words.every((w) => text.includes(w)); }) : rows;
  if (sort) {
    const [way, field] = sort[0] === '-' ? [-1, sort.slice(1)] : [1, sort];
    list = [...list].sort((a, b) => { const [x, y] = [read(a, field) ?? '', read(b, field) ?? '']; return way * (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y))); });
  }
  const key = `${words.join(' ')}|${sort}|${rows.length}`;
  const pages = Math.max(1, Math.ceil(list.length / size));
  const page = at.key === key ? Math.min(at.page, pages) : 1;
  const shown = printing ? list : list.slice((page - 1) * size, page * size);
  return <><Table {...table} rows={shown} columns={columns} sort={sort} onSort={setSort} />{pages > 1 && <Pager total={list.length} page={page} pages={pages} onPage={(p) => setAt({ key, page: p })} />}</>;
}
function usePrinting() {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const start = () => flushSync(() => setOn(true));
    const end = () => setOn(false);
    window.addEventListener('beforeprint', start); window.addEventListener('afterprint', end);
    return () => { window.removeEventListener('beforeprint', start); window.removeEventListener('afterprint', end); };
  }, []);
  return on;
}
const Pager = ({ total, page, pages, onPage }) => (
  <nav className="pager no-print" aria-label="Pages">
    <span>{num(total)} {total === 1 ? 'record' : 'records'}</span>
    <button type="button" className="icon-btn" aria-label="Previous page" disabled={page <= 1} onClick={() => onPage(page - 1)}><ChevronLeft size={16} /></button>
    <span>Page {page} of {pages}</span>
    <button type="button" className="icon-btn" aria-label="Next page" disabled={page >= pages} onClick={() => onPage(page + 1)}><ChevronRight size={16} /></button>
  </nav>
);

export const SearchBox = ({ value, onChange, placeholder = 'Search', label = placeholder }) => (
  <div className="search"><Search size={16} aria-hidden="true" /><input type="search" aria-label={label} placeholder={placeholder} value={value} maxLength={100} onChange={(e) => onChange(e.target.value)} /></div>
);
export function useSearch() {
  const [text, setText] = useState('');
  const [settled, setSettled] = useState('');
  useEffect(() => { const t = setTimeout(() => setSettled(text.trim()), 220); return () => clearTimeout(t); }, [text]);
  return { text, setText, q: useDeferredValue(settled) };
}

export function DateRange({ from, to, onChange }) {
  return (
    <div className="range">
      <div className="chips" role="group" aria-label="Quick date range">
        {ranges().map(([name, a, b]) => <button type="button" key={name} aria-pressed={from === a && to === b} className="chip" onClick={() => onChange({ from: a, to: b })}>{name}</button>)}
      </div>
      <label>From <input type="date" value={from} max={to} onChange={(e) => onChange({ from: e.target.value, to })} /></label>
      <label>To <input type="date" value={to} min={from} onChange={(e) => onChange({ from, to: e.target.value })} /></label>
    </div>
  );
}

/** The box above a report: quick dates run it at once, anything else waits for the button. */
export function ReportForm({ range, onRun, button, disabled, children }) {
  const [draft, setDraft] = useState(range);
  const run = (next) => { setDraft(next); if (!disabled) onRun(next); };
  return (
    <form className="report-form no-print" onSubmit={(e) => { e.preventDefault(); run(draft); }}>
      <div className="chips" role="group" aria-label="Quick date range">{ranges().map(([name, a, b]) => <button type="button" key={name} aria-pressed={draft.from === a && draft.to === b} className="chip" onClick={() => run({ from: a, to: b })}>{name}</button>)}</div>
      {children}
      <Field label="From" type="date" required value={draft.from} max={draft.to || today()} onChange={(e) => setDraft({ ...draft, from: e.target.value })} />
      <Field label="To" type="date" required value={draft.to} min={draft.from} onChange={(e) => setDraft({ ...draft, to: e.target.value })} />
      <Button type="submit" disabled={disabled}><Search size={16} /> {button}</Button>
    </form>
  );
}
/** The heading that only appears on paper. */
export const PrintHead = ({ title, children }) => <div className="print-head"><strong>{COMPANY.name} · {title}</strong>{children}</div>;
export const span = ({ from, to }) => (from === to ? dayText(from) : `${dayText(from)} to ${dayText(to)}`);

export const useBranches = () => useQuery({ queryKey: ['/branches'], queryFn: () => api('/branches'), staleTime: 60000 }).data ?? [];
export const BranchSelect = ({ value, onChange, all = 'All branches', label = 'Branch' }) => (
  <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}><option value="">{all}</option>{useBranches().map((b) => <option key={b._id} value={b._id}>{b.name}</option>)}</select>
);

/** Search-as-you-type picker, usable with the arrow keys and Enter. */
export function Picker({ label, placeholder, path, params, render, onPick, text: chosen }) {
  const id = useId();
  const { text, setText, q } = useSearch();
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(0);
  const { data } = useQuery({ queryKey: [path, 'pick', params, q], queryFn: ({ signal }) => api(path + query({ ...params, q, limit: 12 }), { signal }), enabled: open, placeholderData: (o) => o });
  const items = data?.items ?? [];
  const pick = (item) => { onPick(item); setText(''); setOpen(false); setAt(0); };
  const keys = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setAt((i) => Math.min(i + 1, items.length - 1)); }
    if (e.key === 'ArrowUp') { e.preventDefault(); setAt((i) => Math.max(i - 1, 0)); }
    if (e.key === 'Enter' && open) { e.preventDefault(); if (items[at]) pick(items[at]); }
    if (e.key === 'Escape') setOpen(false);
  };
  return (
    <div className="field picker">
      <label htmlFor={id}>{label}</label><Search size={15} aria-hidden="true" />
      <input id={id} role="combobox" aria-expanded={open} aria-controls={`${id}-list`} aria-activedescendant={open && items[at] ? `${id}-${at}` : undefined} autoComplete="off"
        placeholder={chosen || placeholder} className={chosen && !text ? 'has-choice' : ''} value={text}
        onChange={(e) => { setText(e.target.value); setAt(0); setOpen(true); }} onFocus={() => setOpen(true)} onBlur={() => setOpen(false)} onKeyDown={keys} />
      {open && (
        <ul id={`${id}-list`} role="listbox" aria-label={label}>
          {items.map((item, i) => <li key={item._id} id={`${id}-${i}`} role="option" aria-selected={i === at} onMouseEnter={() => setAt(i)} onMouseDown={(e) => { e.preventDefault(); pick(item); }}>{render(item)}</li>)}
          {data && !items.length && <li className="empty">No match. Try fewer words.</li>}
        </ul>
      )}
    </div>
  );
}
export const CustomerPicker = ({ type, value, onPick }) => (
  <Picker label={type === 'partner' ? 'Partner' : 'Customer'} placeholder="Type a name, phone or code" path="/customers" params={{ type, active: 'true' }} text={value?.name} onPick={onPick}
    render={(c) => <><Two top={c.name} sub={`${c.code} · ${c.phone || 'no phone'}`} /><Balance value={c.balance} /></>} />
);
export const StockPicker = ({ branch, onPick, label = 'Product', value }) => (
  <Picker label={label} placeholder="Try “pvc elbow” or “tile 60”" path="/stock" params={{ branch }} text={value} onPick={onPick}
    render={(s) => <><Two top={`${s.product.name} ${s.product.description}`} sub={`${s.branch.name} · ${s.group.name}`} /><span className="right"><b>{naira(s.sellPrice)}</b><small className={s.quantity ? '' : 'owing'}>{num(s.quantity)} in stock</small></span></>} />
);
export const readMoney = (text) => { const k = toKobo(text); return Number.isNaN(k) ? 0 : k; };
/** An amount with the naira sign inside the box. */
export const MoneyBox = (props) => <div className="money-box"><MoneyField {...props} /><i aria-hidden="true">₦</i></div>;
