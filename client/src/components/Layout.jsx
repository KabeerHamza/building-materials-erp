import { useQuery } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router';
import { api } from '../lib/api.js';
import { COMPANY, num } from '../lib/format.js';
import { useIdleLogout, useSession } from '../lib/session.jsx';
import { stockLevel } from '../lib/stock.js';
import { Icon, MENU_ICONS } from './icon.jsx';
import { Alert, Badge, Button, Dialog, Field, ListTable, Register, Two, useList, useSave, useSearch } from './ui.jsx';

const initial = (name) => name.trim()[0]?.toUpperCase();

function IdleChip({ onIdle }) {
  const left = useIdleLogout(onIdle);
  return <span className="idle" title="You are signed out after 10 minutes without activity"><Icon name="clock-o" /> Auto logout in <b>{left}</b> s</span>;
}

function PasswordDialog({ onClose }) {
  const { busy, error, done, save } = useSave();
  const submit = (e) => { e.preventDefault(); const f = Object.fromEntries(new FormData(e.target)); save(() => api('/auth/password', { method: 'POST', body: f }), 'Your password has been changed.'); };
  return (
    <Dialog area="My account" title="Change my password" onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <Alert>{error}</Alert><Alert kind="ok">{done}</Alert>
        <Field label="Current password" name="current" type="password" autoComplete="current-password" required />
        <Field label="New password" name="password" type="password" autoComplete="new-password" minLength={8} hint="At least 8 characters" required />
        <div className="form-actions"><Button tone="plain" onClick={onClose}>Close</Button><Button type="submit" busy={busy}><Icon name="check" /> Change password</Button></div>
      </form>
    </Dialog>
  );
}

/** Opened from the bell: the products that are running low or finished. */
function StockDialog({ start, alerts, onClose }) {
  const search = useSearch();
  const [tab, setTab] = useState(start);
  const list = useList('/stock', { q: search.q, level: tab, limit: 10 });
  return (
    <Dialog wide area="Stock levels" title="Products to restock" intro="A product is running low when it reaches its reorder level." onClose={onClose}>
      <Register tab={tab} onTab={setTab} tabs={[['low', 'Running low', alerts.low], ['out', 'Out of stock', alerts.out]]} search={search} placeholder="Search product...">
        <ListTable list={list} empty="No products here." columns={[
          { label: 'Product', render: (s) => <Two top={s.product.name} sub={[s.product.code, s.product.description].filter(Boolean).join(' · ')} /> }, { label: 'Branch', render: (s) => s.branch.name },
          { label: 'In stock', num: true, render: (s) => <b className="owing">{num(s.quantity)}</b> }, { label: 'Status', render: (s) => <Badge plain tone={stockLevel(s)[0]}>{stockLevel(s)[1]}</Badge> },
        ]} />
      </Register>
    </Dialog>
  );
}

const fullScreen = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.());

const IDLE = 'You were signed out after 10 minutes without activity.';
/** Invoices and receipts open in a tab of their own: only the document and its buttons, no menu or top bar. */
export function DocumentFrame({ children }) {
  const { end } = useSession();
  useIdleLogout(useCallback(() => end(IDLE), [end]));
  return <main className="document">{children}</main>;
}

