import { useQuery } from '@tanstack/react-query';
import { Pencil, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Alert, Badge, BranchSelect, Button, Card, DateRange, Dialog, Field, ListTable, MoneyField, Page, Picker, readMoney, Register, SearchBox, Stats, Table, Two, useBranches, useList, useSave, useSearch } from '../components/ui.jsx';
import { api } from '../lib/api.js';
import { dayText, fromKobo, naira, num, timeText, today, typeMoney } from '../lib/format.js';
import { useSession } from '../lib/session.jsx';

const useGroups = () => useQuery({ queryKey: ['/product-groups'], queryFn: () => api('/product-groups') }).data ?? [];
const GroupSelect = ({ value, onChange }) => <select aria-label="Product group" value={value} onChange={(e) => onChange(e.target.value)}><option value="">All groups</option>{useGroups().map((g) => <option key={g._id} value={g._id}>{g.name}</option>)}</select>;
const Active = ({ on }) => <Badge tone={on ? 'ok' : 'off'}>{on ? 'Active' : 'Inactive'}</Badge>;
const Foot = ({ onClose, busy }) => <div className="form-actions"><Button tone="plain" onClick={onClose}>Close</Button><Button type="submit" busy={busy}>Save</Button></div>;

function GroupDialog({ group, onClose }) {
  const [name, setName] = useState(group?.name ?? '');
  const [active, setActive] = useState(group?.active ?? true);
  const { busy, error, save } = useSave();
  const submit = async (e) => { e.preventDefault(); if (await save(() => api(group ? `/product-groups/${group._id}` : '/product-groups', { method: group ? 'PUT' : 'POST', body: { name, active } }))) onClose(); };
  return <Dialog title={group ? 'Edit product group' : 'Add product group'} onClose={onClose}><form className="form" onSubmit={submit}><Alert>{error}</Alert><Field wide label="Group name" required minLength={2} maxLength={120} value={name} onChange={(e) => setName(e.target.value)} /><label className="check"><input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} /> Active</label><Foot onClose={onClose} busy={busy} /></form></Dialog>;
}
export function ProductGroups() {
  const [open, setOpen] = useState(null);
  return (
    <Page area="Inventory" title="Product Groups" actions={<Button onClick={() => setOpen({})}>Add group</Button>}>
      <Card><Table rows={useGroups()} columns={[{ label: 'Group', render: (g) => <b>{g.name}</b> }, { label: 'Products', num: true, render: (g) => num(g.products) }, { label: 'Storekeeper group', render: (g) => g.storeGroup?.name ?? 'Others' }, { label: 'Status', render: (g) => <Active on={g.active} /> }, { key: 'Edit', label: '', render: (g) => <button type="button" className="link" onClick={() => setOpen({ group: g })}>Edit</button> }]} /></Card>
      {open && <GroupDialog group={open.group} onClose={() => setOpen(null)} />}
    </Page>
  );
}

function ProductDialog({ product, onClose }) {
  const groups = useGroups();
  const [f, setF] = useState(product ? { ...product, group: product.group?._id } : { name: '', description: '', group: '', active: true });
  const { busy, error, save } = useSave();
  const set = (key) => (e) => setF({ ...f, [key]: e.target.value });
  const submit = async (e) => { e.preventDefault(); const { name, description, group, active } = f; if (await save(() => api(product ? `/products/${product._id}` : '/products', { method: product ? 'PUT' : 'POST', body: { name, description, group, active } }))) onClose(); };
  return (
    <Dialog title={product ? 'Edit product' : 'Add product'} intro={product ? undefined : 'Its price and quantity are set when you add the first supply.'} onClose={onClose}><form className="form" onSubmit={submit}><Alert>{error}</Alert>
      <Field label="Product name" required minLength={2} maxLength={120} value={f.name} onChange={set('name')} /><Field label="Size or description" maxLength={500} value={f.description} onChange={set('description')} />
      <Field label="Product group" as="select" required value={f.group} onChange={set('group')}><option value="">Choose a group</option>{groups.map((g) => <option key={g._id} value={g._id}>{g.name}</option>)}</Field>
      <label className="check is-box"><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /> Active (can be sold and supplied)</label><Foot onClose={onClose} busy={busy} /></form></Dialog>
  );
}
export function Products() {
  const { text, setText, q } = useSearch();
  const [group, setGroup] = useState('');
  const [open, setOpen] = useState(null);
  const list = useList('/products', { q, group });
  return (
    <Page area="Inventory" title="Products" actions={<Button onClick={() => setOpen({})}>Add product</Button>}>
      <Card><div className="toolbar"><SearchBox value={text} onChange={setText} placeholder="Name, size or code" /><GroupSelect value={group} onChange={setGroup} /></div>
        <ListTable list={list} columns={[{ label: 'Product', render: (p) => <Two top={p.name} sub={p.code} /> }, { label: 'Size', render: (p) => p.description || '-' }, { label: 'Group', render: (p) => p.group?.name }, { label: 'Status', render: (p) => <Active on={p.active} /> }, { key: 'Edit', label: '', render: (p) => <button type="button" className="link" onClick={() => setOpen({ product: p })}>Edit</button> }]} /></Card>
      {open && <ProductDialog product={open.product} onClose={() => setOpen(null)} />}
    </Page>
  );
}

