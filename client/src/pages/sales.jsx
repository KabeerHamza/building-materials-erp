import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { Icon } from '../components/icon.jsx';
import { Act, Alert, Badge, Balance, BranchField, BusinessDate, Button, Card, CustomerPicker, Dialog, Doc, Field, ListFoot, ListTable, MoneyField, Page, PrintHead, readMoney, ReasonDialog, Register, useTabTitle, ReportForm, span, Stats, StockPicker, Table, Two, useList, useSave, useSearch } from '../components/ui.jsx';
import { api, query } from '../lib/api.js';
import { COMPANY, count, dayText, dmy, fromKobo, inWords, naira, num, timeText, today } from '../lib/format.js';
import { useSession } from '../lib/session.jsx';

const SOLD = ['regular', 'walkin', 'partner'];
const editable = (inv, user) => user.isAdmin && inv.status === 'active' && SOLD.includes(inv.kind);
const cancellable = (inv, user) => user.isAdmin && inv.status === 'active' && inv.kind !== 'estimate' && inv.day === today();
const cancelText = { title: 'Cancel this invoice?', intro: "Stock goes back, the customer's balance is restored, and payments taken with this sale are reversed.", action: 'Cancel invoice' };
const cancelInvoice = (id) => (reason) => api(`/invoices/${id}/cancel`, { method: 'POST', body: { reason } });
function Documents({ invoice: r }) {
  return <div className="docs"><b>#{r.number}</b><Doc icon="file-text-o" to={`/invoices/${r._id}`}>{r.kind === 'estimate' ? 'Estimate' : 'Invoice'}</Doc>{SOLD.includes(r.kind) && <Doc icon="cubes" to={`/invoices/${r._id}?copy=store`}>Storekeeper</Doc>}<Doc to={`/invoices/${r._id}?copy=mini`}>Mini</Doc></div>;
}
/** Loads the whole invoice, then opens the edit window. */
function EditFromList({ id, onClose }) {
  const { data, error } = useQuery({ queryKey: ['/invoices', id, 'edit'], queryFn: () => api(`/invoices/${id}`), gcTime: 0 });
  if (error) return <Dialog title="Edit invoice" onClose={onClose}><Alert>{error.message}</Alert></Dialog>;
  return data ? <EditDialog invoice={data} onClose={onClose} /> : null;
}