export default function Layout({ children }) {
  const { user, end } = useSession();
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);     // the menu on a phone
  const [small, setSmall] = useState(false);   // the narrow menu on a computer
  const [drop, setDrop] = useState('');
  const [dialog, setDialog] = useState('');
  const { data: alerts = { low: 0, out: 0 } } = useQuery({ queryKey: ['/stock/alerts'], queryFn: () => api('/stock/alerts') });
  const onIdle = useCallback(() => end(IDLE), [end]);

  const sections = useMemo(() => Object.entries(Object.groupBy(user.menu, (m) => m.category)), [user.menu]);
  const current = user.menu.find((m) => m.path === pathname)?.category;
  const [expanded, setExpanded] = useState(current ?? '');
  const [top, setTop] = useState(0);           // where a section of the narrow menu opens
  useEffect(() => { setExpanded(small ? '' : current ?? ''); setOpen(false); setDrop(''); document.querySelector('.canvas')?.scrollTo(0, 0); }, [pathname, current, small]);
  const toggle = (name) => setDrop((d) => (d === name ? '' : name));
  const openSection = (e, name, items) => { setTop(Math.min(e.currentTarget.getBoundingClientRect().top, window.innerHeight - items.length * 42 - 20)); setExpanded(expanded === name ? '' : name); };
  const menuButton = () => (matchMedia('(max-width: 900px)').matches ? setOpen(true) : setSmall(!small));
  const say = (name) => { setDrop(''); setDialog(name); };

  return (
    <div className={`shell ${open ? 'menu-open' : ''} ${small ? 'is-small' : ''}`}>
      <aside className="sidebar no-print">
        <div className="side-scroll">
          <Link to="/" className="brand"><img src="/logo.svg" alt="" width="46" height="46" /><span>RIDGELINE<small>BUILDING SUPPLIES</small></span></Link>
          <div className="me"><span className="avatar" aria-hidden="true">{initial(user.name)}</span><div><small>Welcome,</small><strong>{user.name}</strong></div></div>
          <nav aria-label="Main menu">
            <h2>Workspace</h2>
            <NavLink to="/" end className="top-link is-home"><Icon name="home" /> <span>Dashboard</span></NavLink>
            {sections.map(([name, items]) => {
              const isOpen = expanded === name;
              return (
                <div key={name} className={`section ${isOpen ? 'is-open' : ''} ${current === name ? 'is-current' : ''}`}>
                  <button type="button" className="top-link" aria-expanded={isOpen} onClick={(e) => openSection(e, name, items)}><Icon name={MENU_ICONS[name]} /> <span>{name}</span><Icon name="chevron-down" className="arrow" /></button>
                  {isOpen && <ul style={small ? { top } : undefined}>{items.map((m) => <li key={m.key}><NavLink to={m.path} end>{m.label}</NavLink></li>)}</ul>}
                </div>
              );
            })}
          </nav>
        </div>
        <div className="side-foot">
          <button type="button" title="Change password" aria-label="Change password" onClick={() => say('password')}><Icon name="cog" /></button>
          <button type="button" title="Full screen" aria-label="Full screen" onClick={fullScreen}><Icon name="arrows-alt" /></button>
          <button type="button" title="Lock" aria-label="Lock" onClick={() => end('The screen is locked. Sign in to continue.')}><Icon name="eye-slash" /></button>
          <button type="button" title="Log out" aria-label="Log out" onClick={() => end()}><Icon name="power-off" /></button>
        </div>
      </aside>
      <button type="button" className="scrim" aria-label="Close menu" tabIndex={open ? 0 : -1} onClick={() => setOpen(false)} />
      <div className="main">
        <div className="topbar no-print">
          <button type="button" className="menu-btn" aria-label="Show or hide the menu" onClick={menuButton}><Icon name="bars" /></button>
          <IdleChip onIdle={onIdle} />
          <div className="drop">
            <button type="button" className="bell" aria-label="Stock levels" aria-expanded={drop === 'bell'} onClick={() => toggle('bell')}><Icon name="bell-o" />{(alerts.out > 0 || alerts.low > 0) && <i className="dot" />}</button>
            {drop === 'bell' && <div className="drop-menu"><h3>Stock levels</h3>
              {alerts.low > 0 && <button type="button" onClick={() => say('low')}><i className="level is-low" /> Running low <b>{num(alerts.low)}</b></button>}
              {alerts.out > 0 && <button type="button" onClick={() => say('out')}><i className="level" /> Out of stock <b>{num(alerts.out)}</b></button>}
              {!alerts.low && !alerts.out && <p>No alerts</p>}</div>}
          </div>
          <div className="drop">
            <button type="button" className="user-btn" aria-expanded={drop === 'user'} onClick={() => toggle('user')}><span className="avatar">{initial(user.username)}</span><span><small>You are logged in as</small>{user.username}</span><Icon name="angle-down" /></button>
            {drop === 'user' && <div className="drop-menu"><p><Icon name="map-marker" /> {user.branch.name}</p><button type="button" onClick={() => say('password')}><Icon name="key" /> Change password</button><button type="button" onClick={() => end()}><Icon name="sign-out" /> Log Out</button></div>}
          </div>
        </div>
        <main className="canvas">{children}<footer className="foot no-print"><span>© {new Date().getFullYear()} {COMPANY.name}</span><span>{COMPANY.tagline}</span></footer></main>
      </div>
      {dialog === 'password' && <PasswordDialog onClose={() => setDialog('')} />}
      {(dialog === 'low' || dialog === 'out') && <StockDialog start={dialog} alerts={alerts} onClose={() => setDialog('')} />}
    </div>
  );
}