export function AddSupply() {
  const { user } = useSession();
  const branches = useBranches();
  const { busy, error, done, save, fail } = useSave();
  const [branch, setBranch] = useState(user.branch.id);
  const [waybill, setWaybill] = useState('');
  const [lines, setLines] = useState([]);
  const pick = (p) => (lines.some((l) => l._id === p._id) ? fail('That product is already on the list.') : setLines([...lines, { ...p, qty: '', cost: '', sell: '' }]));
  const change = (id, patch) => setLines(lines.map((l) => (l._id === id ? { ...l, ...patch } : l)));
  const cost = lines.reduce((sum, l) => sum + Number(l.qty) * readMoney(l.cost), 0);
  const submit = async (e) => {
    e.preventDefault();
    const body = { branch, waybill, lines: lines.map((l) => ({ product: l._id, qty: Number(l.qty), costPrice: readMoney(l.cost), sellPrice: readMoney(l.sell) })) };
    if (await save(() => api('/supply', { method: 'POST', body }), (r) => `Batch ${r.batch} received: ${r.lines} ${r.lines === 1 ? 'product' : 'products'}.`)) { setLines([]); setWaybill(''); }
  };
  const cell = (l, key, label) => <input aria-label={`${label} of ${l.name} ${l.description}`} className="cell is-money" inputMode="decimal" required value={l[key]} onChange={(e) => change(l._id, { [key]: typeMoney(e.target.value) })} />;
  return (
    <Page area="Inventory" title="Add Supply" intro="Receive one product or a whole batch. The new cost and selling prices apply from now on.">
      <Alert>{error}</Alert><Alert kind="ok">{done}</Alert>
      <Card><form onSubmit={submit}>
        <div className="form"><Field label="Receiving branch" as="select" required disabled={!user.isAdmin} value={branch} onChange={(e) => setBranch(e.target.value)}>{branches.map((b) => <option key={b._id} value={b._id}>{b.name}</option>)}</Field><Field label="Waybill number" maxLength={100} value={waybill} onChange={(e) => setWaybill(e.target.value)} />
          <div className="is-wide"><Picker label="Add a product" placeholder="Type a product name" path="/products" params={{ active: 'true' }} onPick={pick} render={(p) => <Two top={`${p.name} ${p.description}`} sub={`${p.code} · ${p.group?.name}`} />} /></div></div>
        <Table rows={lines} empty="No products added yet." columns={[
          { label: 'Product', render: (l) => <Two top={l.name} sub={l.description} /> }, { label: 'Quantity', render: (l) => <input aria-label={`Quantity of ${l.name} ${l.description}`} className="cell" type="number" min="1" required value={l.qty} onChange={(e) => change(l._id, { qty: e.target.value })} /> },
          { label: 'Cost price (₦)', render: (l) => cell(l, 'cost', 'Cost price') }, { label: 'Selling price (₦)', render: (l) => cell(l, 'sell', 'Selling price') },
          { key: 'Remove', label: '', render: (l) => <button type="button" className="icon-btn is-danger" aria-label={`Remove ${l.name}`} onClick={() => setLines(lines.filter((x) => x !== l))}><Trash2 size={16} /></button> },
        ]} />
        <div className="form-actions"><span>Cost of this batch: <b>{naira(cost)}</b></span><Button type="submit" busy={busy} disabled={!lines.length}>Receive supply</Button></div>
      </form></Card>
    </Page>
  );
}

