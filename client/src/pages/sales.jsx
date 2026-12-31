import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Printer, Trash2 } from 'lucide-react';
import { useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { Alert, Badge, Balance, BranchSelect, Button, Card, CustomerPicker, DateRange, Dialog, Field, ListTable, MoneyField, Page, readMoney, ReasonDialog, SearchBox, StockPicker, Table, Two, useList, useSave, useSearch } from '../components/ui.jsx';
import { api, query } from '../lib/api.js';
import { COMPANY, dayText, fromKobo, inWords, naira, num, timeText, today } from '../lib/format.js';
import { useSession } from '../lib/session.jsx';

const KINDS = {
  regular: { area: 'Sales', title: 'Generate Invoice', intro: 'Sell on a customer account. Products stay reserved for you until you check out.', button: 'Check out', cart: true, account: 'regular', pays: true },
  walkin: { area: 'Sales', title: 'Walk-In Customer', intro: 'A sale paid in full now. No account is needed.', button: 'Check out', cart: true, pays: true },
  partner: { area: 'Partner', title: 'Partner Invoice', intro: 'Sell on a partner account.', button: 'Check out', cart: true, account: 'partner', pays: true },
  own: { area: 'My Invoice', title: 'Own Invoice', intro: 'Goods taken from a partner. Their account is credited and your stock is not touched.', button: 'Save own invoice', account: 'partner' },
  estimate: { area: 'Estimate', title: 'Cost Estimate', intro: 'A price quotation. It changes no stock and no balance.', button: 'Save estimate' },
};
export const KIND_NAMES = { regular: 'Regular', walkin: 'Walk-in', partner: 'Partner', own: 'Own invoice', estimate: 'Estimate' };
const stockName = (s) => `${s.product.name} ${s.product.description}`.trim();

function LineForm({ onAdd, busy }) {
  const [item, setItem] = useState(null);
  const [qty, setQty] = useState('');
  const [price, setPrice] = useState('');
  const qtyRef = useRef(null);
  const pick = (s) => { setItem(s); setPrice(fromKobo(s.sellPrice)); setQty(''); setTimeout(() => qtyRef.current?.querySelector('input')?.focus()); };
  const submit = async (e) => {
    e.preventDefault();
    if (item && await onAdd({ item, qty: Number(qty), price: readMoney(price) })) { setItem(null); setQty(''); setPrice(''); }
  };
  return (
    <form className="line-form" onSubmit={submit}>
      <StockPicker onPick={pick} value={item && `${stockName(item)} (${item.branch.name})`} />
      <div ref={qtyRef}><Field label="Quantity" type="number" min="1" step="1" required value={qty} onChange={(e) => setQty(e.target.value)} hint={item ? `${num(item.quantity)} in stock` : undefined} /></div>
      <MoneyField label="Price (₦)" required value={price} onChange={setPrice} />
      <Button type="submit" tone="plain" busy={busy} disabled={!item}><Plus size={16} /> Add</Button>
    </form>
  );
}

export function InvoiceBuilder({ kind }) {
  const K = KINDS[kind];
  const navigate = useNavigate();
  const cache = useQueryClient();
  const [customer, setCustomer] = useState(null);
  const [draft, setDraft] = useState([]);   // lines of estimates and own invoices; sales use the cart on the server
  const [who, setWho] = useState({ customerName: '', customerPhone: '' });
  const [pay, setPay] = useState({ Cash: '', Transfer: '', POS: '' });
  const [notes, setNotes] = useState({ receivedBy: '', note: '', staffNote: '' });
  const { busy, error, save, fail } = useSave();

  const target = { kind, customerId: customer?._id };
  const cartKey = ['/cart', kind, customer?._id];
  const ready = !K.account || customer;
  const cart = useQuery({ queryKey: cartKey, queryFn: () => api(`/cart${query(target)}`), enabled: Boolean(K.cart && ready) });
  const lines = K.cart ? (ready && cart.data) || [] : draft;
  const total = lines.reduce((sum, l) => sum + l.qty * l.price, 0);
  const paid = Object.values(pay).reduce((sum, v) => sum + readMoney(v), 0);

  const add = ({ item, qty, price }) => {
    if (!ready) { fail(`Select a ${K.account === 'partner' ? 'partner' : 'customer'} first.`); return false; }
    const line = { product: item.product._id, branch: item.branch._id, qty, price };
    if (K.cart) return save(async () => { cache.setQueryData(cartKey, await api('/cart', { method: 'POST', body: { ...target, ...line } })); });
    if (draft.some((l) => l._id === item._id)) { fail('This product is already on the list.'); return false; }
    fail('');
    setDraft([...draft, { _id: item._id, product: item.product, branch: item.branch, qty, price }]);
    return true;
  };
  const remove = (l) => (K.cart ? save(() => api(`/cart/${l._id}`, { method: 'DELETE' })) : setDraft(draft.filter((x) => x !== l)));
  const finish = async () => {
    const payments = K.pays ? Object.entries(pay).map(([method, v]) => ({ method, amount: readMoney(v) })).filter((p) => p.amount > 0) : [];
    const body = { ...target, ...notes, payments, ...(!K.account && who), ...(!K.cart && { lines: draft.map((l) => ({ product: l.product._id, branch: l.branch._id, qty: l.qty, price: l.price })) }) };
    const invoice = await save(() => api('/invoices', { method: 'POST', body }));
    if (invoice) navigate(`/invoices/${invoice._id}`);
  };

  return (
    <Page area={K.area} title={K.title} intro={K.intro} actions={K.cart && <Button tone="plain" title="Frees every product you have reserved, for all customers" onClick={() => save(() => api('/cart', { method: 'DELETE' }))}>Clear my open carts</Button>}>
      <Alert>{error}</Alert>
      <div className="split">
        <div>
          <Card title="Products">
            {K.account
              ? <div className="chosen"><CustomerPicker type={K.account} value={customer} onPick={setCustomer} />{customer && <p>{customer.code} · {customer.phone} · Balance <Balance value={customer.balance} /></p>}</div>
              : <div className="form"><Field label="Customer name" maxLength={100} placeholder="Walk-in customer" value={who.customerName} onChange={(e) => setWho({ ...who, customerName: e.target.value })} /><Field label="Phone" maxLength={30} value={who.customerPhone} onChange={(e) => setWho({ ...who, customerPhone: e.target.value })} /></div>}
            <LineForm onAdd={add} busy={busy} />
            <Table rows={lines} empty="No products added yet." columns={[
              { label: 'Product', render: (l) => <Two top={stockName(l)} sub={l.branch.name} /> }, { label: 'Qty', num: true, render: (l) => num(l.qty) },
              { label: 'Price', num: true, render: (l) => naira(l.price) }, { label: 'Amount', num: true, render: (l) => naira(l.qty * l.price) },
              { key: 'Remove', label: '', render: (l) => <button type="button" className="icon-btn is-danger" aria-label={`Remove ${stockName(l)}`} disabled={busy} onClick={() => remove(l)}><Trash2 size={16} /></button> },
            ]} />
          </Card>
        </div>
        <Card title="Summary" className="summary">
          <div className="grand"><span>Total</span><strong>{naira(total)}</strong></div>
          {K.pays && <>
            {Object.keys(pay).map((m) => <div className="pay-row" key={m}><MoneyField label={`${m} (₦)`} value={pay[m]} onChange={(v) => setPay({ ...pay, [m]: v })} /><button type="button" className="chip" onClick={() => setPay({ Cash: '', Transfer: '', POS: '', [m]: fromKobo(total) })}>All</button></div>)}
            <p className="sum-row"><span>Paid now</span><b>{naira(paid)}</b></p>
            <p className="sum-row"><span>{paid > total ? 'Too much by' : 'Left to pay'}</span><b className={paid !== total ? 'owing' : ''}>{naira(Math.abs(total - paid))}</b></p>
            <Field label="Goods received by" maxLength={120} value={notes.receivedBy} onChange={(e) => setNotes({ ...notes, receivedBy: e.target.value })} />
          </>}
          <Field label="Note (printed)" maxLength={255} value={notes.note} onChange={(e) => setNotes({ ...notes, note: e.target.value })} />
          <Field label="Staff note (not printed)" maxLength={255} value={notes.staffNote} onChange={(e) => setNotes({ ...notes, staffNote: e.target.value })} />
          <Button busy={busy} disabled={!lines.length || !ready || (kind === 'walkin' && paid !== total)} onClick={finish}>{K.button}</Button>
        </Card>
      </div>
    </Page>
  );
}

export function InvoiceList({ kinds, area, title, daily }) {
  const { user } = useSession();
  const { text, setText, q } = useSearch();
  const [range, setRange] = useState(() => (daily ? { from: today(), to: today() } : { from: `${today().slice(0, 8)}01`, to: today() }));
  const [status, setStatus] = useState('');
  const [branch, setBranch] = useState('');
  const list = useList('/invoices', { kind: kinds, q, status, branch, ...range });
  const many = kinds.includes(',');
  return (
    <Page area={area} title={title} intro={list.data && `Total of active records: ${naira(list.data.sum)}`}>
      <Card>
        <div className="toolbar"><SearchBox value={text} onChange={setText} placeholder="Invoice number or customer" />
          <select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)}><option value="">Any status</option><option value="active">Active</option><option value="cancelled">Cancelled</option></select>
          {user.isAdmin && <BranchSelect value={branch} onChange={setBranch} />}<DateRange {...range} onChange={setRange} /></div>
        <ListTable list={list} empty="No invoices for these dates." rowClass={(r) => (r.status === 'cancelled' ? 'is-cancelled' : '')} columns={[
          { label: 'Invoice', render: (r) => <Link to={`/invoices/${r._id}`}><b>{r.number}</b></Link> }, { label: 'Customer', render: (r) => <Two top={r.customerName} sub={many ? KIND_NAMES[r.kind] : r.customerPhone} /> },
          { label: 'Date', render: (r) => <Two top={dayText(r.day)} sub={timeText(r.createdAt)} /> }, { label: 'Staff', render: (r) => <Two top={r.staff?.name} sub={r.branch?.name} /> },
          { label: 'Total', num: true, render: (r) => naira(r.total) }, { label: 'Status', render: (r) => (r.status === 'active' ? <Badge>Active</Badge> : <Badge tone="off">Cancelled</Badge>) },
        ]} />
      </Card>
    </Page>
  );
}

