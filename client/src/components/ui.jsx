import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useDeferredValue, useEffect, useId, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Link } from 'react-router';
import { api, query } from '../lib/api.js';
import { Icon } from './icon.jsx';
import { COMPANY, dayText, naira, num, ranges, toKobo, today, typeMoney } from '../lib/format.js';

export function Page({ area, title, pill, intro, actions, className = '', children }) {
  return (
    <div className={`page-body ${className}`}>
      <header className="page-head no-print">
        <div><span className="eyebrow">{area}</span><h1>{title}{pill && <span className="title-pill">{pill}</span>}</h1>{intro && <p>{intro}</p>}</div>
        {actions && <div className="actions">{actions}</div>}
      </header>
      {children}
    </div>
  );
}
/** The company heading on printed documents. The children stand on the right: kind, number, date. */
export const Letterhead = ({ branch, children }) => (
  <header className="letterhead"><img src="/logo.svg" alt="" width="64" height="64" /><div><h2>{COMPANY.name}</h2><p>{COMPANY.tagline}</p><p>{branch?.name} branch, {branch?.address}, {branch?.state} · {COMPANY.phone}</p></div><div className="doc-no">{children}</div></header>
);
/** Names the browser tab, and the file when a document is saved as PDF. */
export function useTabTitle(title) {
  useEffect(() => { if (!title) return undefined; const was = document.title; document.title = title; return () => { document.title = was; }; }, [title]);
}
export const Card = ({ title, intro, children, className = '', ...rest }) => (
  <section className={`card ${className}`} {...rest}>{title && <header className="card-head"><h2>{title}</h2>{intro && <p>{intro}</p>}</header>}{children}</section>
);
const plainText = (value) => (typeof value === 'string' ? value : '');
/** The figure at the start of a note stands out: "35 customers owing". */
const noteText = (note) => { const [, n, rest] = /^([\d,]+)( .*)$/.exec(plainText(note)) ?? []; return n ? <><b>{n}</b>{rest}</> : note; };
/** The cards above a register: [label, value, note, feature, bad]. Money is passed already formatted. `feature` is the green card; `bad` shows the figure in red. */
export const Stats = ({ items }) => (
  <div className={`stats ${items.length > 4 ? 'is-five' : ''}`}>{items.map(([label, value, note, feature, bad], i) => <div key={label} className={feature ? 'is-feature' : ''}><span>{label}{i === 0 && !feature && <i aria-hidden="true" />}</span><strong className={`${/₦|[a-z]/i.test(plainText(value)) ? 'is-sum' : ''} ${bad || plainText(value).startsWith('−') ? 'owing' : ''}`}>{value}</strong><small>{noteText(note)}</small></div>)}</div>
);
/** Tabs are [key, label, count]. `filters` sit between the tabs and the search box. `tools` stay at the top of the screen while the list scrolls. */
export function Register({ tabs, tab, onTab, search, placeholder, filters, note, tools, className = '', children }) {
  return (
    <section className={`register ${tools ? 'has-tools' : ''} ${className}`}>
      {tools && <div className="tool-bar no-print">{tools}</div>}
      <div className="register-bar no-print">
        {tabs && <div className="tabs" role="group" aria-label="Show">{tabs.map(([key, label, count]) => <button type="button" key={key} aria-pressed={tab === key} onClick={() => onTab(key)}>{label}{count !== undefined && <span>{num(count)}</span>}</button>)}</div>}
        {note && <span className="register-note">{note}</span>}
        {filters && <div className="register-filters">{filters}</div>}
        {search && <SearchBox value={search.text} onChange={search.setText} placeholder={placeholder} />}
      </div>
      {children}
    </section>
  );
}
/** The line under a register: how many, and what can be done from it. */
export const ListFoot = ({ children, note }) => <p className="list-foot no-print"><span>{children}</span><span>{note}</span></p>;
/** The green note shown on the page after something was added. */
export const Saved = ({ title, children, link, onClose }) => (
  <div className="saved" role="status"><span><Icon name="check" /></span><div><strong>{title}</strong>{children}</div>{link}<button type="button" className="icon-btn" aria-label="Hide this note" onClick={onClose}><Icon name="times" /></button></div>
);
/** The tick drawn when something has been saved. */
export const Tick = () => <svg className="tick" viewBox="0 0 52 52" aria-hidden="true"><circle cx="26" cy="26" r="24" /><path d="m15 27 8 8 15-17" /></svg>;
export const Alert = ({ kind = 'error', children }) => (children ? <div className={`alert is-${kind}`} role={kind === 'error' ? 'alert' : 'status'}>{children}</div> : null);
export const Badge = ({ tone = 'ok', plain, children }) => <span className={`badge is-${tone} ${plain ? 'is-plain' : ''}`}>{children}</span>;
/** A small button inside a table row. */
export const Act = ({ icon, danger, children, ...rest }) => <button type="button" className={`act ${danger ? 'is-danger' : ''}`} {...rest}><Icon name={icon} /> {children}</button>;
/** A printable document, as a chip. */
export const Doc = ({ to, icon = 'print', children }) => <Link className="doc" to={to} target="_blank"><Icon name={icon} /> {children}</Link>;
export const ClearButton = ({ onClick }) => <Button tone="clear" onClick={onClick}><Icon name="eraser" /> Clear</Button>;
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
  <Field label={label} inputMode="decimal" autoComplete="off" value={value} placeholder="0" onChange={(e) => onChange(typeMoney(e.target.value))} {...rest} />
);

