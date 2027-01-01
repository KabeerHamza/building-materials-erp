import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Check, Eraser, FolderInput, Pencil, Plus, Trash2, Truck, Undo2, WandSparkles } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { Alert, Badge, BranchSelect, Button, DateRange, Dialog, Field, ListTable, LocalTable, MoneyBox, Page, Picker, readMoney, Register, Saved, Stats, Table, Two, useBranches, useList, useSave, useSearch } from '../components/ui.jsx';
import { api } from '../lib/api.js';
import { dayText, fromKobo, naira, num, timeText, today, typeMoney } from '../lib/format.js';
import { useSession } from '../lib/session.jsx';

const useGet = (path, enabled = true) => useQuery({ queryKey: [path], queryFn: () => api(path), enabled }).data;
const useGroups = () => useGet('/product-groups') ?? [];
const Options = ({ blank, rows }) => <>{blank !== undefined && <option value="">{blank}</option>}{rows.map((r) => <option key={r._id} value={r._id}>{r.name}</option>)}</>;
const GroupSelect = ({ value, onChange }) => <select aria-label="Product group" value={value} onChange={(e) => onChange(e.target.value)}><Options blank="All groups" rows={useGroups()} /></select>;
const fullName = (p) => `${p?.name ?? ''} ${p?.description ?? ''}`.trim();
const plural = (n, word) => `${num(n)} ${word}${n === 1 ? '' : 's'}`;
const Foot = ({ onClose, busy, children }) => <div className="form-actions"><Button tone="plain" onClick={onClose}>Cancel</Button><Button type="submit" busy={busy}>{children}</Button></div>;
const RowButton = ({ icon: Icon, children, ...rest }) => <button type="button" className="pill-link btn-row" {...rest}><Icon size={14} /> {children}</button>;

/* ---------- Product groups ---------- */
function GroupDialog({ group, onClose }) {
  const [name, setName] = useState(group?.name ?? '');
  const [active, setActive] = useState(group?.active ?? true);
  const { busy, error, save } = useSave();
  const submit = async (e) => { e.preventDefault(); if (await save(() => api(group ? `/product-groups/${group._id}` : '/product-groups', { method: group ? 'PUT' : 'POST', body: { name, active } }))) onClose(name.trim()); };
  return (
    <Dialog area={group ? 'Product group' : 'New product group'} title={group ? 'Rename product group' : 'Add product group'} intro={group ? 'A deactivated group stays on its products and in reports.' : 'For example a brand or a kind of material, such as PVC PIPES or TILES.'} onClose={() => onClose()}>
      <form className="form" onSubmit={submit}><Alert>{error}</Alert>
        <Field wide={!group} label="Product group name" required minLength={2} maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
        {group && <Field label="Status" as="select" value={active ? '1' : ''} onChange={(e) => setActive(Boolean(e.target.value))}><option value="1">Active</option><option value="">Deactivated</option></Field>}
        <Foot onClose={() => onClose()} busy={busy}>{group ? 'Save changes' : 'Add product group'}</Foot></form>
    </Dialog>
  );
}
export function ProductGroups() {
  const { user } = useSession();
  const search = useSearch();
  const [tab, setTab] = useState('');
  const [open, setOpen] = useState(null);
  const [saved, setSaved] = useState('');
  const groups = useGet('/product-groups?totals=1');
  const all = groups ?? [];
  const sets = { '': all, active: all.filter((g) => g.active), off: all.filter((g) => !g.active) };
  const sum = (key) => all.reduce((t, g) => t + (g[key] ?? 0), 0);
  return (
    <Page area="Inventory / Product groups" title="Add Product Group" intro="The groups products are filed under. Add a group, or rename or deactivate one from its row." actions={<Button onClick={() => setOpen({})}><Plus size={18} /> Add product group</Button>}>
      <Stats items={[['Product groups', num(all.length), `${num(sets.active.length)} active`], ['Products', num(sum('products')), 'Filed under these groups'], ['Empty groups', num(all.filter((g) => !g.products).length), 'No products yet', !user.isAdmin], ...(user.isAdmin ? [['Stock value at cost', naira(sum('cost')), `All groups, ${user.branch.name}`, true]] : [])]} />
      {saved && <Saved title={`${saved} saved`} onClose={() => setSaved('')}>It can be chosen for products now.</Saved>}
      <Register tab={tab} onTab={setTab} tabs={[['', 'All groups', all.length], ['active', 'Active', sets.active.length], ['off', 'Deactivated', sets.off.length]]} search={search} placeholder="Search product group...">
        {!groups ? <p className="loading">Loading...</p> : <LocalTable rows={sets[tab]} search={search} fields={['name', 'storeGroup.name']} empty="No product groups match." rowClass={(g) => (g.active ? '' : 'is-off')} columns={[
          { label: 'Product group', sort: 'name', render: (g) => <Two top={g.name} sub={`Storekeeper: ${g.storeGroup?.name ?? 'Others'}`} /> }, { label: 'Products', sort: 'products', num: true, render: (g) => num(g.products) },
          ...(user.isAdmin ? [{ label: 'Stock value at cost', sort: 'cost', num: true, render: (g) => naira(g.cost) }] : []), { label: 'Added', sort: 'createdAt', render: (g) => (g.createdAt ? dayText(g.createdAt.slice(0, 10)) : '-') },
          { label: 'Status', sort: 'active', render: (g) => <Badge tone={g.active ? 'ok' : 'off'}>{g.active ? 'Active' : 'Deactivated'}</Badge> }, { key: 'Rename', label: '', render: (g) => <RowButton icon={Pencil} onClick={() => setOpen({ group: g })}>Rename</RowButton> },
        ]} />}
      </Register>
      {open && <GroupDialog group={open.group} onClose={(name) => { setOpen(null); if (name) setSaved(name); }} />}
    </Page>
  );
}