const FIX = "Cancelling is available for today's active invoices. Use Edit to correct one instead.";
const DAILY = {
  sales: { kinds: 'regular,walkin', area: 'Sales / Daily overview', title: 'Daily invoices', intro: 'Manage today’s sales, print documents and correct or cancel invoices.' },
  partner: { kinds: 'partner', area: 'Partners / Daily overview', title: 'Partner invoices', intro: 'Manage today’s partner sales, print documents and correct or cancel invoices.' },
  own: { kinds: 'own', area: 'My Invoice / Daily overview', title: 'Own invoices', intro: 'Today’s own invoices: print them, or cancel one raised by mistake.' },
  estimate: { kinds: 'estimate', area: 'Estimate / Daily overview', title: 'Daily estimates', intro: 'Cost estimates given out today. They change no stock and no balance.' },
};
export function DailyInvoices({ of }) {
  const D = DAILY[of];
  const { user } = useSession();
  const search = useSearch();
  const [status, setStatus] = useState('');
  const [staff, setStaff] = useState('');
  const [open, setOpen] = useState(null);
  const list = useList('/invoices', { kind: D.kinds, q: search.q, status, staff, from: today(), to: today() }, '-createdAt');
  const { active = {}, cancelled = {}, edited, expenses = 0, users = [] } = list.data ?? {};
  const estimate = of === 'estimate';
  const who = of === 'partner' || of === 'own' ? 'Partner' : 'Customer';
  const all = active.count === undefined ? undefined : active.count + cancelled.count;
  return (
    <Page area={D.area} title={D.title} pill="Today" intro={D.intro} actions={<BusinessDate branches={user.isAdmin ? 'All branches' : user.branch.name} />}>
      <Stats items={estimate
        ? [['Estimates', num(active.count), 'Given out today'], ['Total value', naira(active.total), 'Not counted as sales', true]]
        : [['Active sales', naira(active.total), count(active.count ?? 0, 'active invoice')], ['Expenses incurred', naira(expenses), 'Recorded today'], ['Net total', naira((active.total ?? 0) - expenses), 'Sales less expenses', true], ['Cancelled invoices', num(cancelled.count), naira(cancelled.total), false, cancelled.count > 0]]} />
      <Register tab={status} onTab={setStatus} tabs={estimate ? [['', 'All estimates', all]] : [['', 'All invoices', all], ['active', 'Active', active.count], ['cancelled', 'Cancelled', cancelled.count], ...(of === 'own' ? [] : [['edited', 'Edited invoices', edited]])]} search={search} placeholder={`Search invoice or ${who.toLowerCase()}...`}
        filters={<label>By user <select aria-label="By user" value={staff} onChange={(e) => setStaff(e.target.value)}><option value="">All users</option>{users.map((u) => <option key={u._id} value={u._id}>{u.name}</option>)}</select></label>}>
        <ListTable list={list} empty={estimate ? 'No estimates given out today yet.' : 'No invoices match today.'} rowClass={(r) => (r.status === 'cancelled' ? 'is-cancelled' : '')} columns={[
          { label: 'Invoice / Documents', sort: 'number', render: (r) => <Documents invoice={r} /> }, { label: who, sort: 'customerName', render: (r) => <Two top={r.customerName} sub={r.kind === 'walkin' ? 'Walk-in' : r.customerPhone} /> },
          { label: 'Amount', sort: 'total', num: true, render: (r) => <b>{naira(r.total)}</b> }, { label: 'Time', sort: 'createdAt', render: (r) => timeText(r.createdAt) }, { label: 'Branch', sort: 'branch.name', render: (r) => r.branch?.name }, { label: 'Prepared by', sort: 'staff.name', render: (r) => r.staff?.name },
          { label: 'Status', sort: 'status', render: (r) => (r.status === 'cancelled' ? <Badge tone="off">Cancelled</Badge> : r.edits?.length ? <Badge tone="warn">Edited</Badge> : <Badge>Active</Badge>) },
          ...(user.isAdmin && !estimate ? [{ key: 'Actions', label: '', render: (r) => <div className="acts is-stacked">{editable(r, user) && <Act icon="pencil" onClick={() => setOpen({ edit: r._id })}>Edit</Act>}{cancellable(r, user) && <Act danger icon="ban" onClick={() => setOpen({ cancel: r })}>Cancel</Act>}</div> }] : []),
        ]} />
        {all !== undefined && <ListFoot note={{ sales: FIX, partner: FIX, own: "Cancelling is available for today's active own invoices.", estimate: 'Estimates are kept as they are.' }[of]}>{count(all, estimate ? 'estimate' : 'invoice')} today</ListFoot>}
      </Register>
      {open?.edit && <EditFromList id={open.edit} onClose={() => setOpen(null)} />}
      {open?.cancel && <ReasonDialog {...cancelText} title={`Cancel invoice ${open.cancel.number}?`} onClose={() => setOpen(null)} onConfirm={cancelInvoice(open.cancel._id)} />}
    </Page>
  );
}

