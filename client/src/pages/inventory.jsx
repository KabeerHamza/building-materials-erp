import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { Icon } from '../components/icon.jsx';
import { Act, Alert, Badge, BranchField, BranchSelect, Button, ClearButton, Dialog, Field, ListTable, LocalTable, MoneyBox, Page, Picker, readMoney, Register, ReportEmpty, ReportForm, Saved, span, Stats, Table, Two, useBranches, useList, useSave, useSearch } from '../components/ui.jsx';
import { api, query } from '../lib/api.js';
import { count, dayText, dmy, fromKobo, naira, num, timeText, today, typeMoney } from '../lib/format.js';
import { useSession } from '../lib/session.jsx';
import { fullName, idLine, stockLevel } from '../lib/stock.js';

const useGet = (path, enabled = true) => useQuery({ queryKey: [path], queryFn: () => api(path), enabled }).data;
const useGroups = () => useGet('/product-groups') ?? [];
const Options = ({ blank, rows }) => <>{blank !== undefined && <option value="">{blank}</option>}{rows.map((r) => <option key={r._id} value={r._id}>{r.name}</option>)}</>;
const GroupSelect = ({ value, onChange }) => <select aria-label="Product group" value={value} onChange={(e) => onChange(e.target.value)}><Options blank="All product groups" rows={useGroups()} /></select>;
const Foot = ({ onClose, busy, children }) => <div className="form-actions"><Button tone="plain" onClick={onClose}>Cancel</Button><Button type="submit" busy={busy}><Icon name="check" /> {children}</Button></div>;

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
    <Page area="Inventory / Product groups" title="Add Product Group" intro="The groups products are filed under. Add a group, or rename or deactivate one from its row." actions={<Button onClick={() => setOpen({})}><Icon name="plus" /> Add product group</Button>}>
      <Stats items={[['Product groups', num(all.length), `${num(sets.active.length)} active`], ['Products', num(sum('products')), 'Filed under these groups'], ['Empty groups', num(all.filter((g) => !g.products).length), 'No products yet', !user.isAdmin], ...(user.isAdmin ? [['Stock value at cost', naira(sum('cost')), `All groups, ${user.branch.name}`, true]] : [])]} />
      {saved && <Saved title={`${saved} saved`} onClose={() => setSaved('')}>It can be chosen for products now.</Saved>}
      <Register tab={tab} onTab={setTab} tabs={[['', 'All groups', all.length], ['active', 'Active', sets.active.length], ['off', 'Deactivated', sets.off.length]]} search={search} placeholder="Search product group...">
        {!groups ? <p className="loading">Loading...</p> : <LocalTable rows={sets[tab]} search={search} start="name" fields={['name', 'storeGroup.name']} empty="No product groups match." rowClass={(g) => (g.active ? '' : 'is-faded')} columns={[
          { label: 'Product group', sort: 'name', render: (g) => <Two top={g.name} sub={`Storekeeper: ${g.storeGroup?.name ?? 'Others'}`} /> }, { label: 'Products', sort: 'products', num: true, render: (g) => num(g.products) },
          ...(user.isAdmin ? [{ label: 'Stock value at cost', sort: 'cost', num: true, render: (g) => naira(g.cost) }] : []), { label: 'Added', sort: 'createdAt', render: (g) => dmy(g.createdAt) },
          { label: 'Status', sort: 'active', render: (g) => <Badge tone={g.active ? 'ok' : 'off'}>{g.active ? 'Active' : 'Deactivated'}</Badge> }, { key: 'Rename', label: '', render: (g) => <Act icon="pencil" onClick={() => setOpen({ group: g })}>Rename</Act> },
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
      <div className="form-actions">{product ? <Button tone="plain" onClick={() => onClose()}>Cancel</Button> : <ClearButton onClick={() => setF(blank)} />}<Button type="submit" busy={busy}><Icon name={product ? 'check' : 'plus'} /> {words[2]}</Button></div></form></Dialog>
  );
}
export function Products() {
  const search = useSearch();
  const [tab, setTab] = useState('');
  const [group, setGroup] = useState('');
  const [open, setOpen] = useState(null);
  const [added, setAdded] = useState(null);
  const { error, save } = useSave();
  const list = useList('/products', { q: search.q, group, tab, stock: 1 }, 'name');
  const s = useGet('/products/summary') ?? {};
  return (
    <Page area="Inventory / Products" title="Add Products" intro="Every product in the catalogue. Add a new one, rename a product, or switch it off: an inactive product stays here but is hidden from supply, sales and stock pages." actions={<Button onClick={() => setOpen({})}><Icon name="plus" /> Add product</Button>}>
      <Alert>{error}</Alert>
      <Stats items={[['Products', num(s.all), `${num(s.active)} active · ${num(s.inactive)} inactive`], ['Product groups', num(s.groups), 'Groups products are filed under'], ['Never supplied', num(s.never), 'No stock record in this branch yet'], ['Next product ID', s.next ?? '-', `${num(s.added)} added this month`, true]]} />
      {added && <Saved title={`${fullName(added)} added`} onClose={() => setAdded(null)} link={<Link className="btn btn-primary" to="/inventory/supply">Add supply</Link>}>Product ID {added.code}. Its stock and prices come with the first supply.</Saved>}
      <Register tab={tab} onTab={setTab} tabs={[['', 'All products', s.all], ['here', 'In this branch', s.here], ['never', 'Never supplied', s.never], ['active', 'Active', s.active], ['inactive', 'Inactive', s.inactive]]} search={search} placeholder="Search product, description, ID..." filters={<GroupSelect value={group} onChange={setGroup} />}>
        <ListTable list={list} empty="No products match." rowClass={(p) => (p._id === added?._id ? 'is-new' : p.active ? '' : 'is-off')} columns={[
          { label: 'Product', sort: 'name', render: (p) => <Two top={p.name} sub={idLine(p)} /> }, { label: 'Product group', sort: 'group.name', render: (p) => p.group?.name ?? '-' },
          { label: 'In stock', num: true, render: (p) => (p.stock ? num(p.stock.quantity) : '-') }, { label: 'Selling price', num: true, render: (p) => (p.stock ? naira(p.stock.sellPrice) : '-') }, { label: 'Added', sort: 'createdAt', render: (p) => dmy(p.createdAt) },
          { label: 'Status', sort: 'active', render: (p) => <label className="switch"><input type="checkbox" role="switch" aria-label={`${fullName(p)} is active`} checked={p.active} onChange={() => save(() => api(`/products/${p._id}`, { method: 'PUT', body: { ...bodyOf(p), active: !p.active } }))} /><i /><span>{p.active ? 'Active' : 'Inactive'}</span></label> },
          { key: 'Actions', label: '', render: (p) => <div className="acts"><Act icon="pencil" onClick={() => setOpen({ product: p, mode: 'rename' })}>Rename</Act><Act icon="exchange" onClick={() => setOpen({ product: p, mode: 'group' })}>Change group</Act></div> },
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
    <Dialog area={`Batch · ${user.branch.name} · ${dmy(today())}`} title="Add supply" intro="The quantity is added to stock, and the prices entered become the product's cost and selling price." onClose={onClose}><form className="form" onSubmit={submit}><Alert>{error}</Alert>
      <Field label="Product group" as="select" value={f.group} onChange={(e) => setF({ ...blank, waybill: f.waybill, group: e.target.value })}><Options blank="All groups" rows={groups.filter((g) => g.active)} /></Field>
      <ProductPicker label="Product" branch={user.branch.id} group={f.group} text={p && fullName(p)} onPick={(x) => set({ product: x, ...pricesOf(x) })} />
      {p && <p className="now is-wide">{p.stock ? <><span>In stock now: <b>{num(p.stock.quantity)}</b></span>{f.qty > 0 && <span>After this supply: <b>{num(p.stock.quantity + Number(f.qty))}</b></span>}<span>Selling at <b>{naira(p.stock.sellPrice)}</b></span></> : 'This is its first supply to this branch.'}</p>}
      <Field label="Quantity" type="number" min="1" step="1" required placeholder="0" value={f.qty} onChange={(e) => set({ qty: e.target.value })} /><Field label="Waybill or vehicle no." maxLength={100} value={f.waybill} onChange={(e) => set({ waybill: e.target.value })} />
      <MoneyBox label="Cost price" required value={f.cost} onChange={(cost) => set({ cost })} /><MoneyBox label="Selling price" required value={f.sell} onChange={(sell) => set({ sell })} />
      <div className="form-actions"><ClearButton onClick={() => setF(blank)} /><Button type="submit" busy={busy}><Icon name="plus" /> Add supply</Button></div></form></Dialog>
  );
}

/** A whole truckload at once. Every line is saved together. */
export function BatchSupply() {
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
  const [saved, setSaved] = useState(null);
  const [picking, setPicking] = useState(false);
  const change = (id, patch) => setLines(lines.map((l) => (l._id === id ? { ...l, ...patch } : l)));
  const pick = (p) => (lines.some((l) => l._id === p._id) ? fail(`${fullName(p)} is already on the list.`) : (fail(''), setLines([...lines, { ...p, qty: '', ...pricesOf(p) }])));
  const cost = (l) => Number(l.qty) * readMoney(l.cost);
  const total = lines.reduce((t, l) => t + cost(l), 0);
  const units = lines.reduce((t, l) => t + Number(l.qty), 0);
  const branchName = branches.find((b) => b._id === branch)?.name ?? user.branch.name;
  const submit = async () => {
    const r = await save(() => api('/supply', { method: 'POST', body: { branch, waybill, lines: lines.map(supplyLine) } }));
    setReview(false);
    if (r) { setSaved({ batch: r.batch, text: `${count(r.lines, 'product')} and ${count(units, 'unit')} added to ${branchName}.` }); setLines([]); setWaybill(''); setPicking(false); }
  };
  const money = (l, key, label) => <input aria-label={`${label} of ${fullName(l)}`} className="cell is-money" inputMode="decimal" required placeholder="0" value={l[key]} onChange={(e) => change(l._id, { [key]: typeMoney(e.target.value) })} />;
  return (
    <Page area="Inventory / Stock in" title="Add Batch Supply" intro="Receive a whole truckload at once: choose the branch, product group and vehicle, then list each product. Current prices fill in by themselves.">
      {saved && <Saved title={`Batch ${saved.batch} received`} onClose={() => setSaved(null)}>{saved.text}</Saved>}
      <Stats items={[['Batches this month', num(s.batches), `${num(s.units)} units received`, true], ['Last batch', s.last?.ref ?? '-', s.last ? `${s.last.branch} · ${dmy(s.last.day)} · ${count(s.last.products, 'product')}` : 'No batches yet'], ['Branches', num(user.isAdmin ? branches.length : 1), 'You can supply'], ['Product groups', num(s.groups), 'Active groups']]} />
      <Alert>{error}</Alert>
      <form className="register batch" aria-label="New batch" onSubmit={(e) => { e.preventDefault(); setReview(true); }}>
        <div className="batch-head"><h2>New batch</h2>
          <Field label="Branch" as="select" disabled={!user.isAdmin || lines.length > 0} hint={lines.length > 0 && user.isAdmin ? 'Remove the lines to change the branch.' : undefined} value={branch} onChange={(e) => setBranch(e.target.value)}><Options rows={branches} /></Field>
          <Field label="Product group" as="select" value={group} onChange={(e) => setGroup(e.target.value)}><Options blank="All groups" rows={groups.filter((g) => g.active)} /></Field>
          <Field label="Vehicle no." maxLength={100} placeholder="e.g. ABC 123 XY" value={waybill} onChange={(e) => setWaybill(e.target.value)} /></div>
        <Table rows={lines} empty="Choose the product group, then add the products on the truck." columns={[
          { label: '#', render: (l, i) => i + 1 }, { label: 'Product', render: (l) => <Two top={fullName(l)} sub={l.stock ? `${num(l.stock.quantity)} in stock now` : 'First supply to this branch'} /> },
          { label: 'Quantity', num: true, render: (l) => <input aria-label={`Quantity of ${fullName(l)}`} className="cell" type="number" min="1" step="1" required placeholder="0" value={l.qty} onChange={(e) => change(l._id, { qty: e.target.value })} /> },
          { label: 'Cost price (₦)', num: true, render: (l) => money(l, 'cost', 'Cost price') }, { label: 'Selling price (₦)', num: true, render: (l) => money(l, 'sell', 'Selling price') }, { label: 'Line cost', num: true, render: (l) => <b>{naira(cost(l))}</b> },
          { key: 'Remove', label: '', render: (l) => <button type="button" className="icon-btn is-danger" aria-label={`Remove ${fullName(l)}`} onClick={() => setLines(lines.filter((x) => x !== l))}><Icon name="trash-o" /></button> },
        ]} />
        {picking && <div className="batch-add"><ProductPicker label="Product to add" branch={branch} group={group} onPick={pick} /></div>}
        <div className="batch-foot"><div className="batch-sum"><div><span>Products</span><strong>{num(lines.length)}</strong></div><div><span>Units</span><strong>{num(units)}</strong></div><div><span>Total cost</span><strong>{naira(total)}</strong></div></div><div className="acts"><Button tone="plain" disabled={picking} onClick={() => setPicking(true)}><Icon name="plus" /> Add product</Button><Button type="submit" disabled={!lines.length}><Icon name="check" /> Review & add stock</Button></div></div>
      </form>
      {review && <Dialog wide area="Confirm stock entry" title="Add this batch?" intro="Check the lines below. Every product is added together; if anything fails, nothing is saved." onClose={() => setReview(false)}>
        <div className="meta-grid">{[['Branch', branchName], ['Vehicle', waybill || '-'], ['Units', num(units)], ['Total cost', naira(total)]].map(([k, x]) => <div key={k}><span>{k}</span><strong>{x}</strong></div>)}</div>
        <div className="review"><Table rows={lines} columns={[{ label: 'Product', render: (l) => <Two top={fullName(l)} /> }, { label: 'Quantity', num: true, render: (l) => num(Number(l.qty)) }, { label: 'Cost', num: true, render: (l) => naira(readMoney(l.cost)) }, { label: 'Selling', num: true, render: (l) => <span className={readMoney(l.sell) < readMoney(l.cost) ? 'owing' : ''}>{naira(readMoney(l.sell))}</span> }, { label: 'Line cost', num: true, render: (l) => naira(cost(l)) }]} /></div>
        <div className="form-actions"><Button tone="plain" onClick={() => setReview(false)}>Back</Button><Button busy={busy} onClick={submit}><Icon name="check" /> Add to stock</Button></div></Dialog>}
    </Page>
  );
}

/** Add Supply lists this branch's supplies with the form on top; Supply Logs is the same list for any dates, branch and staff member. */
function Supplies({ log, intro, actions, children, fresh }) {
  const { user } = useSession();
  const search = useSearch();
  const [draft, setDraft] = useState({ branch: log && user.isAdmin ? '' : user.branch.id, staff: '' });
  const [f, setF] = useState(draft);
  const [range, setRange] = useState(() => ({ from: `${today().slice(0, 4)}-01-01`, to: today() }));
  const list = useList('/stock-moves', { type: 'Supply', q: search.q, ...f, ...(log && range) }, '-day');
  const s = list.data?.stats ?? {};
  return (
    <Page area="Inventory / Stock in" title={log ? 'Supply Logs' : 'Add Supply'} intro={intro} actions={actions}>
      {log && <ReportForm range={range} button="Show supplies" onRun={(next) => { setRange(next); setF(draft); }} after={<>
        <BranchField value={draft.branch} disabled={!user.isAdmin} onChange={(branch) => setDraft({ ...draft, branch })} />
        <Field label="Staff" as="select" value={draft.staff} onChange={(e) => setDraft({ ...draft, staff: e.target.value })}><Options blank="All staff" rows={list.data?.staff ?? []} /></Field></>} />}
      <Stats items={[['Supplies', num(s.all), log ? 'In this period' : `${num(s.today)} today`], ['Products', num(s.products), 'Different products supplied'], ['Quantity received', num(s.in), 'Units in these supplies', !user.isAdmin], ...(user.isAdmin ? [['Value at cost', naira(s.value), 'Quantity × cost price', true]] : [])]} />
      {children}
      <Register tab="" onTab={() => {}} tabs={[['', 'All supplies', s.all]]} search={search} placeholder="Search product, batch, staff...">
        <ListTable list={list} empty={log ? 'No supplies in this period.' : 'No supplies match.'} rowClass={(m) => (fresh && m.ref === fresh ? 'is-new' : '')} columns={[
          { label: 'Date', sort: 'day', render: (m) => dmy(m.day) }, { label: 'Product', sort: 'product.name', render: (m) => <Two top={m.product?.name} sub={idLine(m.product)} /> }, { label: 'Product group', render: (m) => m.product?.group?.name ?? '-' },
          { label: 'Batch', sort: 'ref', render: (m) => <Two top={m.ref} sub={m.reason && `Waybill ${m.reason}`} /> }, { label: 'Quantity', sort: 'delta', num: true, render: (m) => num(m.delta) },
          ...(user.isAdmin ? [{ label: 'Cost price', sort: 'costPrice', num: true, render: (m) => naira(m.costPrice) }] : []), { label: 'Selling price', sort: 'sellPrice', num: true, render: (m) => naira(m.sellPrice) },
          ...(user.isAdmin ? [{ label: 'Value at cost', num: true, render: (m) => <b>{naira(m.delta * m.costPrice)}</b> }] : []), ...(log ? [{ label: 'Branch', sort: 'branch.name', render: (m) => m.branch?.name }] : []), { label: 'By', sort: 'staff.name', render: (m) => m.staff?.name },
        ]} />
      </Register>
    </Page>
  );
}
export function AddSupply() {
  const { user } = useSession();
  const [open, setOpen] = useState(false);
  const [saved, setSaved] = useState(null);
  return (
    <Supplies intro={`Record stock received into ${user.branch.name}. The latest supplies are listed below.`} fresh={saved?.batch} actions={<Button onClick={() => setOpen(true)}><Icon name="plus" /> Add supply</Button>}>
      {saved && <Saved title={`Batch ${saved.batch} received`} onClose={() => setSaved(null)}>{saved.text}</Saved>}
      {open && <SupplyDialog onClose={() => setOpen(false)} onSaved={(x) => { setSaved(x); setOpen(false); }} />}
    </Supplies>
  );
}

/* ---------- Stock ledger ---------- */
/** A leading = + - or @ would be run as a formula by a spreadsheet, so text like that is quoted. */
const csvCell = (v) => { const t = String(v ?? ''); return `"${(typeof v === 'string' && /^[=+\-@\t]/.test(t) ? `'${t}` : t).replaceAll('"', '""')}"`; };
function downloadCsv(name, rows) {
  const url = URL.createObjectURL(new Blob([`\uFEFF${rows.map((r) => r.map(csvCell).join(',')).join('\r\n')}`], { type: 'text/csv' }));
  Object.assign(document.createElement('a'), { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
const MOVES = { Supply: 'Supplies', Sale: 'Sales', 'Cancelled sale': 'Cancellations', 'Invoice edit': 'Invoice edits', Correction: 'Quantity updates' };
const MOVE_TONE = { Supply: 'payment', Sale: 'invoice' };
function StockLedger() {
  const { user } = useSession();
  const search = useSearch();
  const [tab, setTab] = useState('');
  const [draft, setDraft] = useState({ product: null, branch: user.isAdmin ? '' : user.branch.id });
  const [shown, setShown] = useState(() => ({ from: today(), to: today(), ...draft }));   // what the last "Show ledger" asked for
  const { product, branch } = shown;
  const filters = { q: search.q, tab, product: product?._id, branch, from: shown.from, to: shown.to };
  const list = useList('/stock-moves', filters, '-day');
  const { busy, error, save } = useSave();
  const exportCsv = () => save(async () => {
    const rows = [];
    for (let page = 1; ; page += 1) { const part = await api(`/stock-moves${query({ ...filters, sort: list.sort, limit: 200, page })}`); rows.push(...part.items); if (!part.items.length || rows.length >= part.total) break; }
    downloadCsv(`stock-ledger-${shown.from}-to-${shown.to}.csv`, [['Date', 'Time', 'Product', 'Product ID', 'Branch', 'Movement', 'Reference', 'Reason', 'Change', 'Before', 'After', 'By'], ...rows.map((m) => [m.day, timeText(m.createdAt), fullName(m.product), m.product?.code, m.branch?.name, m.type, m.ref, m.reason, m.delta, m.quantityAfter - m.delta, m.quantityAfter, m.staff?.name])]);
  });
  const branchName = useBranches().find((b) => b._id === branch)?.name ?? 'every branch';
  const s = list.data?.stats ?? {};
  return (
    <Page area="Inventory / Stock" title="Stock Ledger" intro={`Every stock movement in ${branchName}: sales, cancellations, invoice edits, supplies and quantity updates, with the stock before and after.`} actions={<Button busy={busy} disabled={!s.all} onClick={exportCsv}><Icon name="download" /> CSV</Button>}>
      <ReportForm range={{ from: shown.from, to: shown.to }} button="Show ledger" onRun={(next) => { setShown({ ...next, ...draft }); setTab(''); }}>
        <div className="report-who"><Picker label="Product" placeholder="All products" path="/products" params={{}} text={draft.product && fullName(draft.product)} onPick={(x) => setDraft({ ...draft, product: x })} render={(p) => <Two top={p.name} sub={idLine(p)} />} />{draft.product && <button type="button" className="link" onClick={() => setDraft({ ...draft, product: null })}>All products</button>}</div>
        <BranchField value={draft.branch} disabled={!user.isAdmin} onChange={(x) => setDraft({ ...draft, branch: x })} />
      </ReportForm>
      <Alert>{error}</Alert>
      <Stats items={[['Movements', num(s.all), span(shown)], ['Stock in', <span key="i" className="credit">+{num(s.in)}</span>, 'Supplies, cancellations, returns'], ['Stock out', <span key="o" className="owing">−{num(s.out)}</span>, 'Sales and reductions'], ['Products moved', num(s.products), product ? fullName(product) : 'Different products', true]]} />
      <Register tab={tab} onTab={setTab} tabs={[['', 'All', s.all], ...Object.entries(MOVES).filter(([k]) => s.types?.[k] || k === tab).map(([k, label]) => [k, label, s.types?.[k] ?? 0])]} search={search} placeholder="Search product, reference, staff...">
        <ListTable list={list} empty="No stock movements match. Try other dates." columns={[
          { label: 'When', sort: 'day', render: (m) => <Two top={dayText(m.day)} sub={timeText(m.createdAt)} /> }, { label: 'Product', sort: 'product.name', render: (m) => <Two top={m.product?.name} sub={[idLine(m.product), m.branch?.name].join(' · ')} /> },
          { label: 'Movement', sort: 'type', render: (m) => <span className={`kind is-${MOVE_TONE[m.type] ?? 'other'}`}>{m.type}</span> }, { label: 'Reference', sort: 'ref', render: (m) => <Two top={m.ref || '-'} sub={m.reason} /> },
          { label: 'Change', sort: 'delta', num: true, render: (m) => <b className={m.delta < 0 ? 'owing' : 'credit'}>{m.delta > 0 ? '+' : '−'}{num(Math.abs(m.delta))}</b> }, { label: 'Before → After', num: true, render: (m) => <>{num(m.quantityAfter - m.delta)} → <b>{num(m.quantityAfter)}</b></> }, { label: 'By', sort: 'staff.name', render: (m) => m.staff?.name },
        ]} />
      </Register>
    </Page>
  );
}
export const StockMoves = ({ supply }) => (supply ? <Supplies log intro="Every batch received, by branch and staff member." /> : <StockLedger />);

/* ---------- View stock ---------- */
export function ViewStock({ adjust }) {
  return adjust ? <UpdateQuantity /> : <StockList />;
}
function StockList() {
  const { user } = useSession();
  const search = useSearch();
  const [tab, setTab] = useState('');
  const [f, setF] = useState({ group: '', branch: user.branch.id });
  const list = useList('/stock', { q: search.q, level: tab, ...f }, 'product.name');
  const { all, low = 0, out = 0, cost, worth } = list.data?.stats ?? {};
  const fine = all === undefined ? undefined : all - low - out;
  return (
    <Page area="Inventory / Stock" title="View Stock" intro="Quantity and price of every product, by branch." actions={<div className="head-branch is-inline"><BranchField value={f.branch} onChange={(branch) => setF({ ...f, branch })} /></div>}>
      <Stats items={[['Products', num(all), f.branch ? 'In this branch' : 'One for each branch that stocks it'], ['Low or out of stock', num(low + out), `${num(low)} low · ${num(out)} out of stock`, false, low + out > 0], ...(user.isAdmin ? [['Stock value at cost', naira(cost), 'Quantity in stock × cost price'], ['Stock value at selling price', naira(worth), `Margin ${naira((worth ?? 0) - (cost ?? 0))}`, true]] : [['In stock', num(fine), 'Above the reorder level', true]])]} />
      <Register tab={tab} onTab={setTab} tabs={[['', 'All products', all], ['in', 'In stock', fine], ['low', 'Low', low], ['out', 'Out of stock', out]]} search={search} placeholder="Search product, size, group or code..."
        filters={<GroupSelect value={f.group} onChange={(group) => setF({ ...f, group })} />}>
        <ListTable list={list} empty="No stock records match." columns={[
          { label: 'Product', sort: 'product.name', render: (s) => <Two top={s.product.name} sub={[idLine(s.product), !f.branch && s.branch.name].filter(Boolean).join(' · ')} /> }, { label: 'Product group', render: (s) => s.group.name },
          { label: 'Quantity', sort: 'quantity', num: true, render: (s) => <b className={s.quantity <= s.reorderLevel ? 'owing' : ''}>{num(s.quantity)}</b> }, { label: 'Status', render: (s) => <Badge plain tone={stockLevel(s)[0]}>{stockLevel(s)[1]}</Badge> },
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
const leave = (n) => !n || window.confirm(`${count(n, 'change')} not saved yet. Leave without saving?`);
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
  const list = useList('/stock', { q: search.q, level: mine ? '' : tab, branch: f.branch, group: f.group === 'all' ? '' : f.group, limit: 50 }, 'product.name');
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
    }), (r) => `${count(r.updated, 'product')} updated. Each change is in the Stock Ledger.`);
    setAsk(false);
    if (ok) { setEdits({}); if (mine) setTab(''); }
  };
  const columns = [
    { label: 'Product', sort: 'product.name', render: (s) => <Two top={s.product.name} sub={idLine(s.product)} /> }, { label: 'Product group', render: (s) => s.group.name },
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
        <Field label="Reason for these changes" as="select" value={reason} onChange={(e) => setReason(e.target.value)}>{REASONS.map((r) => <option key={r}>{r}</option>)}</Field><Button tone="plain" disabled={!counted.length} onClick={() => setEdits({})}><Icon name="undo" /> Clear unsaved</Button>
        <div className="tool-end"><span aria-live="polite" className={changed.length ? 'is-dirty' : ''}>{wrong ? 'Use whole numbers only' : changed.length ? `${count(changed.length, 'change')} not saved` : 'No changes yet'}</span><Button disabled={!changed.length || wrong} onClick={() => setAsk(true)}><Icon name="check" /> Save all</Button></div></>}>
        {mine ? <Table rows={changed} columns={columns.map(({ sort, ...c }) => c)} rowClass={rowClass} empty="Nothing changed yet." /> : <ListTable list={list} empty="No products match." rowClass={rowClass} columns={columns} />}
      </Register>
      {ask && <Dialog area={changed[0]?.branch.name} title="Save these quantities?" intro={`${count(changed.length, 'product')} · Reason: ${reason}`} onClose={() => setAsk(false)}>
        <div className="review"><Table rows={changed} columns={[{ label: 'Product', render: (e) => <Two top={fullName(e.product)} /> }, { label: 'Now', num: true, render: (e) => num(e.quantity) }, { label: 'Counted', num: true, render: (e) => num(Number(e.text)) }, { label: 'Change', num: true, render: (e) => change(Number(e.text) - e.quantity) }]} /></div>
        <div className="form-actions"><Button tone="plain" onClick={() => setAsk(false)}>Back</Button><Button busy={busy} onClick={submit}><Icon name="check" /> Save quantities</Button></div></Dialog>}
    </Page>
  );
}

/* ---------- Prices ---------- */
const ROUND = [1, 10, 50, 100];
const priceBody = (e) => ({ id: e._id, costPrice: readMoney(e.cost), sellPrice: readMoney(e.sell) });
const PRICE_PAGES = {
  all: { title: 'Update Product Prices', intro: 'Change the cost and selling prices of any product in one branch. A price you type is saved on its own as soon as you stop typing.', group: 'all' },
  batch: { title: 'Batch Prices Update', intro: 'Change the cost and selling prices of a whole product group in one branch. A price you type is saved on its own as soon as you stop typing.', group: '' },
};
/** Update Product Prices opens with every product, Batch Prices Update asks for a product group first. */
export function Prices({ mode }) {
  const P = PRICE_PAGES[mode];
  const { user } = useSession();
  const search = useSearch();
  const [f, setF] = useState({ group: P.group, branch: user.branch.id });
  const [bulk, setBulk] = useState({ field: 'sell', pct: '', round: '10' });
  const [edits, setEdits] = useState({});    // rows not saved yet
  const [notes, setNotes] = useState({});    // "Saved" or an error, next to a row
  const edited = useRef(edits);
  const timers = useRef({});
  const { busy, error, done, save, fail } = useSave();
  const list = useList('/stock', { q: search.q, branch: f.branch, group: f.group === 'all' ? '' : f.group, limit: 100 }, 'product.name', { enabled: Boolean(f.group) });
  const rows = list.data?.items ?? [];
  const waiting = Object.values(edits);
  useLeaveWarning(waiting.length > 0);
  const keep = (next) => { edited.current = next; setEdits(next); };
  const without = (ids) => Object.fromEntries(Object.entries(edited.current).filter(([id]) => !ids.includes(id)));
  const note = (ids, value) => setNotes((old) => ({ ...old, ...Object.fromEntries(ids.map((id) => [id, value])) }));
  const stopTimers = () => { Object.values(timers.current).forEach(clearTimeout); timers.current = {}; };
  const saved = (s) => ({ _id: s._id, cost: moneyText(s.costPrice), sell: moneyText(s.sellPrice) });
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
  const saveAll = async () => { stopTimers(); const n = waiting.length; if (waiting.some((e) => !readMoney(e.sell))) { fail('Every selling price must be above zero.'); return; } await save(() => send(waiting), `${count(n, 'product')} saved.`); };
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
  const margin = (s) => { const c = readMoney(valueOf(s).cost); const p = readMoney(valueOf(s).sell); return c ? <span className={p < c ? 'owing' : ''}>{naira(p - c).replace(/\.00$/, '')} · {num(Math.round(((p - c) / c) * 1000) / 10)}%</span> : '-'; };
  const state = (s) => { const n = notes[s._id]; return n?.bad ? <span className="row-state is-err">{n.bad}</span> : edits[s._id] ? <span className="row-state is-wait">Not saved yet</span> : n?.ok ? <span className="row-state">{n.ok}</span> : null; };
  return (
    <Page area="Inventory / Prices" title={P.title} intro={P.intro}>
      <PickBar {...f} blank={mode === 'batch' && 'Choose a product group'} onGroup={(group) => move({ group })} onBranch={(branch) => move({ branch })} />
      <Alert>{error}</Alert><Alert kind="ok">{done}</Alert>
      {!f.group ? <p className="empty">Choose a product group to see and change its prices.</p> : (
        <Register tab="" onTab={() => {}} tabs={[['', 'Products', list.data?.total]]} search={search} placeholder="Search product..." tools={<>
          <Field label="Change" as="select" value={bulk.field} onChange={(e) => setBulk({ ...bulk, field: e.target.value })}><option value="sell">Selling prices</option><option value="cost">Cost prices</option><option value="both">Both</option></Field>
          <Field label="By (%)" type="number" step="any" placeholder="e.g. 10 or -5" value={bulk.pct} onChange={(e) => setBulk({ ...bulk, pct: e.target.value })} /><Field label="Round to" as="select" value={bulk.round} onChange={(e) => setBulk({ ...bulk, round: e.target.value })}>{ROUND.map((n) => <option key={n} value={n}>₦{n}</option>)}</Field>
          <Button tone="plain" title="Fills in the new prices for the products shown. Press Save all to keep them." onClick={apply}><Icon name="magic" /> Apply to the list</Button><Button tone="plain" disabled={!waiting.length} onClick={undo}><Icon name="undo" /> Undo unsaved</Button>
          <div className="tool-end"><span aria-live="polite" className={waiting.length ? 'is-dirty' : ''}>{waiting.length ? `${count(waiting.length, 'product')} not saved` : 'All prices saved'}</span><Button busy={busy} disabled={!waiting.length} onClick={saveAll}><Icon name="check" /> Save all</Button></div></>}>
          <ListTable list={list} empty="No products match." rowClass={(s) => (edits[s._id] ? 'is-changed' : '')} columns={[
            { label: 'Product', sort: 'product.name', render: (s) => <Two top={s.product.name} sub={idLine(s.product)} /> }, { label: 'In stock', sort: 'quantity', num: true, render: (s) => num(s.quantity) },
            { label: 'Cost price (₦)', num: true, render: (s) => cell(s, 'cost', 'Cost price') }, { label: 'Selling price (₦)', num: true, render: (s) => cell(s, 'sell', 'Selling price') },
            { label: 'Margin', num: true, render: (s) => <>{margin(s)}{state(s)}</> },
          ]} />
        </Register>)}
    </Page>
  );
}

/* ---------- Update Product Price (Audit) ---------- */
function PriceDialog({ row, onClose }) {
  const { busy, error, save } = useSave();
  const [price, setPrice] = useState(moneyText(row.sellPrice));
  const now = readMoney(price);
  const submit = async (e) => { e.preventDefault(); if (await save(() => api('/prices', { method: 'PUT', body: { rows: [{ id: row._id, sellPrice: now }] } }))) onClose(`${fullName(row.product)}, ${row.branch.name}`); };
  return (
    <Dialog area={`${row.product.code} · ${row.branch.name}`} title="Change selling price" intro={fullName(row.product)} onClose={() => onClose()}>
      <form className="form" onSubmit={submit}><Alert>{error}</Alert>
        <Field label="Cost price (stays as it is)" readOnly value={naira(row.costPrice)} /><MoneyBox label="Selling price" required value={price} onChange={setPrice} />
        {now > 0 && <p className="now is-wide"><span>Now selling at <b>{naira(row.sellPrice)}</b></span><span>Margin after the change: <b className={now < row.costPrice ? 'owing' : ''}>{naira(now - row.costPrice)}</b></span></p>}
        <div className="form-actions"><Button tone="plain" onClick={() => onClose()}>Close</Button><Button type="submit" busy={busy} disabled={!now || now === row.sellPrice}><Icon name="check" /> Save price</Button></div></form>
    </Dialog>
  );
}
export function AuditPrices() {
  const search = useSearch();
  const branches = useBranches();
  const [tab, setTab] = useState('');
  const [branch, setBranch] = useState('');
  const [open, setOpen] = useState(null);
  const [saved, setSaved] = useState('');
  const list = useList('/stock', { q: search.q, branch, level: tab }, 'product.name');
  const { all, below } = list.data?.stats ?? {};
  return (
    <Page area="Audit / Prices" title="Update Product Price" intro="Change the selling price of a product at one branch. The cost price stays as it is.">
      <Stats items={[['Products', num(all), `Inventory rows in ${branch ? '1 branch' : `${num(branches.length)} branches`}`], ['Selling below cost', num(below), 'Selling price under the cost price', false, below > 0]]} />
      {saved && <Saved title="Selling price changed" onClose={() => setSaved('')}>{saved}</Saved>}
      <Register tab={tab} onTab={setTab} tabs={[['', 'All', all], ['below', 'Below cost', below]]} search={search} placeholder="Search product, ID, branch..." filters={<BranchSelect value={branch} onChange={setBranch} />}>
        <ListTable list={list} empty="No products match." columns={[
          { label: 'Product', sort: 'product.name', render: (s) => <Two top={s.product.name} sub={idLine(s.product)} /> }, { label: 'Branch', sort: 'branch.name', render: (s) => s.branch.name }, { label: 'In stock', sort: 'quantity', num: true, render: (s) => num(s.quantity) },
          { label: 'Cost price', sort: 'costPrice', num: true, render: (s) => naira(s.costPrice) }, { label: 'Selling price', sort: 'sellPrice', num: true, render: (s) => <b className={s.sellPrice < s.costPrice ? 'owing' : ''}>{naira(s.sellPrice)}</b> },
          { key: 'Change', label: '', render: (s) => <Act icon="tag" onClick={() => setOpen(s)}>Change</Act> },
        ]} />
      </Register>
      {open && <PriceDialog row={open} onClose={(name) => { setOpen(null); if (name) setSaved(name); }} />}
    </Page>
  );
}

/* ---------- Search products ---------- */
export function SearchProducts() {
  const search = useSearch();
  const [branch, setBranch] = useState('');
  const ready = search.q.length >= 2;
  const list = useList('/stock', { q: search.q, branch }, 'product.name', { enabled: ready });
  return (
    <Page area="Inventory / Search" title="Search Products" intro="Find a product by name, description, product group or ID and see its quantity and selling price in each branch.">
      <div className="search-form"><Field label="Product" type="search" placeholder="Start typing, e.g. PVC pipe, tile, PR0026..." autoFocus maxLength={100} value={search.text} onChange={(e) => search.setText(e.target.value)} /><BranchField value={branch} onChange={setBranch} /></div>
      {!ready ? <p className="empty">Type at least two letters to search.</p> : (
        <Register tab="" onTab={() => {}} tabs={[['', 'Products found', list.data?.total]]}>
          <ListTable list={list} empty="No product matches. Try fewer words." columns={[
            { label: 'Product', sort: 'product.name', render: (s) => <Two top={s.product.name} sub={idLine(s.product)} /> }, { label: 'Product group', render: (s) => s.group.name }, { label: 'Branch', sort: 'branch.name', render: (s) => s.branch.name },
            { label: 'Quantity', sort: 'quantity', num: true, render: (s) => <b className={s.quantity <= s.reorderLevel ? 'owing' : ''}>{num(s.quantity)}</b> }, { label: 'Status', render: (s) => <Badge plain tone={stockLevel(s)[0]}>{stockLevel(s)[1]}</Badge> }, { label: 'Selling price', sort: 'sellPrice', num: true, render: (s) => <b>{naira(s.sellPrice)}</b> },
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
    <Page area="Inventory / Storekeepers" title="Storekeeper Groups" intro="Each storekeeper collects certain product groups. Name the storekeeper groups, then choose the group of every product group. The storekeeper's copy of an invoice lists the items this way." actions={<Button onClick={() => setOpen({ edit: true })}><Icon name="plus" /> Add storekeeper group</Button>}>
      <Stats items={[['Storekeeper groups', num(stores.length), 'Plus “Others” for the rest'], ['Product groups placed', num(sets.placed.length), `of ${count(groups.length, 'product group')}`], ['In “Others”', num(sets.others.length), 'Product groups in no storekeeper group', true]]} />
      {!open && <Alert>{error}</Alert>}
      <div className="store-cards">
        {stores.map((s) => { const list = groups.filter((g) => g.storeGroup?._id === s._id); return (
          <article className="store-card" key={s._id}><h2>{s.name} <small>{count(list.length, 'product group')}</small></h2><p>Its storekeeper collects these items.</p>{chips(list, 'No product group yet: choose this group for product groups below.')}
            <div className="links"><Act icon="pencil" onClick={() => setOpen({ edit: true, group: s })}>Rename</Act><Act danger icon="trash-o" onClick={() => setOpen({ remove: s, n: list.length })}>Delete</Act></div></article>); })}
        <article className="store-card is-others"><h2>Others <small>{count(sets.others.length, 'product group')}</small></h2><p>Every product group that is in no storekeeper group.</p>{chips(sets.others, 'None')}</article>
      </div>
      <Register tab={tab} onTab={setTab} tabs={[['', 'All product groups', groups.length], ['placed', 'In a group', sets.placed.length], ['others', 'Others', sets.others.length]]} search={search} placeholder="Search product group...">
        <LocalTable rows={sets[tab]} search={search} start="name" fields={['name', 'storeGroup.name']} empty="No product groups match." columns={[
          { label: 'Product group', sort: 'name', render: (g) => <b>{g.name}</b> }, { label: 'Products', sort: 'products', num: true, render: (g) => num(g.products) }, { label: 'Status', sort: 'active', render: (g) => <Badge tone={g.active ? 'ok' : 'off'}>{g.active ? 'Active' : 'Deactivated'}</Badge> },
          { label: 'Storekeeper group', sort: 'storeGroup.name', render: (g) => <><select aria-label={`Storekeeper group for ${g.name}`} disabled={busy} value={g.storeGroup?._id ?? ''} onChange={(e) => assign(g, e.target.value)}><Options blank="Others" rows={stores} /></select>{savedRow === g._id && <span className="saved-tick" role="status"><Icon name="check" /> Saved</span>}</> },
        ]} />
      </Register>
      {open?.edit && <StoreGroupDialog group={open.group} onClose={() => setOpen(null)} />}
      {open?.remove && <Dialog area="Storekeeper group" title={`Delete ${open.remove.name}?`} intro={open.n ? `Its ${count(open.n, 'product group')} move to Others. No product or stock is changed.` : 'It has no product groups.'} onClose={() => setOpen(null)}><Alert>{error}</Alert><div className="form-actions"><Button tone="plain" onClick={() => setOpen(null)}>Keep it</Button><Button tone="danger" busy={busy} onClick={remove}>Delete group</Button></div></Dialog>}
    </Page>
  );
}