/* ---------- Products ---------- */
const bodyOf = ({ name, description, group, active }) => ({ name, description, group: group?._id ?? group, active });
function ProductDialog({ product, mode, next, onClose }) {
  const groups = useGroups();
  const blank = { name: '', description: '', group: '', active: true };
  const [f, setF] = useState(product ? bodyOf(product) : blank);
  const { busy, error, save } = useSave();
  const set = (key) => (e) => setF({ ...f, [key]: e.target.value });
  const submit = async (e) => { e.preventDefault(); const saved = await save(() => api(product ? `/products/${product._id}` : '/products', { method: product ? 'PUT' : 'POST', body: f })); if (saved) onClose(saved); };
  const group = <Field label="Product group" as="select" required value={f.group} onChange={set('group')}><Options blank="Choose a group" rows={groups.filter((g) => g.active || g._id === f.group)} /></Field>;
  const words = { rename: ['Rename product', 'The new name shows on invoices and reports from now on.', 'Save name'], group: ['Change product group', 'The product moves to the new group in stock, supply and reports.', 'Change group'] }[mode] ?? ['Add product', 'Stock and prices are added afterwards with Add Supply.', 'Add product'];
  return (
    <Dialog area={product ? `${product.code} · ${fullName(product)}` : `New product${next ? ` · ${next}` : ''}`} title={words[0]} intro={words[1]} onClose={() => onClose()}><form className="form" onSubmit={submit}><Alert>{error}</Alert>
      {mode !== 'group' && <Field wide label="Product name" required minLength={2} maxLength={120} value={f.name} onChange={set('name')} />}
      {mode !== 'rename' && group}{mode !== 'group' && <Field wide={mode === 'rename'} label="Description" placeholder="Brand, size or colour" maxLength={500} value={f.description} onChange={set('description')} />}
      <div className="form-actions">{product ? <Button tone="plain" onClick={() => onClose()}>Cancel</Button> : <Button tone="plain" onClick={() => setF(blank)}><Eraser size={16} /> Clear</Button>}<Button type="submit" busy={busy}>{words[2]}</Button></div></form></Dialog>
  );
}
export function Products() {
  const search = useSearch();
  const [tab, setTab] = useState('');
  const [group, setGroup] = useState('');
  const [open, setOpen] = useState(null);
  const [added, setAdded] = useState(null);
  const { error, save } = useSave();
  const list = useList('/products', { q: search.q, group, tab, stock: 1 });
  const s = useGet('/products/summary') ?? {};
  return (
    <Page area="Inventory / Products" title="Add Products" intro="Every product in the catalogue. Add a new one, rename a product, or switch it off: an inactive product stays here but is hidden from supply, sales and stock pages." actions={<Button onClick={() => setOpen({})}><Plus size={18} /> Add product</Button>}>
      <Alert>{error}</Alert>
      <Stats items={[['Products', num(s.all), `${num(s.active)} active · ${num(s.inactive)} inactive`], ['Product groups', num(s.groups), 'Groups products are filed under'], ['Never supplied', num(s.never), 'No stock record in this branch yet'], ['Next product ID', s.next ?? '-', `${num(s.added)} added this month`, true]]} />
      {added && <Saved title={`${fullName(added)} added`} onClose={() => setAdded(null)} link={<Link className="btn btn-primary" to="/inventory/supply">Add supply</Link>}>Product ID {added.code}. Its stock and prices come with the first supply.</Saved>}
      <Register tab={tab} onTab={setTab} tabs={[['', 'All products', s.all], ['here', 'In this branch', s.here], ['never', 'Never supplied', s.never], ['active', 'Active', s.active], ['inactive', 'Inactive', s.inactive]]} search={search} placeholder="Search product, description, ID..." filters={<GroupSelect value={group} onChange={setGroup} />}>
        <ListTable list={list} empty="No products match." rowClass={(p) => (p._id === added?._id ? 'is-new' : p.active ? '' : 'is-off')} columns={[
          { label: 'Product', sort: 'name', render: (p) => <Two top={p.name} sub={[p.code, p.description].filter(Boolean).join(' · ')} /> }, { label: 'Product group', render: (p) => p.group?.name ?? '-' },
          { label: 'In stock', num: true, render: (p) => (p.stock ? num(p.stock.quantity) : '-') }, { label: 'Selling price', num: true, render: (p) => (p.stock ? naira(p.stock.sellPrice) : '-') }, { label: 'Added', sort: 'createdAt', render: (p) => (p.createdAt ? dayText(p.createdAt.slice(0, 10)) : '-') },
          { label: 'Status', render: (p) => <label className="switch"><input type="checkbox" role="switch" aria-label={`${fullName(p)} is active`} checked={p.active} onChange={() => save(() => api(`/products/${p._id}`, { method: 'PUT', body: { ...bodyOf(p), active: !p.active } }))} /><i /><span>{p.active ? 'Active' : 'Inactive'}</span></label> },
          { key: 'Actions', label: '', render: (p) => <div className="acts"><RowButton icon={Pencil} onClick={() => setOpen({ product: p, mode: 'rename' })}>Rename</RowButton><RowButton icon={FolderInput} onClick={() => setOpen({ product: p, mode: 'group' })}>Change group</RowButton></div> },
        ]} />
      </Register>
      {open && <ProductDialog {...open} next={s.next} onClose={(p) => { if (p && !open.product) setAdded(p); setOpen(null); }} />}
    </Page>
  );
}

/* ---------- Supply ---------- */
const moneyText = (kobo) => typeMoney(fromKobo(kobo));
const pricesOf = (p) => ({ cost: moneyText(p.stock?.costPrice), sell: moneyText(p.stock?.sellPrice) });
const ProductPicker = ({ branch, group, ...rest }) => <Picker placeholder="Type a product name" path="/products" params={{ active: 'true', stock: 1, branch, group }} render={(p) => <><Two top={fullName(p)} sub={`${p.code} · ${p.group?.name}`} /><small>{p.stock ? `${num(p.stock.quantity)} in stock` : 'Never supplied'}</small></>} {...rest} />;
const supplyLine = (l) => ({ product: l._id, qty: Number(l.qty), costPrice: readMoney(l.cost), sellPrice: readMoney(l.sell) });