function AdjustDialog({ row, onClose }) {
  const { busy, error, save } = useSave();
  const [f, setF] = useState({ direction: '1', qty: '', reason: '' });
  const delta = Number(f.direction) * Number(f.qty);
  const submit = async (e) => { e.preventDefault(); if (await save(() => api(`/stock/${row._id}/adjust`, { method: 'POST', body: { delta, reason: f.reason } }))) onClose(); };
  return (
    <Dialog title={`${row.product.name} ${row.product.description}`} intro={`${row.branch.name}: ${num(row.quantity)} in stock. After this change: ${num(row.quantity + delta)}`} onClose={onClose}><form className="form" onSubmit={submit}><Alert>{error}</Alert>
      <Field label="Change" as="select" value={f.direction} onChange={(e) => setF({ ...f, direction: e.target.value })}><option value="1">Add</option><option value="-1">Remove</option></Field><Field label="How many" type="number" min="1" required value={f.qty} onChange={(e) => setF({ ...f, qty: e.target.value })} />
      <Field wide label="Reason" list="reasons" required minLength={5} maxLength={500} value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} /><datalist id="reasons"><option value="Damaged or broken" /><option value="Stock count correction" /><option value="Returned by customer" /></datalist><Foot onClose={onClose} busy={busy} /></form></Dialog>
  );
}
const level = (s) => (s.quantity === 0 ? ['off', 'Out of stock'] : s.quantity <= s.reorderLevel ? ['warn', 'Running low'] : ['ok', 'In stock']);
export function ViewStock({ adjust }) {
  const { user } = useSession();
  const search = useSearch();
  const [tab, setTab] = useState('');
  const [f, setF] = useState({ group: '', branch: user.isAdmin ? '' : user.branch.id });
  const [row, setRow] = useState(null);
  const list = useList('/stock', { q: search.q, level: tab, ...f });
  const { all, low = 0, out = 0, cost, worth } = list.data?.stats ?? {};
  const fine = all === undefined ? undefined : all - low - out;
  return (
    <Page area="Inventory / Stock" title={adjust ? 'Update Quantity' : 'View Stock'} intro={adjust ? 'Correct a count. Every change is kept in the stock ledger with its reason.' : 'Quantity and price of every product in every store.'}>
      <Stats items={[['Products', num(all), 'One for each store that stocks it'], ['Low or out', num(low + out), 'Needs reordering'], ...(user.isAdmin ? [['Value at cost', naira(cost), 'What the stock cost us'], ['Value at selling price', naira(worth), 'What it would sell for', true]] : [['In stock', num(fine), 'Above the reorder level', true]])]} />
      <Register tab={tab} onTab={setTab} tabs={[['', 'All', all], ['in', 'In stock', fine], ['low', 'Low', low], ['out', 'Out of stock', out]]} search={search} placeholder="Search product, size, group or code..."
        filters={<><GroupSelect value={f.group} onChange={(group) => setF({ ...f, group })} />{(!adjust || user.isAdmin) && <BranchSelect value={f.branch} onChange={(branch) => setF({ ...f, branch })} />}</>}>
        <ListTable list={list} empty="No stock records match." columns={[
          { label: 'Product', sort: 'product.name', render: (s) => <Two top={`${s.product.name} ${s.product.description}`} sub={`${s.product.code} · ${s.group.name}`} /> }, { label: 'Store', render: (s) => s.branch.name },
          { label: 'Quantity', sort: 'quantity', num: true, render: (s) => <b className={s.quantity <= s.reorderLevel ? 'owing' : ''}>{num(s.quantity)}</b> }, { label: 'Reorder at', num: true, render: (s) => num(s.reorderLevel) },
          ...(user.isAdmin ? [{ label: 'Cost', sort: 'costPrice', num: true, render: (s) => naira(s.costPrice) }] : []), { label: 'Price', sort: 'sellPrice', num: true, render: (s) => naira(s.sellPrice) }, { label: 'Status', render: (s) => <Badge tone={level(s)[0]}>{level(s)[1]}</Badge> },
          ...(adjust ? [{ key: 'Update', label: '', render: (s) => <button type="button" className="pill-link btn-row" onClick={() => setRow(s)}><Pencil size={14} /> Update</button> }] : []),
        ]} />
      </Register>
      {row && <AdjustDialog row={row} onClose={() => setRow(null)} />}
    </Page>
  );
}

