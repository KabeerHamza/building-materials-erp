import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Banknote, Landmark, Plus, Printer, Undo2 } from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { Alert, Badge, Balance, BranchSelect, Button, CustomerPicker, DateRange, Dialog, Field, ListTable, MoneyBox, Page, readMoney, ReasonDialog, Register, Saved, Stats, Tick, Two, useList, useSave, useSearch } from '../components/ui.jsx';
import { api } from '../lib/api.js';
import { BANKS, COMPANY, dayText, inWords, naira, num, timeText, today } from '../lib/format.js';
import { useCan, useSession } from '../lib/session.jsx';

const thisMonth = () => ({ from: `${today().slice(0, 8)}01`, to: today() });
const justToday = () => ({ from: today(), to: today() });

const OFFICE = 'Office cash';
function PaymentDialog({ type, onClose, onSaved }) {
  const { user } = useSession();
  const { busy, error, save, fail } = useSave();
  const blank = { customer: null, amount: '', bank: '', method: 'Transfer' };
  const [f, setF] = useState(blank);
  const [paid, setPaid] = useState(null);
  const partner = type === 'partner';
  const noun = partner ? 'partner' : 'customer';
  const amount = readMoney(f.amount);
  const office = f.bank === OFFICE;
  const set = (patch) => { fail(''); setF({ ...f, ...patch }); };
  const submit = async (e) => {
    e.preventDefault();
    const missing = [!f.customer && `a ${noun}`, !amount && 'an amount greater than zero', !f.bank && 'the bank'].filter(Boolean);
    if (missing.length) { fail(`Please enter ${missing.join(', ')}.`); return; }
    const payment = await save(() => api('/payments', { method: 'POST', body: { customerId: f.customer._id, amount, method: office ? 'Cash' : f.method, bank: office ? '' : f.bank } }));
    if (payment) { setPaid(payment); onSaved(payment); }
  };
  if (paid) {
    return (
      <Dialog area="Payment recorded" title={paid.customerName} onClose={onClose}>
        <div className="ask"><Tick /><p>{naira(paid.amount)} has been credited. New balance: <b><Balance value={paid.balanceAfter} /></b></p>
          <div className="prints"><Link to={`/receipts/${paid._id}`} target="_blank"><i><Printer size={18} /></i><span><strong>Print receipt {paid.number}</strong><small>Opens in a new tab</small></span></Link></div>
          <div className="ask-actions"><Button tone="plain" onClick={() => { setPaid(null); setF(blank); }}>Add another</Button><Button onClick={onClose}>Done</Button></div></div>
      </Dialog>
    );
  }
  return (
    <Dialog area={partner ? 'Partner payment' : 'New payment'} title={partner ? 'Pay partner' : 'Add payment'} intro={`Credit a payment to a ${noun}'s account.`} onClose={onClose}>
      <form className="form" onSubmit={submit} noValidate>
        <Alert>{error}</Alert>
        <div className="is-wide"><CustomerPicker type={type} value={f.customer} onPick={(customer) => set({ customer })} /></div>
        {f.customer && <div className="shift is-wide" aria-live="polite"><div><span>Current balance</span><strong><Balance value={f.customer.balance} /></strong></div><ArrowRight size={20} aria-hidden="true" /><div><span>After this payment</span><strong><Balance value={f.customer.balance + amount} /></strong></div></div>}
        <MoneyBox label="Amount" required value={f.amount} onChange={(v) => set({ amount: v })} />
        <Field label="Branch" readOnly value={user.branch.name} />
        <Field label="Bank" as="select" required value={f.bank} onChange={(e) => set({ bank: e.target.value })}><option value="">Select where the money went</option><option>{OFFICE}</option>{BANKS.map((b) => <option key={b}>{b}</option>)}</Field>
        <Field label="Type" as="select" disabled={office || !f.bank} value={office ? 'Cash' : f.method} onChange={(e) => set({ method: e.target.value })}>{office ? <option>Cash</option> : <><option value="Transfer">Electronic transfer</option><option>POS</option></>}</Field>
        <div className="form-actions"><Button tone="plain" onClick={() => { fail(''); setF(blank); }}>Clear</Button><Button type="submit" busy={busy}>{partner ? 'Pay partner' : 'Add payment'}</Button></div>
      </form>
    </Dialog>
  );
}