function SupplyDialog({ onClose, onSaved }) {
  const { user } = useSession();
  const groups = useGroups();
  const blank = { group: '', product: null, qty: '', cost: '', sell: '', waybill: '' };
  const [f, setF] = useState(blank);
  const { busy, error, save, fail } = useSave();
  const set = (patch) => setF({ ...f, ...patch });
  const p = f.product;
  const submit = async (e) => {
    e.preventDefault();
    if (!p) { fail('Choose the product first.'); return; }
    const line = supplyLine({ ...f, _id: p._id });
    const r = await save(() => api('/supply', { method: 'POST', body: { branch: user.branch.id, waybill: f.waybill, lines: [line] } }));
    if (r) onSaved({ batch: r.batch, text: `${num(line.qty)} of ${fullName(p)} added to ${user.branch.name}.` });
  };
  return (
    <Dialog area={`${user.branch.name} · ${dayText(today())}`} title="Add supply" intro="The quantity is added to stock, and the prices entered become the product's cost and selling price." onClose={onClose}><form className="form" onSubmit={submit}><Alert>{error}</Alert>
      <Field label="Product group" as="select" value={f.group} onChange={(e) => setF({ ...blank, waybill: f.waybill, group: e.target.value })}><Options blank="All groups" rows={groups.filter((g) => g.active)} /></Field>
      <ProductPicker label="Product" branch={user.branch.id} group={f.group} text={p && fullName(p)} onPick={(x) => set({ product: x, ...pricesOf(x) })} />
      {p && <p className="now is-wide">{p.stock ? <><span>In stock now: <b>{num(p.stock.quantity)}</b></span>{f.qty > 0 && <span>After this supply: <b>{num(p.stock.quantity + Number(f.qty))}</b></span>}<span>Selling at <b>{naira(p.stock.sellPrice)}</b></span></> : 'This is its first supply to this branch.'}</p>}
      <Field label="Quantity" type="number" min="1" step="1" required placeholder="0" value={f.qty} onChange={(e) => set({ qty: e.target.value })} /><Field label="Waybill or vehicle no." maxLength={100} value={f.waybill} onChange={(e) => set({ waybill: e.target.value })} />
      <MoneyBox label="Cost price" required value={f.cost} onChange={(cost) => set({ cost })} /><MoneyBox label="Selling price" required value={f.sell} onChange={(sell) => set({ sell })} />
      <div className="form-actions"><Button tone="plain" onClick={() => setF(blank)}><Eraser size={16} /> Clear</Button><Button type="submit" busy={busy}><Plus size={16} /> Add supply</Button></div></form></Dialog>
  );
}

/** A whole truckload at once. Every line is saved together. */
function BatchSupply({ onBack, onSaved }) {
  const { user } = useSession();
  const branches = useBranches();
  const groups = useGroups();
  const s = useGet('/supply/summary') ?? {};
  const { busy, error, save, fail } = useSave();
  const [branch, setBranch] = useState(user.branch.id);
  const [group, setGroup] = useState('');
  const [waybill, setWaybill] = useState('');
  const [lines, setLines] = useState([]);
  const [review, setReview] = useState(false);
  const change = (id, patch) => setLines(lines.map((l) => (l._id === id ? { ...l, ...patch } : l)));
  const pick = (p) => (lines.some((l) => l._id === p._id) ? fail(`${fullName(p)} is already on the list.`) : (fail(''), setLines([...lines, { ...p, qty: '', ...pricesOf(p) }])));
  const cost = (l) => Number(l.qty) * readMoney(l.cost);
  const total = lines.reduce((t, l) => t + cost(l), 0);
  const units = lines.reduce((t, l) => t + Number(l.qty), 0);
  const branchName = branches.find((b) => b._id === branch)?.name ?? user.branch.name;
  const submit = async () => {
    const r = await save(() => api('/supply', { method: 'POST', body: { branch, waybill, lines: lines.map(supplyLine) } }));
    if (r) onSaved({ batch: r.batch, text: `${plural(r.lines, 'product')} and ${plural(units, 'unit')} added to ${branchName}.` }); else setReview(false);
  };
  const money = (l, key, label) => <input aria-label={`${label} of ${fullName(l)}`} className="cell is-money" inputMode="decimal" required placeholder="0" value={l[key]} onChange={(e) => change(l._id, { [key]: typeMoney(e.target.value) })} />;
  return (
    <Page area="Inventory / Stock in" title="Add Batch Supply" intro="Receive a whole truckload at once: choose the branch, product group and vehicle, then list each product. Current prices fill in by themselves." actions={<Button tone="plain" onClick={onBack}><ArrowLeft size={16} /> Back to supplies</Button>}>
      <Stats items={[['Batches this month', num(s.batches), `${num(s.units)} units received`, true], ['Last batch', s.last?.ref ?? '-', s.last ? `${s.last.branch} · ${dayText(s.last.day)} · ${plural(s.last.products, 'product')}` : 'No batches yet'], ['Branches', num(user.isAdmin ? branches.length : 1), 'You can supply'], ['Product groups', num(s.groups), 'Active groups']]} />
      <Alert>{error}</Alert>
      <form className="register batch" aria-label="New batch" onSubmit={(e) => { e.preventDefault(); setReview(true); }}>
        <div className="batch-head"><h2>New batch</h2>
          <Field label="Branch" as="select" disabled={!user.isAdmin || lines.length > 0} hint={lines.length > 0 && user.isAdmin ? 'Remove the lines to change the branch.' : undefined} value={branch} onChange={(e) => setBranch(e.target.value)}><Options rows={branches} /></Field>
          <Field label="Product group" as="select" value={group} onChange={(e) => setGroup(e.target.value)}><Options blank="All groups" rows={groups.filter((g) => g.active)} /></Field>
          <Field label="Vehicle or waybill no." maxLength={100} placeholder="e.g. ABC 123 XY" value={waybill} onChange={(e) => setWaybill(e.target.value)} /></div>
        <div className="batch-add"><ProductPicker label="Add a product" branch={branch} group={group} onPick={pick} /></div>
        <Table rows={lines} empty="Choose the product group, then add the products on the truck." columns={[
          { label: '#', render: (l, i) => i + 1 }, { label: 'Product', render: (l) => <Two top={fullName(l)} sub={l.stock ? `${num(l.stock.quantity)} in stock now` : 'First supply to this branch'} /> },
          { label: 'Quantity', num: true, render: (l) => <input aria-label={`Quantity of ${fullName(l)}`} className="cell" type="number" min="1" step="1" required placeholder="0" value={l.qty} onChange={(e) => change(l._id, { qty: e.target.value })} /> },
          { label: 'Cost price (₦)', num: true, render: (l) => money(l, 'cost', 'Cost price') }, { label: 'Selling price (₦)', num: true, render: (l) => money(l, 'sell', 'Selling price') }, { label: 'Line cost', num: true, render: (l) => <b>{naira(cost(l))}</b> },
          { key: 'Remove', label: '', render: (l) => <button type="button" className="icon-btn is-danger" aria-label={`Remove ${fullName(l)}`} onClick={() => setLines(lines.filter((x) => x !== l))}><Trash2 size={16} /></button> },
        ]} />
        <div className="batch-foot"><div className="batch-sum"><div><span>Products</span><strong>{num(lines.length)}</strong></div><div><span>Units</span><strong>{num(units)}</strong></div><div><span>Total cost</span><strong>{naira(total)}</strong></div></div><Button type="submit" disabled={!lines.length}><Check size={16} /> Review & add stock</Button></div>
      </form>
      {review && <Dialog wide area="Confirm stock entry" title="Add this batch?" intro="Check the lines below. Every product is added together; if anything fails, nothing is saved." onClose={() => setReview(false)}>
        <div className="meta-grid">{[['Branch', branchName], ['Vehicle', waybill || '-'], ['Units', num(units)], ['Total cost', naira(total)]].map(([k, x]) => <div key={k}><span>{k}</span><strong>{x}</strong></div>)}</div>
        <div className="review"><Table rows={lines} columns={[{ label: 'Product', render: (l) => <Two top={fullName(l)} /> }, { label: 'Quantity', num: true, render: (l) => num(Number(l.qty)) }, { label: 'Cost', num: true, render: (l) => naira(readMoney(l.cost)) }, { label: 'Selling', num: true, render: (l) => <span className={readMoney(l.sell) < readMoney(l.cost) ? 'owing' : ''}>{naira(readMoney(l.sell))}</span> }, { label: 'Line cost', num: true, render: (l) => naira(cost(l)) }]} /></div>
        <div className="form-actions"><Button tone="plain" onClick={() => setReview(false)}>Back</Button><Button busy={busy} onClick={submit}><Check size={16} /> Add to stock</Button></div></Dialog>}
    </Page>
  );
}