export function Prices() {
  const { user } = useSession();
  const { text, setText, q } = useSearch();
  const [f, setF] = useState({ group: '', branch: user.branch.id });
  const [edits, setEdits] = useState({});
  const { busy, error, done, save, fail } = useSave();
  const list = useList('/stock', { q, ...f, limit: 50 });
  const changed = Object.values(edits);
  const value = (s, key) => edits[s._id]?.[key] ?? (key === 'reorder' ? String(s.reorderLevel) : fromKobo(key === 'cost' ? s.costPrice : s.sellPrice));
  const set = (s, key, v) => setEdits({ ...edits, [s._id]: { id: s._id, cost: value(s, 'cost'), sell: value(s, 'sell'), reorder: value(s, 'reorder'), [key]: v } });
  const submit = async () => {
    if (changed.some((e) => !readMoney(e.sell))) { fail('Every selling price must be above zero.'); return; }
    if (await save(() => api('/prices', { method: 'PUT', body: { rows: changed.map((e) => ({ id: e.id, costPrice: readMoney(e.cost), sellPrice: readMoney(e.sell), reorderLevel: Number(e.reorder) || 0 })) } }), (r) => `${r.updated} updated.`)) setEdits({});
  };
  const cell = (s, key, label) => <input aria-label={`${label} of ${s.product.name} ${s.product.description}`} className="cell is-money" inputMode="decimal" value={value(s, key)} onChange={(e) => set(s, key, typeMoney(e.target.value))} />;
  return (
    <Page area="Inventory" title="Batch Prices Update" intro="Type new prices in the table, then save them together." actions={<Button busy={busy} disabled={!changed.length} onClick={submit}>Save {changed.length || ''} {changed.length === 1 ? 'change' : 'changes'}</Button>}>
      <Alert>{error}</Alert><Alert kind="ok">{done}</Alert>
      <Card><div className="toolbar"><SearchBox value={text} onChange={setText} placeholder="Product, size or code" /><GroupSelect value={f.group} onChange={(group) => setF({ ...f, group })} /><BranchSelect value={f.branch} onChange={(branch) => setF({ ...f, branch })} /></div>
        <ListTable list={list} rowClass={(s) => (edits[s._id] ? 'is-changed' : '')} columns={[
          { label: 'Product', render: (s) => <Two top={`${s.product.name} ${s.product.description}`} sub={`${s.branch.name} · ${num(s.quantity)} in stock`} /> }, { label: 'Cost price (₦)', render: (s) => cell(s, 'cost', 'Cost price') }, { label: 'Selling price (₦)', render: (s) => cell(s, 'sell', 'Selling price') },
          { label: 'Margin', num: true, render: (s) => { const c = readMoney(value(s, 'cost')); const p = readMoney(value(s, 'sell')); return c ? <span className={p < c ? 'owing' : ''}>{num(Math.round(((p - c) / c) * 1000) / 10)}%</span> : '-'; } },
          { label: 'Reorder at', render: (s) => <input aria-label={`Reorder level of ${s.product.name} ${s.product.description}`} className="cell" type="number" min="0" value={value(s, 'reorder')} onChange={(e) => set(s, 'reorder', e.target.value)} /> },
        ]} /></Card>
    </Page>
  );
}