function EditDialog({ invoice, onClose }) {
  const { busy, error, save, fail } = useSave();
  const [lines, setLines] = useState(() => invoice.lines.map((l) => ({ ...l, qty: String(l.qty), price: fromKobo(l.price) })));
  const [reason, setReason] = useState('');
  const [method, setMethod] = useState('Cash');
  const total = lines.reduce((sum, l) => sum + Number(l.qty) * readMoney(l.price), 0);
  const change = (i, patch) => setLines(lines.map((l, n) => (n === i ? { ...l, ...patch } : l)));
  const add = (s) => {
    if (lines.some((l) => l.product === s.product._id && l.branch === s.branch._id)) { fail('That product is already on the invoice.'); return; }
    setLines([...lines, { product: s.product._id, branch: s.branch._id, name: s.product.name, description: s.product.description, branchName: s.branch.name, qty: '1', price: fromKobo(s.sellPrice) }]);
  };
  const submit = async (e) => {
    e.preventDefault();
    const body = { version: invoice.version, reason, method, lines: lines.map((l) => ({ product: l.product, branch: l.branch, qty: Number(l.qty), price: readMoney(l.price) })) };
    if (await save(() => api(`/invoices/${invoice._id}`, { method: 'PUT', body }))) onClose();
  };
  const difference = total - invoice.total;
  return (
    <Dialog wide title={`Edit invoice ${invoice.number}`} intro="Stock and the balance move by the difference only. The old lines are kept in the history." onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <Alert>{error}</Alert>
        <div className="is-wide"><StockPicker label="Add a product" onPick={add} />
          <Table rows={lines} columns={[
            { label: 'Product', render: (l) => <Two top={`${l.name} ${l.description}`} sub={l.branchName} /> },
            { label: 'Qty', render: (l, i) => <input aria-label={`Quantity of ${l.name}`} className="cell" type="number" min="1" required value={l.qty} onChange={(e) => change(i, { qty: e.target.value })} /> },
            { label: 'Price (₦)', render: (l, i) => <MoneyField label={<span className="sr">Price of {l.name}</span>} required value={l.price} onChange={(price) => change(i, { price })} /> },
            { key: 'Remove', label: '', render: (l, i) => <button type="button" className="icon-btn is-danger" aria-label={`Remove ${l.name}`} disabled={lines.length === 1} onClick={() => setLines(lines.filter((_, n) => n !== i))}><Trash2 size={16} /></button> },
          ]} /></div>
        <p className="is-wide sum-row"><span>New total {naira(total)}</span><b>{difference === 0 ? 'No change' : difference > 0 ? `${naira(difference)} more` : `${naira(-difference)} less`}</b></p>
        {invoice.kind === 'walkin' && difference !== 0 && <Field label={difference > 0 ? 'Extra paid by' : 'Refunded by'} as="select" value={method} onChange={(e) => setMethod(e.target.value)}><option>Cash</option><option>Transfer</option><option>POS</option></Field>}
        <Field wide label="Reason" required minLength={5} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
        <div className="form-actions"><Button tone="plain" onClick={onClose}>Close</Button><Button type="submit" busy={busy}>Save changes</Button></div>
      </form>
    </Dialog>
  );
}