/** Add Supply lists this branch's supplies with the form on top; Supply Logs is the same list for any dates, branch and staff member. */
function Supplies({ log, intro, actions, children, fresh }) {
  const { user } = useSession();
  const search = useSearch();
  const [f, setF] = useState({ branch: log && user.isAdmin ? '' : user.branch.id, staff: '' });
  const [range, setRange] = useState(() => ({ from: `${today().slice(0, 4)}-01-01`, to: today() }));
  const list = useList('/stock-moves', { type: 'Supply', q: search.q, ...f, ...(log && range) });
  const s = list.data?.stats ?? {};
  return (
    <Page area="Inventory / Stock in" title={log ? 'Supply Logs' : 'Add Supply'} intro={intro} actions={actions}>
      <Stats items={[['Supplies', num(s.all), log ? 'In this period' : `${num(s.today)} today`], ['Products', num(s.products), 'Different products supplied'], ['Quantity received', num(s.in), 'Units in these supplies', !user.isAdmin], ...(user.isAdmin ? [['Value at cost', naira(s.value), 'Quantity × cost price', true]] : [])]} />
      {children}
      <Register tab="" onTab={() => {}} tabs={[['', 'All supplies', s.all]]} search={search} placeholder="Search product, batch, staff..." filters={log && <>
        {user.isAdmin && <BranchSelect value={f.branch} onChange={(branch) => setF({ ...f, branch })} />}<select aria-label="Staff" value={f.staff} onChange={(e) => setF({ ...f, staff: e.target.value })}><Options blank="All staff" rows={list.data?.staff ?? []} /></select><DateRange {...range} onChange={setRange} /></>}>
        <ListTable list={list} empty={log ? 'No supplies in this period.' : 'No supplies match.'} rowClass={(m) => (fresh && m.ref === fresh ? 'is-new' : '')} columns={[
          { label: 'Date', sort: 'day', render: (m) => <Two top={dayText(m.day)} sub={timeText(m.createdAt)} /> }, { label: 'Product', render: (m) => <Two top={fullName(m.product)} sub={m.product?.code} /> }, { label: 'Product group', render: (m) => m.product?.group?.name ?? '-' },
          { label: 'Batch', sort: 'ref', render: (m) => <Two top={m.ref} sub={m.reason && `Waybill ${m.reason}`} /> }, { label: 'Quantity', sort: 'delta', num: true, render: (m) => num(m.delta) },
          ...(user.isAdmin ? [{ label: 'Cost price', sort: 'costPrice', num: true, render: (m) => naira(m.costPrice) }] : []), { label: 'Selling price', sort: 'sellPrice', num: true, render: (m) => naira(m.sellPrice) },
          ...(user.isAdmin ? [{ label: 'Value at cost', num: true, render: (m) => <b>{naira(m.delta * m.costPrice)}</b> }] : []), ...(log ? [{ label: 'Branch', render: (m) => m.branch?.name }] : []), { label: 'By', render: (m) => m.staff?.name },
        ]} />
      </Register>
    </Page>
  );
}
export function AddSupply() {
  const { user } = useSession();
  const [view, setView] = useState('');
  const [saved, setSaved] = useState(null);
  const done = (x) => { setSaved(x); setView(''); };
  if (view === 'batch') return <BatchSupply onBack={() => setView('')} onSaved={done} />;
  return (
    <Supplies intro={`Record stock received into ${user.branch.name}. The latest supplies are listed below.`} fresh={saved?.batch} actions={<><Button tone="plain" onClick={() => setView('batch')}><Truck size={18} /> Add batch supply</Button><Button onClick={() => setView('one')}><Plus size={18} /> Add supply</Button></>}>
      {saved && <Saved title={`Batch ${saved.batch} received`} onClose={() => setSaved(null)}>{saved.text}</Saved>}
      {view === 'one' && <SupplyDialog onClose={() => setView('')} onSaved={done} />}
    </Supplies>
  );
}

