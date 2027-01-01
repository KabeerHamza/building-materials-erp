import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Icon } from '../components/icon.jsx';
import { Badge, useSearch } from '../components/ui.jsx';
import { api, query } from '../lib/api.js';
import { naira, num } from '../lib/format.js';
import { useSession } from '../lib/session.jsx';
import { stockLevel } from '../lib/stock.js';

/** The words searched for, highlighted in the product's name. */
function Marked({ text, words }) {
  const found = words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  return text.split(new RegExp(`(${found})`, 'i')).map((part, i) => (i % 2 ? <mark key={i}>{part}</mark> : part));
}
const FEW = 8;
function ProductSearch() {
  const { text, setText, q } = useSearch();
  const [all, setAll] = useState('');   // the search for which every row is shown
  const { data } = useQuery({ queryKey: ['/stock', 'dashboard', q], queryFn: ({ signal }) => api(`/stock${query({ q, limit: 100 })}`, { signal }), enabled: q.length > 0, placeholderData: (o) => o });
  const words = q.split(/\s+/).filter(Boolean);
  const items = data?.items ?? [];
  const shown = all === q ? items : items.slice(0, FEW);
  return (
    <section className="card finder">
      <div className="finder-top"><div><h2>Find a product</h2><p>See its price and stock as you type. Words can be in any order.</p></div>{q && data && <span role="status">{num(data.total)} {data.total === 1 ? 'match' : 'matches'}</span>}</div>
      <div className="finder-field"><Icon name="search" /><input type="search" aria-label="Search products" placeholder="Try “1 pvc elbow” or “ppr socket”" maxLength={100} value={text} onChange={(e) => setText(e.target.value)} />{text && <button type="button" aria-label="Clear the search" onClick={() => setText('')}>×</button>}</div>
      {q && data && <ul className="found">
        {shown.map((s) => { const [tone, state] = stockLevel(s); return (
          <li key={s._id}><div><strong><Marked text={s.product.name} words={words} /></strong><small>{[s.group.name, s.product.description, s.product.code, s.branch.name].filter(Boolean).join(' · ')}</small></div><span><Badge plain tone={tone}>{state}</Badge> <b>{num(s.quantity)}</b></span><b>{naira(s.sellPrice).replace(/\.00$/, '')}</b></li>); })}
        {!items.length && <li className="empty">No product matches. Try fewer words.</li>}
      </ul>}
      {q && items.length > shown.length && <button type="button" className="more" onClick={() => setAll(q)}>Show {num(items.length - shown.length)} more</button>}
      {all === q && data?.total > items.length && <p className="muted">The first {num(items.length)} are shown. Add another word to narrow the list.</p>}
    </section>
  );
}

export default function Dashboard() {
  const { user } = useSession();
  const { data } = useQuery({ queryKey: ['/dashboard'], queryFn: () => api('/dashboard') });
  const tiles = data && [
    ['payment', 'money', `₦${num(Math.round(data.payments / 100))}`, 'Payments', 'Payments received today'], ['invoice', 'shopping-cart', num(data.invoices), 'Invoices', 'Invoices raised today'],
    ['customer', 'users', num(data.customers), 'Customers', 'Registered customers'], ['product', 'cubes', num(data.products), 'Products', 'Product catalogue'],
  ];
  return (
    <div className="page-body">
      <header className="page-head">
        <div><span className="eyebrow">Sales portal / Overview · {user.branch.name}</span><h1>Business overview</h1><p>Payments, invoices, customers and products. Today at a glance.</p></div>
        <span className="date-pill"><Icon name="calendar-o" /> {new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</span>
      </header>
      <section className="banner" aria-label="Welcome">
        <div><span>Quality you can build on</span><h2>Welcome back, {user.name}.</h2><p>Pick a module from the menu on the left to raise invoices, take payments, manage stock and supply or look up customer accounts for {user.branch.name}.</p></div>
        <svg className="mini-house" viewBox="0 0 220 220" aria-hidden="true">
          <defs><clipPath id="house"><path d="M110 8L212 96V212H8V96Z" /></clipPath><linearGradient id="water" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#6ee7b7" /><stop offset="1" stopColor="#0f8a55" /></linearGradient></defs>
          <path d="M110 8L212 96V212H8V96Z" fill="rgba(255,255,255,.14)" />
          <g clipPath="url(#house)"><path className="wave back" fill="rgba(200,247,223,.6)" d="M0 112q25-12 50 0t50 0 50 0 50 0 50 0 50 0 50 0 50 0V240H0Z" /><path className="wave" fill="url(#water)" d="M0 122q25 12 50 0t50 0 50 0 50 0 50 0 50 0 50 0 50 0V240H0Z" /></g>
          <path d="M110 8L212 96V212H8V96Z" fill="none" stroke="rgba(255,255,255,.6)" strokeWidth="5" strokeLinejoin="round" /><path d="M84 212V160a26 26 0 0 1 52 0V212" fill="none" stroke="rgba(255,255,255,.55)" strokeWidth="5" /><path d="M30 108v40" stroke="#fff" strokeWidth="7" strokeLinecap="round" />
        </svg>
      </section>
      {tiles && <div className="metrics">{tiles.map(([tone, icon, value, name, note]) => <article key={name} className={`metric is-${tone}`}><div><i><Icon name={icon} size={20} /></i><strong>{value}</strong></div><h3>{name}</h3><p>{note}<Icon name="check-circle" /></p></article>)}</div>}
      <ProductSearch />
    </div>
  );
}
