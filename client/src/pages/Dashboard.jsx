import { useQuery } from '@tanstack/react-query';
import { Banknote, Boxes, CalendarDays, ShoppingCart, Users } from 'lucide-react';
import { Badge, Card, SearchBox, Two, useSearch } from '../components/ui.jsx';
import { api, query } from '../lib/api.js';
import { naira, num } from '../lib/format.js';
import { useSession } from '../lib/session.jsx';

const level = (s) => (s.quantity <= 0 ? ['off', 'Out of stock'] : s.quantity <= s.reorderLevel ? ['warn', 'Running low'] : ['ok', 'In stock']);

function ProductSearch() {
  const { text, setText, q } = useSearch();
  const { data } = useQuery({ queryKey: ['/stock', 'dashboard', q], queryFn: ({ signal }) => api(`/stock${query({ q, limit: 24 })}`, { signal }), enabled: q.length > 0, placeholderData: (o) => o });
  return (
    <Card title="Find a product" intro="See its price and stock as you type. Words can be in any order.">
      <SearchBox value={text} onChange={setText} placeholder="Try “1 inch elbow” or “tile stone”" label="Search products" />
      {q && data && (
        <>
          <p className="muted" role="status">{num(data.total)} {data.total === 1 ? 'match' : 'matches'}{data.total > data.items.length && `, showing the first ${data.items.length}. Add another word to narrow it.`}</p>
          <ul className="found">{data.items.map((s) => { const [tone, words] = level(s); return <li key={s._id}><Two top={`${s.product.name} ${s.product.description}`} sub={`${s.group.name} · ${s.product.code} · ${s.branch.name}`} /><span><Badge tone={tone}>{words}</Badge> <b>{num(s.quantity)}</b></span><b>{naira(s.sellPrice)}</b></li>; })}</ul>
        </>
      )}
    </Card>
  );
}

export default function Dashboard() {
  const { user } = useSession();
  const { data } = useQuery({ queryKey: ['/dashboard'], queryFn: () => api('/dashboard') });
  const tiles = data && [
    ['payment', Banknote, `₦${num(Math.round(data.payments / 100))}`, 'Payments', 'Received today'], ['invoice', ShoppingCart, num(data.invoices), 'Invoices', 'Raised today'],
    ['customer', Users, num(data.customers), 'Customers', 'Registered accounts'], ['product', Boxes, num(data.products), 'Products', 'In the catalogue'],
  ];
  return (
    <div className="page-body">
      <header className="page-head">
        <div><span className="eyebrow">Sales portal / Overview · {user.branch.name}</span><h1>Business overview</h1><p>Payments, invoices, customers and products. Today at a glance.</p></div>
        <span className="date-pill"><CalendarDays size={15} /> {new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</span>
      </header>
      <section className="banner" aria-label="Welcome">
        <div><span>Quality you can build on</span><h2>Welcome back, {user.name}.</h2><p>Pick a module from the menu to raise invoices, take payments, manage stock and supply or look up customer accounts for {user.branch.name}.</p></div>
        <svg className="mini-house" viewBox="0 0 220 220" aria-hidden="true">
          <defs><clipPath id="house"><path d="M110 8L212 96V212H8V96Z" /></clipPath><linearGradient id="water" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#6ee7b7" /><stop offset="1" stopColor="#0f8a55" /></linearGradient></defs>
          <path d="M110 8L212 96V212H8V96Z" fill="rgba(255,255,255,.14)" />
          <g clipPath="url(#house)"><path className="wave back" fill="rgba(200,247,223,.6)" d="M0 112q25-12 50 0t50 0 50 0 50 0 50 0 50 0 50 0 50 0V240H0Z" /><path className="wave" fill="url(#water)" d="M0 122q25 12 50 0t50 0 50 0 50 0 50 0 50 0 50 0 50 0V240H0Z" /></g>
          <path d="M110 8L212 96V212H8V96Z" fill="none" stroke="rgba(255,255,255,.6)" strokeWidth="5" strokeLinejoin="round" /><path d="M84 212V160a26 26 0 0 1 52 0V212" fill="none" stroke="rgba(255,255,255,.55)" strokeWidth="5" />
        </svg>
      </section>
      {tiles && <div className="metrics">{tiles.map(([tone, Icon, value, name, note]) => <article key={name} className={`metric is-${tone}`}><div><i><Icon size={21} /></i><strong>{value}</strong></div><h3>{name}</h3><p>{note}</p></article>)}</div>}
      <ProductSearch />
    </div>
  );
}