/* ---------- Stock ledger ---------- */
const MOVES = { Supply: 'Supplies', Sale: 'Sales', 'Cancelled sale': 'Cancellations', 'Invoice edit': 'Invoice edits', Correction: 'Quantity updates' };
const MOVE_TONE = { Supply: 'payment', Sale: 'invoice' };
function StockLedger() {
  const { user } = useSession();
  const search = useSearch();
  const [tab, setTab] = useState('');
  const [product, setProduct] = useState(null);
  const [branch, setBranch] = useState(user.isAdmin ? '' : user.branch.id);
  const [range, setRange] = useState(() => ({ from: today(), to: today() }));
  const list = useList('/stock-moves', { q: search.q, tab, product: product?._id, branch, ...range });
  const branchName = useBranches().find((b) => b._id === branch)?.name ?? 'every branch';
  const s = list.data?.stats ?? {};
  return (
    <Page area="Inventory / Stock" title="Stock Ledger" intro={`Every stock movement in ${branchName}: sales, cancellations, invoice edits, supplies and quantity updates, with the stock before and after.`}>
      <Stats items={[['Movements', num(s.all), range.from === range.to ? dayText(range.from) : `${dayText(range.from)} to ${dayText(range.to)}`], ['Stock in', <span key="i" className="credit">+{num(s.in)}</span>, 'Supplies, cancellations, returns'], ['Stock out', <span key="o" className="owing">−{num(s.out)}</span>, 'Sales and reductions'], ['Products moved', num(s.products), product ? fullName(product) : 'Different products', true]]} />
      <Register tab={tab} onTab={setTab} tabs={[['', 'All', s.all], ...Object.entries(MOVES).filter(([k]) => s.types?.[k] || k === tab).map(([k, label]) => [k, label, s.types?.[k] ?? 0])]} search={search} placeholder="Search product, reference, staff..." filters={<>
        <Picker label="Product" placeholder="All products" path="/products" params={{}} text={product && fullName(product)} onPick={setProduct} render={(p) => <Two top={fullName(p)} sub={p.code} />} />{product && <button type="button" className="chip" onClick={() => setProduct(null)}>All products</button>}
        {user.isAdmin && <BranchSelect value={branch} onChange={setBranch} />}<DateRange {...range} onChange={setRange} /></>}>
        <ListTable list={list} empty="No stock movements match. Try other dates." columns={[
          { label: 'When', sort: 'day', render: (m) => <Two top={dayText(m.day)} sub={timeText(m.createdAt)} /> }, { label: 'Product', render: (m) => <Two top={fullName(m.product)} sub={`${m.product?.code} · ${m.branch?.name}`} /> },
          { label: 'Movement', render: (m) => <span className={`kind is-${MOVE_TONE[m.type] ?? 'other'}`}>{m.type}</span> }, { label: 'Reference', sort: 'ref', render: (m) => <Two top={m.ref || '-'} sub={m.reason} /> },
          { label: 'Change', sort: 'delta', num: true, render: (m) => <b className={m.delta < 0 ? 'owing' : 'credit'}>{m.delta > 0 ? '+' : '−'}{num(Math.abs(m.delta))}</b> }, { label: 'Before → After', num: true, render: (m) => <>{num(m.quantityAfter - m.delta)} → <b>{num(m.quantityAfter)}</b></> }, { label: 'By', render: (m) => m.staff?.name },
        ]} />
      </Register>
    </Page>
  );
}
export const StockMoves = ({ supply }) => (supply ? <Supplies log intro="Every batch received, by branch and staff member." /> : <StockLedger />);

/* ---------- View stock ---------- */
const level = (s) => (s.quantity === 0 ? ['off', 'Out of stock'] : s.quantity <= s.reorderLevel ? ['warn', 'Running low'] : ['ok', 'In stock']);
export function ViewStock({ adjust }) {
  return adjust ? <UpdateQuantity /> : <StockList />;
}
function StockList() {
  const { user } = useSession();
  const search = useSearch();
  const [tab, setTab] = useState('');
  const [f, setF] = useState({ group: '', branch: user.isAdmin ? '' : user.branch.id });
  const list = useList('/stock', { q: search.q, level: tab, ...f });
  const { all, low = 0, out = 0, cost, worth } = list.data?.stats ?? {};
  const fine = all === undefined ? undefined : all - low - out;
  return (
    <Page area="Inventory / Stock" title="View Stock" intro="Quantity and price of every product in every store.">
      <Stats items={[['Products', num(all), 'One for each store that stocks it'], ['Low or out of stock', num(low + out), `${num(low)} low · ${num(out)} out of stock`], ...(user.isAdmin ? [['Stock value at cost', naira(cost), 'Quantity in stock × cost price'], ['Stock value at selling price', naira(worth), `Margin ${naira((worth ?? 0) - (cost ?? 0))}`, true]] : [['In stock', num(fine), 'Above the reorder level', true]])]} />
      <Register tab={tab} onTab={setTab} tabs={[['', 'All products', all], ['in', 'In stock', fine], ['low', 'Low', low], ['out', 'Out of stock', out]]} search={search} placeholder="Search product, size, group or code..."
        filters={<><GroupSelect value={f.group} onChange={(group) => setF({ ...f, group })} /><BranchSelect value={f.branch} onChange={(branch) => setF({ ...f, branch })} /></>}>
        <ListTable list={list} empty="No stock records match." columns={[
          { label: 'Product', sort: 'product.name', render: (s) => <Two top={fullName(s.product)} sub={`${s.product.code} · ${s.branch.name}`} /> }, { label: 'Product group', render: (s) => s.group.name },
          { label: 'Quantity', sort: 'quantity', num: true, render: (s) => <b className={s.quantity <= s.reorderLevel ? 'owing' : ''}>{num(s.quantity)}</b> }, { label: 'Status', render: (s) => <><Badge tone={level(s)[0]}>{level(s)[1]}</Badge></> }, { label: 'Reorder at', num: true, render: (s) => num(s.reorderLevel) },
          ...(user.isAdmin ? [{ label: 'Cost price', sort: 'costPrice', num: true, render: (s) => naira(s.costPrice) }] : []), { label: 'Selling price', sort: 'sellPrice', num: true, render: (s) => naira(s.sellPrice) },
          ...(user.isAdmin ? [{ label: 'Value at cost', num: true, render: (s) => naira(s.quantity * s.costPrice) }] : []),
        ]} />
      </Register>
    </Page>
  );
}

/** The product group and branch boxes above the quantity and price lists. */
function PickBar({ group, onGroup, branch, onBranch, blank }) {
  const { user } = useSession();
  const branches = useBranches();
  return (
    <div className="pick-bar">
      <Field label="Product group" as="select" value={group} onChange={(e) => onGroup(e.target.value)}>{blank && <option value="">{blank}</option>}<option value="all">All products</option>{useGroups().map((g) => <option key={g._id} value={g._id}>{g.name} ({num(g.products)})</option>)}</Field>
      <Field label="Branch" as="select" disabled={!user.isAdmin} value={branch} onChange={(e) => onBranch(e.target.value)}><Options rows={branches} /></Field>
    </div>
  );
}
const leave = (n) => !n || window.confirm(`${plural(n, 'change')} not saved yet. Leave without saving?`);
const useLeaveWarning = (dirty) => useEffect(() => {
  if (!dirty) return undefined;
  const warn = (e) => e.preventDefault();
  window.addEventListener('beforeunload', warn);
  return () => window.removeEventListener('beforeunload', warn);
}, [dirty]);
/** Enter moves to the same box in the next row. */
const enterNext = (e) => {
  if (e.key !== 'Enter') return;
  e.preventDefault();
  const boxes = [...e.currentTarget.closest('tbody').querySelectorAll(`[data-col="${e.currentTarget.dataset.col}"]`)];
  boxes[boxes.indexOf(e.currentTarget) + 1]?.focus();
};