const daysIn = ({ from, to }) => Math.round((Date.parse(to) - Date.parse(from)) / 864e5) + 1;
export function ListInvoices() {
  const { user } = useSession();
  const search = useSearch();
  const [draft, setDraft] = useState({ branch: user.isAdmin ? '' : user.branch.id, customer: null });
  const [f, setF] = useState(() => ({ from: today(), to: today(), branch: draft.branch }));
  const [kind, setKind] = useState('');
  const [open, setOpen] = useState('');
  const all = SOLD.join(',');
  const where = { branch: f.branch, customer: f.customer?._id, from: f.from, to: f.to };
  const list = useList('/invoices', { kind: kind || all, q: search.q, ...where }, '-number');
  // The cards cover every kind, whichever tab is open.
  const { data: totals } = useQuery({ queryKey: ['/invoices', 'totals', where], queryFn: () => api(`/invoices${query({ kind: all, limit: 1, ...where })}`), placeholderData: (o) => o });
  const of = (k) => totals?.kinds[k] ?? { total: 0, count: 0 };
  const total = totals?.active ?? { total: 0, count: 0 };
  const days = daysIn(f);
  return (
    <Page area="Report / Invoices" title="List Invoices" intro="Every sales invoice for a period, by branch and customer. Open one to print it, or correct it from its row." actions={<Button disabled={!list.data?.total} onClick={() => window.print()}><Icon name="print" /> Print report</Button>}>
      <ReportForm range={{ from: f.from, to: f.to }} button="Show report" onRun={(range) => setF({ ...range, ...draft })} after={<>
        <BranchField value={draft.branch} disabled={!user.isAdmin} onChange={(branch) => setDraft({ ...draft, branch })} />
        <div className="report-who"><CustomerPicker hint="All customers" value={draft.customer} onPick={(customer) => setDraft({ ...draft, customer })} />{draft.customer && <button type="button" className="link" onClick={() => setDraft({ ...draft, customer: null })}>All customers</button>}</div></>} />
      <Stats items={[['Total sales', naira(total.total), count(total.count, 'invoice'), true], ['Regular', naira(of('regular').total), count(of('regular').count, 'invoice')], ['Walk-in', naira(of('walkin').total), count(of('walkin').count, 'invoice')], ['Partners', naira(of('partner').total), count(of('partner').count, 'invoice')], ['Average per day', naira(Math.round(total.total / days)), `Over ${count(days, 'day')}`]]} />
      <Register tab={kind} onTab={setKind} tabs={[['', 'All', total.count], ['regular', 'Regular', of('regular').count], ['walkin', 'Walk-in', of('walkin').count], ['partner', 'Partner', of('partner').count]]} search={search} placeholder="Search invoice or customer...">
        <PrintHead title="List Invoices">{span(f)}{f.customer && ` · ${f.customer.name}`}</PrintHead>
        <ListTable list={list} empty="No invoices match. Try a longer period." rowClass={(r) => (r.status === 'cancelled' ? 'is-cancelled' : '')} columns={[
          { label: '#', render: (r, i) => (list.page - 1) * (list.data?.limit ?? 0) + i + 1 }, { label: 'Invoice', sort: 'number', render: (r) => <Documents invoice={r} /> }, { label: 'Customer', sort: 'customerName', render: (r) => <Two top={r.customerName} sub={{ walkin: 'Walk-in', partner: 'Partner' }[r.kind] ?? r.customerPhone} /> },
          { label: 'Amount', sort: 'total', num: true, render: (r) => <b>{naira(r.total)}</b> }, { label: 'Date', sort: 'day', render: (r) => dmy(r.day) }, { label: 'Branch', sort: 'branch.name', render: (r) => r.branch?.name }, { label: 'Prepared by', sort: 'staff.name', render: (r) => r.staff?.name },
          { label: 'Action', render: (r) => (r.status === 'cancelled' ? <Badge tone="off">Cancelled</Badge> : editable(r, user) ? <Act icon="pencil" onClick={() => setOpen(r._id)}>Edit</Act> : '-') },
        ]} />
      </Register>
      {open && <EditFromList id={open} onClose={() => setOpen('')} />}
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
    <Dialog wide area="Correct an invoice" title={`Edit invoice ${invoice.number}`} intro="Stock and the balance move by the difference only. The old lines are kept in the history." onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <Alert>{error}</Alert>
        <div className="is-wide"><StockPicker label="Add a product" onPick={add} />
          <Table rows={lines} columns={[
            { label: 'Product', render: (l) => <Two top={`${l.name} ${l.description}`} sub={l.branchName} /> },
            { label: 'Qty', render: (l, i) => <input aria-label={`Quantity of ${l.name}`} className="cell" type="number" min="1" required value={l.qty} onChange={(e) => change(i, { qty: e.target.value })} /> },
            { label: 'Price (₦)', render: (l, i) => <MoneyField label={<span className="sr">Price of {l.name}</span>} required value={l.price} onChange={(price) => change(i, { price })} /> },
            { key: 'Remove', label: '', render: (l, i) => <button type="button" className="icon-btn is-danger" aria-label={`Remove ${l.name}`} disabled={lines.length === 1} onClick={() => setLines(lines.filter((_, n) => n !== i))}><Icon name="trash-o" /></button> },
          ]} /></div>
        <p className="is-wide sum-row"><span>New total {naira(total)}</span><b>{difference === 0 ? 'No change' : difference > 0 ? `${naira(difference)} more` : `${naira(-difference)} less`}</b></p>
        {invoice.kind === 'walkin' && difference !== 0 && <Field label={difference > 0 ? 'Extra paid by' : 'Refunded by'} as="select" value={method} onChange={(e) => setMethod(e.target.value)}><option>Cash</option><option>Transfer</option><option>POS</option></Field>}
        <Field wide label="Reason" required minLength={5} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
        <div className="form-actions"><Button tone="plain" onClick={onClose}>Close</Button><Button type="submit" busy={busy}><Icon name="check" /> Save changes</Button></div>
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
  const [copy, setCopy] = useState(['store', 'mini'].includes(params.get('copy')) ? params.get('copy') : 'customer');
  const { data: inv, error } = useQuery({ queryKey: ['/invoices', id], queryFn: () => api(`/invoices/${id}`) });
  useTabTitle(inv && `${inv.kind === 'estimate' ? 'Estimate' : 'Invoice'} ${inv.number}`);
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
      <div className="tabs" role="group" aria-label="Copy">{[['customer', title === 'Estimate' ? 'Estimate' : 'Invoice'], ...(sale ? [['store', 'Storekeeper']] : []), ['mini', 'Mini']].map(([key, label]) => <button type="button" key={key} aria-pressed={copy === key} onClick={() => setCopy(key)}>{label}</button>)}</div>
      {editable(inv, user) && <Button tone="plain" onClick={() => setOpen('edit')}>Edit</Button>}
      {cancellable(inv, user) && <Button tone="danger" onClick={() => setOpen('cancel')}>Cancel invoice</Button>}
      <Button onClick={() => window.print()}><Icon name="print" /> Print</Button></>}>
      <article className={`paper ${copy === 'mini' ? 'is-receipt is-mini' : ''}`}>
        {!active && <div className="stamp">Cancelled</div>}
        <Letterhead branch={inv.branch}><b>{copy === 'store' ? 'Storekeeper copy' : title}</b><span>{inv.number}</span><span>{dayText(inv.day)}, {timeText(inv.createdAt)}</span></Letterhead>
        <dl className="facts"><div><dt>Customer</dt><dd>{inv.customerName}</dd></div><div><dt>Phone</dt><dd>{inv.customerPhone || '-'}</dd></div><div><dt>Served by</dt><dd>{inv.staff?.name}</dd></div>{inv.receivedBy && <div><dt>Received by</dt><dd>{inv.receivedBy}</dd></div>}</dl>
        {copy === 'mini' ? <>
          <Table rows={inv.lines} columns={[{ label: 'Item', render: (l) => <Two top={`${l.name} ${l.description}`.trim()} sub={`${num(l.qty)} × ${naira(l.price)}`} /> }, { label: 'Amount', num: true, render: (l) => naira(l.amount) }]} footer={<tr><td>Total</td><td className="num">{naira(inv.total)}</td></tr>} />
          {sale && <dl className="totals"><div><dt>Paid</dt><dd>{naira(paid)}</dd></div></dl>}<p className="words">{inWords(inv.total)}</p></> : copy === 'store'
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
      {open === 'cancel' && <ReasonDialog {...cancelText} title={`Cancel invoice ${inv.number}?`} onClose={() => setOpen('')} onConfirm={cancelInvoice(id)} />}
    </Page>
  );
}