const Letterhead = ({ branch, children }) => (
  <header className="letterhead"><img src="/logo.svg" alt="" width="64" height="64" /><div><h2>{COMPANY.name}</h2><p>{COMPANY.tagline}</p><p>{branch?.name} branch, {branch?.address}, {branch?.state} · {COMPANY.phone}</p></div><div className="doc-no">{children}</div></header>
);

export function InvoiceView() {
  const { id } = useParams();
  const { user } = useSession();
  const [open, setOpen] = useState('');
  const [copy, setCopy] = useState('customer');
  const { data: inv, error } = useQuery({ queryKey: ['/invoices', id], queryFn: () => api(`/invoices/${id}`) });
  const { data: groups } = useQuery({ queryKey: ['/product-groups'], queryFn: () => api('/product-groups'), enabled: copy === 'store' });
  if (error) return <Page area="Invoice" title="Invoice"><Alert>{error.message}</Alert></Page>;
  if (!inv) return <p className="loading">Loading...</p>;
  const active = inv.status === 'active';
  const sale = ['regular', 'walkin', 'partner'].includes(inv.kind);
  const paid = inv.payments.filter((p) => p.status === 'active').reduce((sum, p) => sum + p.amount, 0);
  const title = { estimate: 'Estimate', own: 'Own invoice' }[inv.kind] ?? 'Sales invoice';
  const storeOf = (l) => groups?.find((g) => g._id === l.group)?.storeGroup?.name ?? 'Others';
  const plain = [
    { label: '#', render: (l, i) => i + 1 }, { label: 'Description', render: (l) => <Two top={l.name} sub={l.description} /> }, { label: 'Store', render: (l) => l.branchName }, { label: 'Qty', num: true, render: (l) => num(l.qty) },
  ];
  return (
    <Page area="Invoice" title={`${title} ${inv.number}`} actions={<>
      {sale && <Button tone="plain" onClick={() => setCopy(copy === 'store' ? 'customer' : 'store')}>{copy === 'store' ? 'Customer copy' : 'Storekeeper copy'}</Button>}
      {user.isAdmin && active && sale && <Button tone="plain" onClick={() => setOpen('edit')}>Edit</Button>}
      {user.isAdmin && active && inv.kind !== 'estimate' && inv.day === today() && <Button tone="danger" onClick={() => setOpen('cancel')}>Cancel invoice</Button>}
      <Button onClick={() => window.print()}><Printer size={16} /> Print</Button></>}>
      <article className="paper">
        {!active && <div className="stamp">Cancelled</div>}
        <Letterhead branch={inv.branch}><b>{copy === 'store' ? 'Storekeeper copy' : title}</b><span>{inv.number}</span><span>{dayText(inv.day)}, {timeText(inv.createdAt)}</span></Letterhead>
        <dl className="facts"><div><dt>Customer</dt><dd>{inv.customerName}</dd></div><div><dt>Phone</dt><dd>{inv.customerPhone || '-'}</dd></div><div><dt>Served by</dt><dd>{inv.staff?.name}</dd></div>{inv.receivedBy && <div><dt>Received by</dt><dd>{inv.receivedBy}</dd></div>}</dl>
        {copy === 'store'
          ? Object.entries(Object.groupBy(inv.lines, storeOf)).map(([name, rows]) => <section key={name} className="store-part"><h3>{name}</h3><Table rows={rows} columns={plain} /><p className="sign">Issued by ____________________ &nbsp; Collected by ____________________</p></section>)
          : <>
            <Table rows={inv.lines} columns={[...plain, { label: 'Price', num: true, render: (l) => naira(l.price) }, { label: 'Amount', num: true, render: (l) => naira(l.amount) }]}
              footer={<tr><td colSpan={5}>Total</td><td className="num">{naira(inv.total)}</td></tr>} />
            <p className="words">{inWords(inv.total)}</p>
            {sale && <dl className="totals"><div><dt>Paid</dt><dd>{naira(paid)}</dd></div>{inv.customer && inv.edits.length === 0 && active && <><div><dt>Balance before</dt><dd><Balance value={inv.balanceBefore} /></dd></div><div><dt>Balance after</dt><dd><Balance value={inv.balanceAfter} /></dd></div></>}</dl>}
            {inv.payments.length > 0 && <p className="muted">Payments: {inv.payments.map((p) => `${p.number} ${p.method} ${naira(p.amount)}${p.status === 'reversed' ? ' (reversed)' : ''}`).join(', ')}</p>}
            {inv.note && <p>Note: {inv.note}</p>}
            {inv.kind === 'estimate' && <p className="muted">Prices are a guide and can change until the goods are paid for.</p>}
          </>}
      </article>
      {(inv.staffNote || inv.edits.length > 0 || !active) && (
        <Card title="History" className="no-print">
          {inv.staffNote && <p>Staff note: {inv.staffNote}</p>}
          {inv.edits.map((e) => <p key={e.at}>{dayText(e.at.slice(0, 10))}: {e.by?.name} changed the total from {naira(e.oldTotal)} to {naira(e.newTotal)}. Reason: {e.reason}</p>)}
          {!active && <p>Cancelled by {inv.cancellation?.by?.name}. Reason: {inv.cancellation?.reason}</p>}
        </Card>)}
      {open === 'edit' && <EditDialog invoice={inv} onClose={() => setOpen('')} />}
      {open === 'cancel' && <ReasonDialog title={`Cancel invoice ${inv.number}?`} intro="Stock goes back, the customer's balance is restored, and payments taken with this sale are reversed." action="Cancel invoice" onClose={() => setOpen('')} onConfirm={(reason) => api(`/invoices/${id}/cancel`, { method: 'POST', body: { reason } })} />}
    </Page>
  );
}