/* ---------- Update quantity ---------- */
const REASONS = ['Stock count', 'Damaged / broken', 'Lost / stolen', 'Returned to supplier', 'Used in the shop', 'Extra stock found', 'Wrong entry corrected', 'Other'];
function UpdateQuantity() {
  const { user } = useSession();
  const search = useSearch();
  const [tab, setTab] = useState('');
  const [f, setF] = useState({ group: 'all', branch: user.branch.id });
  const [reason, setReason] = useState(REASONS[0]);
  const [edits, setEdits] = useState({});   // stock id -> the row as it was when counted, and the text typed
  const [ask, setAsk] = useState(false);
  const { busy, error, done, save } = useSave();
  const mine = tab === 'changed';
  const list = useList('/stock', { q: search.q, level: mine ? '' : tab, branch: f.branch, group: f.group === 'all' ? '' : f.group, limit: 50 });
  const { all, low, out } = list.data?.stats ?? {};
  const counted = Object.values(edits).filter((e) => e.text !== '');
  const changed = counted.filter((e) => Number(e.text) !== e.quantity);
  const wrong = counted.some((e) => !/^\d{1,7}$/.test(e.text));
  useLeaveWarning(changed.length > 0);
  const move = (patch) => { if (leave(changed.length)) { setEdits({}); setF({ ...f, ...patch }); } };
  const diff = (s) => { const e = edits[s._id]; return e && e.text !== '' ? Number(e.text) - e.quantity : null; };
  const change = (n) => (n === null || Number.isNaN(n) ? '' : n === 0 ? <span className="muted">Same</span> : <b className={n < 0 ? 'owing' : 'credit'}>{n > 0 ? '+' : '−'}{num(Math.abs(n))}</b>);
  const submit = async () => {
    const body = { reason, rows: changed.map((e) => ({ id: e._id, was: e.quantity, counted: Number(e.text) })) };
    const ok = await save(() => api('/stock/count', { method: 'POST', body }).catch((err) => {
      if (err.data?.moved) { const now = new Map(err.data.moved.map((m) => [m.id, m.quantity])); setEdits((old) => Object.fromEntries(Object.entries(old).map(([id, e]) => [id, now.has(id) ? { ...e, quantity: now.get(id), moved: true } : e]))); list.refetch(); }
      throw err;
    }), (r) => `${plural(r.updated, 'product')} updated. Each change is in the Stock Ledger.`);
    setAsk(false);
    if (ok) { setEdits({}); if (mine) setTab(''); }
  };
  const columns = [
    { label: 'Product', sort: 'product.name', render: (s) => <Two top={fullName(s.product)} sub={s.product.code} /> }, { label: 'Product group', render: (s) => s.group.name },
    { label: 'In stock now', sort: 'quantity', num: true, render: (s) => { const q = edits[s._id]?.quantity ?? s.quantity; return <><b className={q <= 0 ? 'owing' : ''}>{num(q)}</b>{edits[s._id]?.moved && <span className="row-state is-wait">Changed meanwhile</span>}</>; } },
    { label: 'Counted', num: true, render: (s) => { const text = edits[s._id]?.text ?? ''; return <input aria-label={`Counted quantity of ${fullName(s.product)}`} className={`cell ${text && !/^\d{1,7}$/.test(text) ? 'is-bad' : ''}`} data-col="count" inputMode="numeric" placeholder="-" value={text} onKeyDown={enterNext} onChange={(e) => setEdits({ ...edits, [s._id]: { ...(edits[s._id] ?? s), text: e.target.value.trim() } })} />; } },
    { label: 'Change', num: true, render: (s) => change(diff(s)) },
  ];
  const rowClass = (s) => (diff(s) ? 'is-changed' : '');
  return (
    <Page area="Inventory / Stock count" title="Update Product Quantity" intro="Type the counted quantity of as many products as you like, then save them together. Every change is kept in the Stock Ledger with its reason.">
      <PickBar {...f} onGroup={(group) => move({ group })} onBranch={(branch) => move({ branch })} />
      <Alert>{error}</Alert><Alert kind="ok">{done}</Alert>
      <Register tab={tab} onTab={setTab} tabs={[['', 'All', all], ['low', 'Low', low], ['out', 'Out of stock', out], ['changed', 'Changed', changed.length]]} search={search} placeholder="Search product, group, ID..." tools={<>
        <Field label="Reason for these changes" as="select" value={reason} onChange={(e) => setReason(e.target.value)}>{REASONS.map((r) => <option key={r}>{r}</option>)}</Field><Button tone="plain" disabled={!counted.length} onClick={() => setEdits({})}><Undo2 size={16} /> Clear unsaved</Button>
        <div className="tool-end"><span aria-live="polite" className={changed.length ? 'is-dirty' : ''}>{wrong ? 'Use whole numbers only' : changed.length ? `${plural(changed.length, 'change')} not saved` : 'No changes yet'}</span><Button disabled={!changed.length || wrong} onClick={() => setAsk(true)}><Check size={16} /> Save all</Button></div></>}>
        {mine ? <Table rows={changed} columns={columns.map(({ sort, ...c }) => c)} rowClass={rowClass} empty="Nothing changed yet." /> : <ListTable list={list} empty="No products match." rowClass={rowClass} columns={columns} />}
      </Register>
      {ask && <Dialog area={changed[0]?.branch.name} title="Save these quantities?" intro={`${plural(changed.length, 'product')} · Reason: ${reason}`} onClose={() => setAsk(false)}>
        <div className="review"><Table rows={changed} columns={[{ label: 'Product', render: (e) => <Two top={fullName(e.product)} /> }, { label: 'Now', num: true, render: (e) => num(e.quantity) }, { label: 'Counted', num: true, render: (e) => num(Number(e.text)) }, { label: 'Change', num: true, render: (e) => change(Number(e.text) - e.quantity) }]} /></div>
        <div className="form-actions"><Button tone="plain" onClick={() => setAsk(false)}>Back</Button><Button busy={busy} onClick={submit}><Check size={16} /> Save quantities</Button></div></Dialog>}
    </Page>
  );
}

