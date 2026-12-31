import { useQuery } from '@tanstack/react-query';
import { BadgeDollarSign, BarChart3, Bell, Boxes, Calculator, ChevronDown, ClipboardCheck, Clock, FileText, Handshake, Home, KeyRound, LogOut, Menu, Settings, ShoppingCart, UserCog, Users, Wallet } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router';
import { api } from '../lib/api.js';
import { COMPANY, num } from '../lib/format.js';
import { useIdleLogout, useSession } from '../lib/session.jsx';
import { Alert, Button, Dialog, Field, useSave } from './ui.jsx';

const ICONS = { Sales: ShoppingCart, Estimate: Calculator, Payment: BadgeDollarSign, Customer: Users, Inventory: Boxes, Partner: Handshake, 'My Invoice': FileText, Expenditure: Wallet, Report: BarChart3, Audit: ClipboardCheck, Staff: UserCog, Settings };
const initial = (name) => name.trim()[0]?.toUpperCase();

function IdleChip({ onIdle }) {
  const left = useIdleLogout(onIdle);
  return <span className="idle" title="You are signed out after 10 minutes without activity"><Clock size={14} aria-hidden="true" /> Auto logout in <b>{left}</b>s</span>;
}

function PasswordDialog({ onClose }) {
  const { busy, error, done, save } = useSave();
  const submit = (e) => { e.preventDefault(); const f = Object.fromEntries(new FormData(e.target)); save(() => api('/auth/password', { method: 'POST', body: f }), 'Your password has been changed.'); };
  return (
    <Dialog title="Change my password" onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <Alert>{error}</Alert><Alert kind="ok">{done}</Alert>
        <Field label="Current password" name="current" type="password" autoComplete="current-password" required />
        <Field label="New password" name="password" type="password" autoComplete="new-password" minLength={8} hint="At least 8 characters" required />
        <div className="form-actions"><Button tone="plain" onClick={onClose}>Close</Button><Button type="submit" busy={busy}>Change password</Button></div>
      </form>
    </Dialog>
  );
}

export default function Layout({ children }) {
  const { user, end } = useSession();
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  const [drop, setDrop] = useState('');
  const [password, setPassword] = useState(false);
  const { data: alerts } = useQuery({ queryKey: ['/stock/alerts'], queryFn: () => api('/stock/alerts') });
  const onIdle = useCallback(() => end('You were signed out after 10 minutes without activity.'), [end]);

  const sections = useMemo(() => Object.entries(Object.groupBy(user.menu, (m) => m.category)), [user.menu]);
  const current = user.menu.find((m) => m.path === pathname)?.category;
  const [expanded, setExpanded] = useState(current ?? '');
  useEffect(() => { if (current) setExpanded(current); setOpen(false); setDrop(''); document.querySelector('.canvas')?.scrollTo(0, 0); }, [pathname, current]);
  const toggle = (name) => setDrop((d) => (d === name ? '' : name));

  return (
    <div className={`shell ${open ? 'menu-open' : ''}`}>
      <aside className="sidebar no-print">
        <Link to="/" className="brand"><img src="/logo.svg" alt="" width="44" height="44" /><span>RIDGELINE<small>BUILDING SUPPLIES</small></span></Link>
        <div className="me"><span className="avatar" aria-hidden="true">{initial(user.name)}</span><div><small>Welcome,</small><strong>{user.name}</strong></div></div>
        <nav aria-label="Main menu">
          <h2>Workspace</h2>
          <NavLink to="/" end className="top-link"><Home size={17} /> Dashboard</NavLink>
          {sections.map(([name, items]) => {
            const Icon = ICONS[name];
            const isOpen = expanded === name;
            return (
              <div key={name} className={isOpen ? 'section is-open' : 'section'}>
                <button type="button" className="top-link" aria-expanded={isOpen} onClick={() => setExpanded(isOpen ? '' : name)}><Icon size={17} /> {name}<ChevronDown size={13} className="arrow" /></button>
                {isOpen && <ul>{items.map((m) => <li key={m.key}><NavLink to={m.path} end>{m.label}</NavLink></li>)}</ul>}
              </div>
            );
          })}
        </nav>
      </aside>
      <button type="button" className="scrim" aria-label="Close menu" tabIndex={open ? 0 : -1} onClick={() => setOpen(false)} />
      <div className="main">
        <div className="topbar no-print">
          <button type="button" className="icon-btn menu-btn" aria-label="Open menu" onClick={() => setOpen(true)}><Menu size={20} /></button>
          <IdleChip onIdle={onIdle} />
          <div className="drop">
            <button type="button" className="icon-btn" aria-label="Stock levels" aria-expanded={drop === 'bell'} onClick={() => toggle('bell')}><Bell size={18} />{(alerts?.out > 0 || alerts?.low > 0) && <i className="dot" />}</button>
            {drop === 'bell' && <div className="drop-menu"><p><b>{num(alerts?.out)}</b> out of stock</p><p><b>{num(alerts?.low)}</b> running low</p>{user.menu.some((m) => m.key === 'inventory.stock') && <Link to="/inventory/stock">View stock</Link>}</div>}
          </div>
          <div className="drop">
            <button type="button" className="user-btn" aria-expanded={drop === 'user'} onClick={() => toggle('user')}><span className="avatar">{initial(user.username)}</span><span><small>{user.role}</small>{user.username}</span><ChevronDown size={14} /></button>
            {drop === 'user' && <div className="drop-menu"><p>{user.branch.name} branch</p><button type="button" onClick={() => { setDrop(''); setPassword(true); }}><KeyRound size={15} /> Change password</button><button type="button" onClick={() => end()}><LogOut size={15} /> Log out</button></div>}
          </div>
        </div>
        <main className="canvas">{children}<footer className="foot no-print">© {new Date().getFullYear()} {COMPANY.name}</footer></main>
      </div>
      {password && <PasswordDialog onClose={() => setPassword(false)} />}
    </div>
  );
}