export function Dialog({ area, title, intro, onClose, children, wide }) {
  const ref = useRef(null);
  useEffect(() => { const d = ref.current; d.showModal(); return () => d.close(); }, []);
  return (
    <dialog ref={ref} className={wide ? 'is-wide' : ''} onCancel={(e) => { e.preventDefault(); onClose(); }}>
      <div className="dialog-head"><div>{area && <span className="eyebrow">{area}</span>}<h2>{title}</h2>{intro && <p>{intro}</p>}</div><button type="button" className="icon-btn" aria-label="Close" onClick={onClose}><Icon name="times" /></button></div>
      <div className="dialog-body">{children}</div>
    </dialog>
  );
}
/** A short question or message in the middle of the screen. */
export function Ask({ title, children, tone, onClose, actions }) {
  return (
    <Dialog title={title} onClose={onClose}>
      <div className="ask">{tone === 'error' && <span className="cross" aria-hidden="true"><Icon name="times" size={34} /></span>}{tone === 'ok' && <Tick />}<div role={tone === 'error' ? 'alert' : undefined}>{children}</div><div className="ask-actions">{actions}</div></div>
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
/** Dates and times never break over two lines. */
const WHEN = new Set(['Date', 'Time', 'Created', 'Opened', 'Added']);
export function Table({ columns, rows, empty = 'Nothing to show yet.', footer, rowClass, sort, onSort }) {
  return (
    <div className="table-wrap">
      <table>
        <thead><tr>{columns.map((c) => <Th key={c.label || c.key} column={c} sort={sort} onSort={onSort} />)}</tr></thead>
        <tbody>
          {rows.map((r, i) => <tr key={r._id ?? i} className={rowClass?.(r)}>{columns.map((c) => <td key={c.label || c.key} className={c.num ? 'num' : WHEN.has(c.label) ? 'when' : ''}>{c.render(r, i)}</td>)}</tr>)}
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
/** A minus sign and red mean the account owes. */
export const Balance = ({ value }) => <span className={value < 0 ? 'owing' : ''}>{naira(value)}</span>;

/** Server-paged list. `filters` go to the API; `start` is the sort it opens with. */
export function useList(path, filters, start = '', options = {}) {
  const [sort, setSort] = useState(start);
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
      {pages > 1 && <Pager total={data.total} page={page} pages={pages} onPage={setPage} />}
    </div>
  );
}

/**
 * For lists that arrive whole: searches, sorts and pages on this screen. A column's `sort` names the field.
 * While printing, every row is on the page.
 */
export function LocalTable({ rows, search, fields = [], columns, size = 50, start = '', ...table }) {
  const [sort, setSort] = useState(start);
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
    <button type="button" className="icon-btn" aria-label="Previous page" disabled={page <= 1} onClick={() => onPage(page - 1)}><Icon name="angle-left" /></button>
    <span>Page {page} of {pages}</span>
    <button type="button" className="icon-btn" aria-label="Next page" disabled={page >= pages} onClick={() => onPage(page + 1)}><Icon name="angle-right" /></button>
  </nav>
);

export const SearchBox = ({ value, onChange, placeholder = 'Search', label = placeholder }) => (
  <div className="search"><Icon name="search" /><input type="search" aria-label={label} placeholder={placeholder} value={value} maxLength={100} onChange={(e) => onChange(e.target.value)} /></div>
);
export function useSearch() {
  const [text, setText] = useState('');
  const [settled, setSettled] = useState('');
  useEffect(() => { const t = setTimeout(() => setSettled(text.trim()), 220); return () => clearTimeout(t); }, [text]);
  return { text, setText, q: useDeferredValue(settled) };
}

/**
 * The box above a report. Quick dates run it at once, anything else waits for the button.
 * `children` are the fields before the dates, `after` the fields behind them.
 */
export function ReportForm({ range, onRun, button, icon = 'search', disabled, children, after, labels = ['From', 'To'] }) {
  const [draft, setDraft] = useState(range);
  const [picked, setPicked] = useState('');
  const run = (next) => { if (!disabled) onRun(next); };
  const type = (patch) => { setPicked(''); setDraft({ ...draft, ...patch }); };
  return (
    <form className="report-form no-print" onSubmit={(e) => { e.preventDefault(); run(draft); }}>
      <div className="quick-range" role="group" aria-label="Quick date range"><span>Quick range</span>{ranges().map(([name, from, to]) => <button type="button" key={name} aria-pressed={picked === name} className="chip" onClick={() => { setPicked(name); setDraft({ from, to }); run({ from, to }); }}>{name}</button>)}</div>
      <div className="report-fields">
        {children}
        <Field label={labels[0]} type="date" required value={draft.from} max={draft.to || today()} onChange={(e) => type({ from: e.target.value })} />
        <Field label={labels[1]} type="date" required value={draft.to} min={draft.from} onChange={(e) => type({ to: e.target.value })} />
        {after}
        <Button type="submit" disabled={disabled}><Icon name={icon} /> {button}</Button>
      </div>
    </form>
  );
}
/** What a report shows before it has been run. */
export const ReportEmpty = ({ title, children }) => <section className="register"><div className="report-empty"><strong>{title}</strong>{children}</div></section>;
/** The heading that only appears on paper. */
export const PrintHead = ({ title, children }) => <div className="print-head"><strong>{COMPANY.name} · {title}</strong>{children}</div>;
export const span = ({ from, to }) => (from === to ? dayText(from) : `${dayText(from)} to ${dayText(to)}`);

export const useBranches = () => useQuery({ queryKey: ['/branches'], queryFn: () => api('/branches'), staleTime: 60000 }).data ?? [];
export const BranchSelect = ({ value, onChange, all = 'All branches', label = 'Branch' }) => (
  <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}><option value="">{all}</option>{useBranches().map((b) => <option key={b._id} value={b._id}>{b.name}</option>)}</select>
);

export const BranchField = ({ value, onChange, all = 'All branches', ...rest }) => <Field label="Branch" as="select" value={value} onChange={(e) => onChange(e.target.value)} {...rest}>{all && <option value="">{all}</option>}{useBranches().map((b) => <option key={b._id} value={b._id}>{b.name}</option>)}</Field>;
/** The business date at the right of a page that shows today. */
export const BusinessDate = ({ branches }) => <div className="head-fact"><span>Business date</span><strong>{dayText(today())}</strong><small>{branches}</small></div>;

/** Search-as-you-type picker, usable with the arrow keys and Enter. With `onText` a name that is not on the list may be typed too. */
export function Picker({ label, placeholder, path, params, render, onPick, onText, text: chosen }) {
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
      <label htmlFor={id}>{label}</label><Icon name="search" /><Icon name="caret-down" />
      <input id={id} role="combobox" aria-expanded={open} aria-controls={`${id}-list`} aria-activedescendant={open && items[at] ? `${id}-${at}` : undefined} autoComplete="off"
        placeholder={chosen || placeholder} className={chosen && !text ? 'has-choice' : ''} value={text}
        onChange={(e) => { setText(e.target.value); onText?.(e.target.value); setAt(0); setOpen(true); }} onFocus={() => setOpen(true)} onBlur={() => setOpen(false)} onKeyDown={keys} />
      {open && (
        <ul id={`${id}-list`} role="listbox" aria-label={label}>
          {items.map((item, i) => <li key={item._id} id={`${id}-${i}`} role="option" aria-selected={i === at} onMouseEnter={() => setAt(i)} onMouseDown={(e) => { e.preventDefault(); pick(item); }}>{render(item)}</li>)}
          {data && !items.length && <li className="empty">{onText ? 'Not on the list. The name you typed is used.' : 'No match. Try fewer words.'}</li>}
        </ul>
      )}
    </div>
  );
}
export const CustomerPicker = ({ type, value, onPick, onText, label = type === 'partner' ? 'Partner' : 'Customer', hint = `Search ${type === 'partner' ? 'partner' : 'customer'}` }) => (
  <Picker label={label} placeholder={hint} path="/customers" params={{ type, active: 'true' }} text={value?.name} onPick={onPick} onText={onText}
    render={(c) => <><Two top={c.name} sub={`${c.code} · ${c.phone || 'no phone'}`} /><Balance value={c.balance} /></>} />
);
export const StockPicker = ({ branch, onPick, label = 'Product', value, hint = 'Search a product...' }) => (
  <Picker label={label} placeholder={hint} path="/stock" params={{ branch }} text={value} onPick={onPick}
    render={(s) => <><Two top={`${s.product.name} ${s.product.description}`} sub={`${s.branch.name} · ${s.group.name}`} /><span className="right"><b>{naira(s.sellPrice)}</b><small className={s.quantity ? '' : 'owing'}>{num(s.quantity)} in stock</small></span></>} />
);
export const readMoney = (text) => { const k = toKobo(text); return Number.isNaN(k) ? 0 : k; };
/** An amount with the naira sign inside the box. */
export const MoneyBox = (props) => <div className="money-box"><MoneyField {...props} /><i aria-hidden="true">₦</i></div>;