/* ---------- Prices ---------- */
const ROUND = [1, 10, 50, 100];
const priceBody = (e) => ({ id: e._id, costPrice: readMoney(e.cost), sellPrice: readMoney(e.sell), reorderLevel: Number(e.reorder) || 0 });
export function Prices() {
  const { user } = useSession();
  const search = useSearch();
  const [f, setF] = useState({ group: '', branch: user.branch.id });
  const [bulk, setBulk] = useState({ field: 'sell', pct: '', round: '10' });
  const [edits, setEdits] = useState({});    // rows not saved yet
  const [notes, setNotes] = useState({});    // "Saved" or an error, next to a row
  const edited = useRef(edits);
  const timers = useRef({});
  const { busy, error, done, save, fail } = useSave();
  const list = useList('/stock', { q: search.q, branch: f.branch, group: f.group === 'all' ? '' : f.group, limit: 100 }, { enabled: Boolean(f.group) });
  const rows = list.data?.items ?? [];
  const waiting = Object.values(edits);
  useLeaveWarning(waiting.length > 0);
  const keep = (next) => { edited.current = next; setEdits(next); };
  const without = (ids) => Object.fromEntries(Object.entries(edited.current).filter(([id]) => !ids.includes(id)));
  const note = (ids, value) => setNotes((old) => ({ ...old, ...Object.fromEntries(ids.map((id) => [id, value])) }));
  const stopTimers = () => { Object.values(timers.current).forEach(clearTimeout); timers.current = {}; };
  const saved = (s) => ({ _id: s._id, cost: moneyText(s.costPrice), sell: moneyText(s.sellPrice), reorder: String(s.reorderLevel) });
  const valueOf = (s) => edits[s._id] ?? saved(s);
  /** Sends the rows, then drops only those that were not typed in again meanwhile. */
  const send = async (list_) => {
    const ids = list_.map((e) => e._id);
    if (list_.some((e) => !readMoney(e.sell))) { note(ids.filter((id) => !readMoney(edited.current[id]?.sell)), { bad: 'Enter a selling price above zero' }); return false; }
    for (let i = 0; i < list_.length; i += 200) {
      const part = list_.slice(i, i + 200);
      await api('/prices', { method: 'PUT', body: { rows: part.map(priceBody) } });
      const same = part.filter((e) => edited.current[e._id] === e).map((e) => e._id);
      note(same, { ok: 'Saved' });
      await list.refetch();
      keep(without(same));
    }
    return true;
  };
  const type = (s, patch) => {
    const row = { ...(edited.current[s._id] ?? saved(s)), ...patch };
    keep({ ...edited.current, [s._id]: row });
    note([s._id], null);
    clearTimeout(timers.current[s._id]);
    timers.current[s._id] = setTimeout(() => { const now = edited.current[s._id]; if (now) send([now]).catch((e) => note([s._id], { bad: e.message })); }, 1000);
  };
  const saveAll = async () => { stopTimers(); const n = waiting.length; if (waiting.some((e) => !readMoney(e.sell))) { fail('Every selling price must be above zero.'); return; } await save(() => send(waiting), `${plural(n, 'product')} saved.`); };
  const undo = () => { stopTimers(); keep({}); setNotes({}); };
  const apply = () => {
    const pct = Number(bulk.pct); const step = Number(bulk.round) * 100;
    if (!pct || pct <= -100) { fail('Enter a percentage, for example 10 or -5.'); return; }
    fail(''); stopTimers();
    const up = (text) => moneyText(Math.round((readMoney(text) * (100 + pct)) / 100 / step) * step);
    keep({ ...edited.current, ...Object.fromEntries(rows.map((s) => { const e = edited.current[s._id] ?? saved(s); return [s._id, { ...e, ...(bulk.field !== 'sell' && { cost: up(e.cost) }), ...(bulk.field !== 'cost' && { sell: up(e.sell) }) }]; })) });
  };
  const move = (patch) => { if (leave(waiting.length)) { undo(); setF({ ...f, ...patch }); } };
  const timersNow = timers.current;
  useEffect(() => () => Object.values(timersNow).forEach(clearTimeout), [timersNow]);
  const cell = (s, key, label) => <input aria-label={`${label} of ${fullName(s.product)}`} className={`cell is-money ${key === 'sell' && !readMoney(valueOf(s).sell) ? 'is-bad' : ''}`} data-col={key} inputMode="decimal" value={valueOf(s)[key]} onKeyDown={enterNext} onChange={(e) => type(s, { [key]: typeMoney(e.target.value) })} />;
  const margin = (s) => { const c = readMoney(valueOf(s).cost); const p = readMoney(valueOf(s).sell); return c ? <span className={p < c ? 'owing' : ''}>{naira(p - c)} ({num(Math.round(((p - c) / c) * 1000) / 10)}%)</span> : '-'; };
  const state = (s) => { const n = notes[s._id]; return n?.bad ? <span className="row-state is-err">{n.bad}</span> : edits[s._id] ? <span className="row-state is-wait">Not saved yet</span> : n?.ok ? <span className="row-state">{n.ok}</span> : null; };
  return (
    <Page area="Inventory / Prices" title="Batch Prices Update" intro="Change the cost and selling prices of a product group in one branch. A price you type is saved on its own as soon as you stop typing.">
      <PickBar {...f} blank="Choose a product group" onGroup={(group) => move({ group })} onBranch={(branch) => move({ branch })} />
      <Alert>{error}</Alert><Alert kind="ok">{done}</Alert>
      {!f.group ? <section className="register"><div className="report-empty">Choose a product group to see and change its prices.</div></section> : (
        <Register tab="" onTab={() => {}} tabs={[['', 'Products', list.data?.total]]} search={search} placeholder="Search product..." tools={<>
          <Field label="Change" as="select" value={bulk.field} onChange={(e) => setBulk({ ...bulk, field: e.target.value })}><option value="sell">Selling prices</option><option value="cost">Cost prices</option><option value="both">Both</option></Field>
          <Field label="By (%)" type="number" step="any" placeholder="e.g. 10 or -5" value={bulk.pct} onChange={(e) => setBulk({ ...bulk, pct: e.target.value })} /><Field label="Round to" as="select" value={bulk.round} onChange={(e) => setBulk({ ...bulk, round: e.target.value })}>{ROUND.map((n) => <option key={n} value={n}>₦{n}</option>)}</Field>
          <Button tone="plain" title="Fills in the new prices for the products shown. Press Save all to keep them." onClick={apply}><WandSparkles size={16} /> Apply to the list</Button><Button tone="plain" disabled={!waiting.length} onClick={undo}><Undo2 size={16} /> Undo unsaved</Button>
          <div className="tool-end"><span aria-live="polite" className={waiting.length ? 'is-dirty' : ''}>{waiting.length ? `${plural(waiting.length, 'product')} not saved` : 'All prices saved'}</span><Button busy={busy} disabled={!waiting.length} onClick={saveAll}><Check size={16} /> Save all</Button></div></>}>
          <ListTable list={list} empty="No products match." rowClass={(s) => (edits[s._id] ? 'is-changed' : '')} columns={[
            { label: 'Product', sort: 'product.name', render: (s) => <Two top={fullName(s.product)} sub={s.product.code} /> }, { label: 'In stock', sort: 'quantity', num: true, render: (s) => num(s.quantity) },
            { label: 'Cost price (₦)', num: true, render: (s) => cell(s, 'cost', 'Cost price') }, { label: 'Selling price (₦)', num: true, render: (s) => cell(s, 'sell', 'Selling price') },
            { label: 'Reorder at', num: true, render: (s) => <input aria-label={`Reorder level of ${fullName(s.product)}`} className="cell" data-col="reorder" type="number" min="0" step="1" value={valueOf(s).reorder} onKeyDown={enterNext} onChange={(e) => type(s, { reorder: e.target.value })} /> }, { label: 'Margin', num: true, render: (s) => <>{margin(s)}{state(s)}</> },
          ]} />
        </Register>)}
    </Page>
  );
}

