import { useQuery } from '@tanstack/react-query';
import { Printer, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { Alert, Badge, Balance, BranchSelect, Button, Card, DateRange, Dialog, Field, ListTable, MoneyField, Page, readMoney, ReasonDialog, Register, Stats, StockPicker, Table, Two, useList, useSave, useSearch } from '../components/ui.jsx';
import { api } from '../lib/api.js';
import { COMPANY, dayText, fromKobo, inWords, naira, num, timeText, today } from '../lib/format.js';
import { useSession } from '../lib/session.jsx';

export const KIND_NAMES = { regular: 'Regular', walkin: 'Walk-in', partner: 'Partner', own: 'Own invoice', estimate: 'Estimate' };
export function InvoiceList({ kinds, area, title, daily }) {
  const { user } = useSession();
  const search = useSearch();
  const [range, setRange] = useState(() => (daily ? { from: today(), to: today() } : { from: `${today().slice(0, 8)}01`, to: today() }));
  const [status, setStatus] = useState('');
  const [branch, setBranch] = useState('');
  const list = useList('/invoices', { kind: kinds, q: search.q, status, branch, ...range });
  const { active = {}, cancelled = {}, expenses = 0 } = list.data ?? {};
  const many = kinds.includes(',');
  const estimate = kinds === 'estimate';
  const count = (n) => `${num(n)} ${n === 1 ? 'record' : 'records'}`;
  return (
    <Page area={area} title={title} pill={daily && range.from === today() && range.to === today() && 'Today'} intro={estimate ? 'Price lists given to customers. They change no stock and no balance.' : 'Open a number to print it, see its history, or correct it.'}>
      <Stats items={estimate ? [['Estimates', num(active.count), 'In these dates'], ['Total value', naira(active.total), 'Not counted as sales', true]] : [
        ['Active sales', naira(active.total), count(active.count)], ['Expenses incurred', naira(expenses), 'Spent in the same dates'], ['Cancelled', naira(cancelled.total), count(cancelled.count)], ['Net total', naira((active.total ?? 0) - expenses), 'Sales less expenses', true]]} />
      <Register tab={status} onTab={setStatus} tabs={estimate ? null : [['', 'All', (active.count ?? 0) + (cancelled.count ?? 0)], ['active', 'Active', active.count], ['cancelled', 'Cancelled', cancelled.count]]} search={search} placeholder="Search invoice number or customer..."
        filters={<>{user.isAdmin && <BranchSelect value={branch} onChange={setBranch} />}<DateRange {...range} onChange={setRange} /></>}>
        <ListTable list={list} empty="No invoices for these dates." rowClass={(r) => (r.status === 'cancelled' ? 'is-cancelled' : '')} columns={[
          { label: 'Invoice', sort: 'number', render: (r) => <Link className="pill-link" to={`/invoices/${r._id}`}><Printer size={14} /> {r.number}</Link> }, { label: 'Customer', sort: 'customerName', render: (r) => <Two top={r.customerName} sub={many ? KIND_NAMES[r.kind] : r.customerPhone} /> },
          { label: 'Amount', sort: 'total', num: true, render: (r) => <b>{naira(r.total)}</b> }, { label: 'Date', sort: 'day', render: (r) => <Two top={dayText(r.day)} sub={timeText(r.createdAt)} /> }, { label: 'Prepared by', render: (r) => <Two top={r.staff?.name} sub={r.branch?.name} /> },
          { label: 'Status', render: (r) => (r.status === 'active' ? <Badge>Active</Badge> : <Badge tone="off">Cancelled</Badge>) },
        ]} />
      </Register>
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
  const [params] = useSearchParams();
  const [copy, setCopy] = useState(params.get('copy') === 'store' ? 'store' : 'customer');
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