const TYPES = { regular: 'Account payment', partner: 'Partner payment', walkin: 'Walk-in sale' };
/** Add Payment, Pay Partner, Daily Payments and List Payments are the same register with different dates and buttons. */
export function Payments({ mode }) {
  const P = {
    add: { area: 'Payments / Record payment', title: 'Add Payment', intro: "Credit customer payments and print receipts. Today's payments are listed below.", add: 'regular', button: 'Add payment', types: 'regular,walkin', daily: true },
    partner: { area: 'Partners / Record payment', title: 'Pay Partner', intro: "Credit payments to partner accounts. Today's partner payments are listed below.", add: 'partner', button: 'Pay partner', types: 'partner', daily: true },
    daily: { area: 'Payments / Daily overview', title: 'Daily Payments', intro: 'Every payment taken today, at the till or through Add Payment.', daily: true },
    list: { area: 'Payments / Register', title: 'List Payments', intro: 'Payments for any dates. Reversed payments are shown but not counted.' },
  }[mode];
  const { user } = useSession();
  const search = useSearch();
  const [range, setRange] = useState(P.daily ? justToday : thisMonth);
  const [tab, setTab] = useState('all');
  const [f, setF] = useState({ type: P.types ?? '', branch: '' });
  const [open, setOpen] = useState(null);
  const [fresh, setFresh] = useState(null);
  const list = useList('/payments', { q: search.q, tab, ...f, ...(P.daily ? justToday() : range) });
  const { sums = {}, counts = {}, expenses = 0, accounts = 0 } = list.data ?? {};
  const cash = sums.Cash ?? 0;
  const bank = (sums.Transfer ?? 0) + (sums.POS ?? 0);
  const when = P.daily ? 'today' : 'in these dates';
  return (
    <Page area={P.area} title={P.title} pill={P.daily && 'Today'} intro={P.intro} actions={P.daily && <>
      <div className="head-fact"><span>Business date</span><strong>{dayText(today())}</strong></div>
      {P.add && <Button onClick={() => setOpen({ add: true })}><Plus size={18} /> {P.button}</Button>}</>}>
      <Stats items={mode === 'partner'
        ? [['Cash', naira(cash), `Paid in cash ${when}`], ['Bank transfers', naira(bank), 'Transfer and POS'], ['Partners paid', num(accounts), `Accounts credited ${when}`], ['Total paid', naira(cash + bank), 'Cash and bank together', true]]
        : [['Cash', naira(cash), `Taken in cash ${when}`], ['Bank transfers', naira(bank), 'Transfer and POS'], ['Expenses', naira(expenses), `Spent ${when}`], ['Grand total', naira(cash - expenses), 'Cash less expenses', true]]} />
      {fresh && !open && <Saved title="Payment recorded" onClose={() => setFresh(null)} link={<Link className="btn btn-primary" to={`/receipts/${fresh._id}`} target="_blank"><Printer size={16} /> Print receipt</Link>}>{naira(fresh.amount)} from {fresh.customerName}. Receipt {fresh.number}.</Saved>}
      <Register tab={tab} onTab={setTab} tabs={[['all', 'All payments', counts.all], ['cash', 'Cash', counts.cash], ['bank', 'Bank', counts.bank], ['reversed', 'Reversed', counts.reversed]]} search={search} placeholder="Search customer, receipt, bank..."
        filters={(mode === 'list' || (user.isAdmin && mode === 'daily')) && <>
          {mode === 'list' && <select aria-label="Customer type" value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}><option value="">Any customer</option><option value="regular">Regular</option><option value="walkin">Walk-in</option><option value="partner">Partner</option></select>}
          {user.isAdmin && <BranchSelect value={f.branch} onChange={(branch) => setF({ ...f, branch })} />}{!P.daily && <DateRange {...range} onChange={setRange} />}</>}>
        <ListTable list={list} empty={P.daily ? 'No payments recorded today yet.' : 'No payments for these dates.'} rowClass={(r) => (r.status === 'reversed' ? 'is-cancelled' : r._id === fresh?._id ? 'is-new' : '')} columns={[
          { label: 'Receipt', sort: 'number', render: (r) => <Link className="pill-link" to={`/receipts/${r._id}`}><Printer size={14} /> {r.number}</Link> },
          { label: 'Customer', sort: 'customerName', render: (r) => <Two top={r.customerName} sub={r.invoiceNumber ? `Invoice ${r.invoiceNumber}` : undefined} /> }, { label: 'Amount', sort: 'amount', num: true, render: (r) => <b>{naira(r.amount)}</b> },
          { label: 'Channel', render: (r) => (r.method === 'Cash' ? <span className="channel is-cash"><Banknote size={14} /> Cash</span> : <span className="channel"><Landmark size={14} /> Bank</span>) }, { label: 'Bank', sort: 'bank', render: (r) => (r.method === 'Cash' ? OFFICE : <Two top={r.bank || 'Not given'} sub={r.method} />) },
          { label: 'Type', render: (r) => TYPES[r.customerType] }, ...(user.isAdmin ? [{ label: 'Branch', render: (r) => r.branch?.name }] : []),
          { label: 'Time', sort: 'createdAt', render: (r) => (P.daily ? timeText(r.createdAt) : <Two top={dayText(r.day)} sub={timeText(r.createdAt)} />) }, { label: 'Prepared by', render: (r) => r.staff?.name },
          { key: 'Reverse', label: '', render: (r) => (r.status === 'reversed' ? <Badge tone="off">Reversed</Badge> : r.invoice ? <span className="muted">At sale</span> : user.isAdmin && mode !== 'daily' ? <button type="button" className="undo" onClick={() => setOpen({ reverse: r })}><Undo2 size={14} /> Reverse</button> : null) },
        ]} />
      </Register>
      {open?.add && <PaymentDialog type={P.add} onSaved={setFresh} onClose={() => setOpen(null)} />}
      {open?.reverse && <ReasonDialog title={`Reverse payment ${open.reverse.number}?`} intro={`${naira(open.reverse.amount)} comes off ${open.reverse.customerName}'s balance. Only the customer's latest transaction can be reversed.`} action="Reverse payment" onClose={() => setOpen(null)} onConfirm={(reason) => api(`/payments/${open.reverse._id}/reverse`, { method: 'POST', body: { reason } })} />}
    </Page>
  );
}