export function StockMoves({ supply }) {
  const { user } = useSession();
  const [product, setProduct] = useState(null);
  const [branch, setBranch] = useState('');
  const [range, setRange] = useState(() => ({ from: supply ? `${today().slice(0, 4)}-01-01` : today(), to: today() }));
  const list = useList('/stock-moves', { product: product?._id, branch, type: supply ? 'Supply' : '', ...range });
  return (
    <Page area="Inventory" title={supply ? 'Supply Logs' : 'Stock Ledger'} intro={supply ? 'Every batch received, and who received it.' : 'Every movement of stock: supplies, sales, edits, cancellations and corrections.'}>
      <Card><div className="toolbar"><Picker label="Product" placeholder="All products" path="/products" params={{}} text={product && `${product.name} ${product.description}`} onPick={setProduct} render={(p) => <Two top={`${p.name} ${p.description}`} sub={p.code} />} />{product && <button type="button" className="chip" onClick={() => setProduct(null)}>All products</button>}{user.isAdmin && <BranchSelect value={branch} onChange={setBranch} />}<DateRange {...range} onChange={setRange} /></div>
        <ListTable list={list} empty="No stock movements for these dates." columns={[
          { label: 'Date', render: (m) => <Two top={dayText(m.day)} sub={timeText(m.createdAt)} /> }, { label: 'Product', render: (m) => <Two top={`${m.product?.name} ${m.product?.description}`} sub={m.branch?.name} /> },
          { label: supply ? 'Batch' : 'Movement', render: (m) => <Two top={supply ? m.ref : m.type} sub={supply ? m.reason && `Waybill ${m.reason}` : [m.ref, m.reason].filter(Boolean).join(' · ')} /> },
          { label: 'Change', num: true, render: (m) => <b className={m.delta < 0 ? 'owing' : 'credit'}>{m.delta > 0 ? '+' : ''}{num(m.delta)}</b> }, { label: 'Left', num: true, render: (m) => num(m.quantityAfter) },
          ...(supply && user.isAdmin ? [{ label: 'Cost', num: true, render: (m) => naira(m.costPrice) }] : []), { label: 'Staff', render: (m) => m.staff?.name },
        ]} /></Card>
    </Page>
  );
}

function StoreGroupDialog({ group, groups, onClose }) {
  const [name, setName] = useState(group?.name ?? '');
  const [chosen, setChosen] = useState(() => groups.filter((g) => group && g.storeGroup?._id === group._id).map((g) => g._id));
  const { busy, error, save } = useSave();
  const submit = async (e) => { e.preventDefault(); if (await save(() => api(group ? `/store-groups/${group._id}` : '/store-groups', { method: group ? 'PUT' : 'POST', body: { name, groups: chosen } }))) onClose(); };
  return <Dialog title={group ? `Edit ${group.name}` : 'Add storekeeper group'} onClose={onClose}><form className="form" onSubmit={submit}><Alert>{error}</Alert><Field wide label="Name" required minLength={2} maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
    <fieldset className="is-wide"><legend>Product groups handed out here</legend>{groups.map((g) => <label className="check" key={g._id}><input type="checkbox" checked={chosen.includes(g._id)} onChange={(e) => setChosen(e.target.checked ? [...chosen, g._id] : chosen.filter((x) => x !== g._id))} /> {g.name}{g.storeGroup && g.storeGroup._id !== group?._id && <small> (now in {g.storeGroup.name})</small>}</label>)}</fieldset><Foot onClose={onClose} busy={busy} /></form></Dialog>;
}
export function StoreGroups() {
  const groups = useGroups();
  const { data } = useQuery({ queryKey: ['/store-groups'], queryFn: () => api('/store-groups') });
  const [open, setOpen] = useState(null);
  const { error, save } = useSave();
  const members = (id) => groups.filter((g) => (g.storeGroup?._id ?? null) === id);
  return (
    <Page area="Inventory" title="Storekeeper Groups" intro="The storekeeper copy of an invoice is split by these groups, so each store gets its own list." actions={<Button onClick={() => setOpen({})}>Add storekeeper group</Button>}>
      <Alert>{error}</Alert>
      <div className="tiles">{[...(data ?? []), { _id: null, name: 'Others' }].map((s) => (
        <Card key={s._id ?? 'others'} title={s.name}><div className="tags">{members(s._id).map((g) => <span key={g._id}>{g.name}</span>)}{!members(s._id).length && <em>No product groups</em>}</div>
          {s._id && <div className="links"><button type="button" className="link" onClick={() => setOpen({ group: s })}>Edit</button><button type="button" className="link is-danger" onClick={() => window.confirm(`Delete ${s.name}? Its product groups move to Others.`) && save(() => api(`/store-groups/${s._id}`, { method: 'DELETE' }))}>Delete</button></div>}</Card>))}</div>
      {open && <StoreGroupDialog group={open.group} groups={groups} onClose={() => setOpen(null)} />}
    </Page>
  );
}