/* ---------- Storekeeper groups ---------- */
function StoreGroupDialog({ group, onClose }) {
  const [name, setName] = useState(group?.name ?? '');
  const { busy, error, save } = useSave();
  const submit = async (e) => { e.preventDefault(); if (await save(() => api(group ? `/store-groups/${group._id}` : '/store-groups', { method: group ? 'PUT' : 'POST', body: group ? { name } : { name, groups: [] } }))) onClose(); };
  return (
    <Dialog area={group ? group.name : 'New storekeeper group'} title={group ? 'Rename storekeeper group' : 'Add storekeeper group'} intro="Name it after what its storekeeper keeps, for example Tiles, or Pipe and Tank." onClose={onClose}>
      <form className="form" onSubmit={submit}><Alert>{error}</Alert><Field wide label="Storekeeper group name" required minLength={2} maxLength={120} value={name} onChange={(e) => setName(e.target.value)} /><Foot onClose={onClose} busy={busy}>{group ? 'Save name' : 'Add group'}</Foot></form>
    </Dialog>
  );
}
export function StoreGroups() {
  const search = useSearch();
  const groups = useGroups();
  const stores = useGet('/store-groups') ?? [];
  const [tab, setTab] = useState('');
  const [open, setOpen] = useState(null);
  const [savedRow, setSavedRow] = useState('');
  const { busy, error, save } = useSave();
  const sets = { '': groups, placed: groups.filter((g) => g.storeGroup), others: groups.filter((g) => !g.storeGroup) };
  const assign = async (g, storeGroup) => { setSavedRow(''); if (await save(() => api(`/product-groups/${g._id}/store-group`, { method: 'PUT', body: { storeGroup: storeGroup || null } }))) setSavedRow(g._id); };
  const remove = async () => { if (await save(() => api(`/store-groups/${open.remove._id}`, { method: 'DELETE' }))) setOpen(null); };
  const chips = (list, empty) => <div className="tags">{list.slice(0, 12).map((g) => <span key={g._id}>{g.name}</span>)}{list.length > 12 && <em>and {num(list.length - 12)} more</em>}{!list.length && <em>{empty}</em>}</div>;
  return (
    <Page area="Inventory / Storekeepers" title="Storekeeper Groups" intro="Each storekeeper collects certain product groups. Name the storekeeper groups, then choose the group of every product group. The storekeeper's copy of an invoice lists the items this way." actions={<Button onClick={() => setOpen({ edit: true })}><Plus size={18} /> Add storekeeper group</Button>}>
      <Stats items={[['Storekeeper groups', num(stores.length), 'Plus “Others” for the rest'], ['Product groups placed', num(sets.placed.length), `of ${plural(groups.length, 'product group')}`], ['In “Others”', num(sets.others.length), 'Product groups in no storekeeper group', true]]} />
      {!open && <Alert>{error}</Alert>}
      <div className="store-cards">
        {stores.map((s) => { const list = groups.filter((g) => g.storeGroup?._id === s._id); return (
          <article className="store-card" key={s._id}><h2>{s.name} <small>{plural(list.length, 'product group')}</small></h2><p>Its storekeeper collects these items.</p>{chips(list, 'No product group yet: choose this group for product groups below.')}
            <div className="links"><RowButton icon={Pencil} onClick={() => setOpen({ edit: true, group: s })}>Rename</RowButton><button type="button" className="undo" onClick={() => setOpen({ remove: s, n: list.length })}><Trash2 size={14} /> Delete</button></div></article>); })}
        <article className="store-card is-others"><h2>Others <small>{plural(sets.others.length, 'product group')}</small></h2><p>Every product group that is in no storekeeper group.</p>{chips(sets.others, 'None')}</article>
      </div>
      <Register tab={tab} onTab={setTab} tabs={[['', 'All product groups', groups.length], ['placed', 'In a group', sets.placed.length], ['others', 'Others', sets.others.length]]} search={search} placeholder="Search product group...">
        <LocalTable rows={sets[tab]} search={search} fields={['name', 'storeGroup.name']} empty="No product groups match." columns={[
          { label: 'Product group', sort: 'name', render: (g) => <b>{g.name}</b> }, { label: 'Products', sort: 'products', num: true, render: (g) => num(g.products) }, { label: 'Status', render: (g) => <Badge tone={g.active ? 'ok' : 'off'}>{g.active ? 'Active' : 'Deactivated'}</Badge> },
          { label: 'Storekeeper group', sort: 'storeGroup.name', render: (g) => <><select aria-label={`Storekeeper group for ${g.name}`} disabled={busy} value={g.storeGroup?._id ?? ''} onChange={(e) => assign(g, e.target.value)}><Options blank="Others" rows={stores} /></select>{savedRow === g._id && <span className="saved-tick" role="status"><Check size={14} /> Saved</span>}</> },
        ]} />
      </Register>
      {open?.edit && <StoreGroupDialog group={open.group} onClose={() => setOpen(null)} />}
      {open?.remove && <Dialog area="Storekeeper group" title={`Delete ${open.remove.name}?`} intro={open.n ? `Its ${plural(open.n, 'product group')} move to Others. No product or stock is changed.` : 'It has no product groups.'} onClose={() => setOpen(null)}><Alert>{error}</Alert><div className="form-actions"><Button tone="plain" onClick={() => setOpen(null)}>Keep it</Button><Button tone="danger" busy={busy} onClick={remove}>Delete group</Button></div></Dialog>}
    </Page>
  );
}