export function Receipt() {
  const { id } = useParams();
  const { data: p, error } = useQuery({ queryKey: ['/payments', id], queryFn: () => api(`/payments/${id}`) });
  if (error) return <Page area="Payment" title="Receipt"><Alert>{error.message}</Alert></Page>;
  if (!p) return <p className="loading">Loading...</p>;
  return (
    <Page area="Payment" title={`Receipt ${p.number}`} actions={<Button onClick={() => window.print()}><Printer size={16} /> Print</Button>}>
      <article className="paper is-receipt">
        {p.status === 'reversed' && <div className="stamp">Reversed</div>}
        <header className="receipt-head"><img src="/logo.svg" alt="" width="56" height="56" /><h2>{COMPANY.name}</h2><p>{p.branch?.name} branch, {p.branch?.address}</p><h3>{p.amount < 0 ? 'Refund' : 'Payment receipt'}</h3></header>
        <dl className="facts is-list">
          {[['Receipt', p.number], ['Date', `${dayText(p.day)}, ${timeText(p.createdAt)}`], ['Customer', p.customerName], ['Method', [p.method, p.bank].filter(Boolean).join(', ')], p.invoiceNumber && ['Invoice', p.invoiceNumber], ['Received by', p.staff?.name]].filter(Boolean).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
          {p.customer && <><div><dt>Balance before</dt><dd><Balance value={p.balanceBefore} /></dd></div><div><dt>Balance after</dt><dd><Balance value={p.balanceAfter} /></dd></div></>}
        </dl>
        <div className="grand"><span>Amount</span><strong>{naira(p.amount)}</strong></div><p className="words">{inWords(p.amount)}</p>
      </article>
    </Page>
  );
}

const EXPENSES = {
  office: { area: 'Expenditure / Office', title: 'Office Expenses', intro: 'Money spent running the business.', permission: 'expense.office' },
  customer: { area: 'Expenditure / Customers', title: 'Customer Expenses', intro: 'Money spent for a customer. It is taken off their balance.', permission: 'expense.customer' },
  partner: { area: 'Partners / Expenses', title: 'Partner Expenses', intro: 'Money spent for a partner. It is taken off their balance.', permission: 'partner.expense' },
  '': { area: 'Expenditure / Register', title: 'View Expenses', intro: 'Every expense recorded, for any dates.' },
};
function ExpenseDialog({ type, onClose }) {
  const { busy, error, save, fail } = useSave();
  const [customer, setCustomer] = useState(null);
  const [amount, setAmount] = useState('');
  const [f, setF] = useState({ payee: '', description: '', approvedBy: '' });
  const set = (key) => (e) => setF({ ...f, [key]: e.target.value });
  const submit = async (e) => {
    e.preventDefault();
    if (type !== 'office' && !customer) { fail('Select an account first.'); return; }
    const saved = await save(() => api('/expenses', { method: 'POST', body: { type, customerId: customer?._id, amount: readMoney(amount), ...f } }));
    if (saved) onClose(saved);
  };
  return (
    <Dialog area="New expense" title="Add expense" intro={EXPENSES[type].intro} onClose={() => onClose()}>
      <form className="form" onSubmit={submit}>
        <Alert>{error}</Alert>
        {type === 'office' ? <Field label="Paid to" required maxLength={120} value={f.payee} onChange={set('payee')} /> : <CustomerPicker type={type === 'partner' ? 'partner' : 'regular'} value={customer} onPick={setCustomer} />}
        <MoneyBox label="Amount" required value={amount} onChange={setAmount} />
        {customer && <div className="shift is-wide"><div><span>Current balance</span><strong><Balance value={customer.balance} /></strong></div><ArrowRight size={20} aria-hidden="true" /><div><span>After this expense</span><strong><Balance value={customer.balance - readMoney(amount)} /></strong></div></div>}
        <Field label="What it was for" required minLength={2} maxLength={120} value={f.description} onChange={set('description')} /><Field label="Approved by" maxLength={120} value={f.approvedBy} onChange={set('approvedBy')} />
        <div className="form-actions"><Button tone="plain" onClick={() => onClose()}>Cancel</Button><Button type="submit" busy={busy}>Add expense</Button></div>
      </form>
    </Dialog>
  );
}
/** One register for the three kinds of expense, and for all of them together when no type is given. */
export function Expenses({ type = '' }) {
  const E = EXPENSES[type];
  const can = useCan();
  const search = useSearch();
  const [tab, setTab] = useState('');
  const [range, setRange] = useState(thisMonth);
  const [open, setOpen] = useState(false);
  const [fresh, setFresh] = useState(null);
  const list = useList('/expenses', { q: search.q, type: type || tab, ...range });
  const { today: now, month, sum, total } = list.data ?? {};
  return (
    <Page area={E.area} title={E.title} intro={E.intro} actions={type && can(E.permission) && <Button onClick={() => setOpen(true)}><Plus size={18} /> Add expense</Button>}>
      <Stats items={[['Today', naira(now), 'Spent so far today'], ['This month', naira(month), 'Since the first of the month'], ['Records listed', num(total), 'Matching the filters below'], ['Total listed', naira(sum), 'Sum of the records below', true]]} />
      {fresh && <Saved title="Expense recorded" onClose={() => setFresh(null)}>{naira(fresh.amount)} for {fresh.description}. Number {fresh.number}.</Saved>}
      <Register tab={tab} onTab={setTab} tabs={type ? null : [['', 'All expenses'], ['office', 'Office'], ['customer', 'Customer'], ['partner', 'Partner']]} search={search} placeholder="Search number, payee or purpose..." filters={<DateRange {...range} onChange={setRange} />}>
        <ListTable list={list} empty="No expenses for these dates." rowClass={(r) => (r._id === fresh?._id ? 'is-new' : '')} columns={[
          { label: 'Number', sort: 'number', render: (r) => <b>{r.number}</b> }, { label: 'Paid to', sort: 'payee', render: (r) => <Two top={r.payee} sub={`${r.type[0].toUpperCase()}${r.type.slice(1)} expense`} /> }, { label: 'For', sort: 'description', render: (r) => <Two top={r.description} sub={r.approvedBy && `Approved by ${r.approvedBy}`} /> },
          { label: 'Amount', sort: 'amount', num: true, render: (r) => <b>{naira(r.amount)}</b> }, { label: 'Date', sort: 'day', render: (r) => <Two top={dayText(r.day)} sub={timeText(r.createdAt)} /> }, { label: 'Recorded by', render: (r) => <Two top={r.staff?.name} sub={r.branch?.name} /> },
        ]} />
      </Register>
      {open && <ExpenseDialog type={type} onClose={(x) => { setOpen(false); if (x) setFresh(x); }} />}
    </Page>
  );
}

function DebitDialog({ onClose }) {
  const { busy, error, save, fail } = useSave();
  const [customer, setCustomer] = useState(null);
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const submit = async (e) => {
    e.preventDefault();
    if (!customer) { fail('Select a partner first.'); return; }
    const entry = await save(() => api('/partners/debit', { method: 'POST', body: { customerId: customer._id, amount: readMoney(amount), description } }));
    if (entry) onClose({ ...entry, name: customer.name });
  };
  return (
    <Dialog area="New debit · dated today" title="Debit partner account" intro="It is recorded today under your name and taken off the partner's balance." onClose={() => onClose()}>
      <form className="form" onSubmit={submit}>
        <Alert>{error}</Alert>
        <CustomerPicker type="partner" value={customer} onPick={setCustomer} /><MoneyBox label="Amount" required value={amount} onChange={setAmount} />
        {customer && <div className="shift is-wide"><div><span>Current balance</span><strong><Balance value={customer.balance} /></strong></div><ArrowRight size={20} aria-hidden="true" /><div><span>After this debit</span><strong><Balance value={customer.balance - readMoney(amount)} /></strong></div></div>}
        <Field wide label="Description" required minLength={5} maxLength={500} value={description} onChange={(e) => setDescription(e.target.value)} />
        <div className="form-actions"><Button tone="plain" onClick={() => onClose()}>Cancel</Button><Button type="submit" busy={busy}>Debit partner</Button></div>
      </form>
    </Dialog>
  );
}
export function DebitPartner() {
  const search = useSearch();
  const [tab, setTab] = useState('');
  const [open, setOpen] = useState(false);
  const [fresh, setFresh] = useState(null);
  const list = useList('/partners/debits', { q: search.q, tab });
  const { all, partners, today: now, month } = list.data ?? {};
  return (
    <Page area="My Invoice / Debit partner" title="Debit Partner Account" intro="Debit a partner account. The amount is taken off the partner's balance." actions={<Button onClick={() => setOpen(true)}><Plus size={18} /> Debit partner</Button>}>
      <Stats items={[['Today', naira(now?.total), `${num(now?.n)} recorded today`], ['This month', naira(month?.total), `${num(month?.n)} recorded this month`], ['Partners', num(partners), 'Partner accounts'], ['Listed', num(list.data?.total), 'Partner debits, newest first', true]]} />
      {fresh && <Saved title="Partner debited" onClose={() => setFresh(null)}>{naira(-fresh.delta)} taken off {fresh.name}. Reference {fresh.ref}. New balance: <Balance value={fresh.balanceAfter} />.</Saved>}
      <Register tab={tab} onTab={setTab} tabs={[['', 'All', all], ['today', 'Today', now?.n]]} search={search} placeholder="Search partner, description, reference...">
        <ListTable list={list} empty="No partner debits match." rowClass={(r) => (r._id === fresh?._id ? 'is-new' : '')} columns={[
          { label: 'Date', sort: 'day', render: (r) => <Two top={dayText(r.day)} sub={timeText(r.createdAt)} /> }, { label: 'Reference', sort: 'ref', render: (r) => r.ref }, { label: 'Partner', render: (r) => <Two top={r.customer?.name} sub={r.customer?.code} /> },
          { label: 'Amount', sort: 'delta', num: true, render: (r) => <b>{naira(-r.delta)}</b> }, { label: 'Description', sort: 'note', render: (r) => r.note }, { label: 'Branch', render: (r) => r.branch?.name }, { label: 'Approved by', render: (r) => r.staff?.name },
        ]} />
      </Register>
      {open && <DebitDialog onClose={(entry) => { setOpen(false); if (entry) setFresh(entry); }} />}
    </Page>
  );
}
