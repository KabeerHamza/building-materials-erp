import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { Icon } from '../components/icon.jsx';
import { Act, Alert, Badge, Balance, BranchField, BranchSelect, BusinessDate, Button, ClearButton, CustomerPicker, Dialog, Doc, Field, Letterhead, ListTable, MoneyBox, Page, PrintHead, readMoney, ReasonDialog, Register, useTabTitle, ReportEmpty, ReportForm, Saved, span, Stats, Table, Tick, Two, useBranches, useList, useSave, useSearch } from '../components/ui.jsx';
import { api } from '../lib/api.js';
import { BANKS, COMPANY, count, dayText, dmy, inWords, naira, num, timeText, today } from '../lib/format.js';
import { useSession } from '../lib/session.jsx';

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
          <div className="prints"><Link to={`/receipts/${paid._id}`} target="_blank"><i><Icon name="print" /></i><span><strong>Print receipt {paid.number}</strong><small>Opens in a new tab</small></span></Link></div>
          <div className="ask-actions"><Button tone="plain" onClick={() => { setPaid(null); setF(blank); }}>Add another</Button><Button onClick={onClose}>Done</Button></div></div>
      </Dialog>
    );
  }
  return (
    <Dialog area={partner ? 'Partner payment' : 'New payment'} title="Add payment" intro={`Credit a payment to a ${noun}'s account.`} onClose={onClose}>
      <form className="form" onSubmit={submit} noValidate>
        <Alert>{error}</Alert>
        <div className="is-wide"><CustomerPicker type={type} value={f.customer} onPick={(customer) => set({ customer })} /></div>
        {f.customer && <div className="shift is-wide" aria-live="polite"><div><span>Current balance</span><strong><Balance value={f.customer.balance} /></strong></div><Icon name="arrow-right" size={20} /><div><span>After this payment</span><strong><Balance value={f.customer.balance + amount} /></strong></div></div>}
        <MoneyBox label="Amount" required value={f.amount} onChange={(v) => set({ amount: v })} />
        <Field label="Branch" readOnly value={user.branch.name} />
        <Field label="Bank" as="select" required value={f.bank} onChange={(e) => set({ bank: e.target.value })}><option value="" /><option>{OFFICE}</option>{BANKS.map((b) => <option key={b}>{b}</option>)}</Field>
        <Field label="Type" as="select" disabled={office || !f.bank} value={office ? 'Cash' : f.bank ? f.method : ''} onChange={(e) => set({ method: e.target.value })}>{office ? <option>Cash</option> : !f.bank ? <option value="">Choose the bank first</option> : <><option value="Transfer">Electronic transfer</option><option>POS</option></>}</Field>
        <div className="form-actions"><ClearButton onClick={() => { fail(''); setF(blank); }} /><Button type="submit" busy={busy}><Icon name="check" /> Add payment</Button></div>
      </form>
    </Dialog>
  );
}

/** Add Payment, Pay Partner, Daily Payments and List Payments are the same register with different dates and buttons. */
export function Payments({ mode }) {
  const P = {
    add: { area: 'Payments / Record payment', title: 'Add Payment', intro: "Credit customer payments and print receipts. Today's payments are listed below.", add: 'regular', button: 'Add payment', types: 'regular,walkin', daily: true },
    partner: { area: 'Partners / Record payment', title: 'Pay Partner', intro: "Credit payments to partner accounts. Today's partner payments are listed below.", add: 'partner', button: 'Add payment', types: 'partner', daily: true },
    daily: { area: 'Payments / Daily overview', title: 'Daily Payments', intro: "Review today's cash and bank receipts, and the cash left after expenses.", daily: true },
    list: { area: 'Payments / History', title: 'List Payments', intro: 'Look up payments by date range, branch and customer.' },
  }[mode];
  const { user } = useSession();
  const search = useSearch();
  const [range, setRange] = useState(P.daily ? justToday : thisMonth);
  const [tab, setTab] = useState('all');
  const [f, setF] = useState({ type: P.types ?? '', branch: '' });
  const [draft, setDraft] = useState({ type: '', branch: '' });   // the boxes of List Payments, used when its button is pressed
  const branches = useBranches();
  const [open, setOpen] = useState(null);
  const [fresh, setFresh] = useState(null);
  const list = useList('/payments', { q: search.q, tab, ...f, ...(P.daily ? justToday() : range) }, P.daily ? '-createdAt' : '-day');
  const { sums = {}, counts = {}, expenses = 0, accounts = 0 } = list.data ?? {};
  const cash = sums.Cash ?? 0;
  const bank = (sums.Transfer ?? 0) + (sums.POS ?? 0);
  const who = mode === 'partner' ? 'Partner' : 'Customer';
  const when = P.daily ? 'today' : 'in these dates';
  return (
    <Page area={P.area} title={P.title} pill={P.daily && 'Today'} intro={P.intro} actions={P.daily && <>
      <BusinessDate branches={user.isAdmin ? `${num(branches.length)} ${branches.length === 1 ? 'branch' : 'branches'}` : user.branch.name} />
      {P.add && <Button onClick={() => setOpen({ add: true })}><Icon name="plus" /> {P.button}</Button>}</>}>
      {mode === 'list' && <ReportForm range={range} button="Show payments" labels={['Start date', 'End date']} onRun={(next) => { setRange(next); setF(draft); }} after={<>
        {user.isAdmin && <BranchField value={draft.branch} onChange={(branch) => setDraft({ ...draft, branch })} />}
        <Field label="Customers" as="select" value={draft.type} onChange={(e) => setDraft({ ...draft, type: e.target.value })}><option value="">All customers</option><option value="regular">Regular</option><option value="walkin">Walk-in</option><option value="partner">Partner</option></Field></>} />}
      <Stats items={mode === 'partner'
        ? [['Cash', naira(cash), `Paid in cash ${when}`], ['Bank transfers', naira(bank), 'Transfer and POS'], ['Partners paid', num(accounts), `Accounts credited ${when}`], ['Total paid', naira(cash + bank), 'Cash and bank together', true]]
        : [['Cash', naira(cash), `Taken in cash ${when}`], ['Bank transfers', naira(bank), 'Transfer and POS'], ['Expenses', naira(expenses), `Spent ${when}`], ['Grand total', naira(cash - expenses), 'Cash less expenses', true]]} />
      {fresh && !open && <Saved title="Payment recorded" onClose={() => setFresh(null)} link={<Link className="btn btn-primary" to={`/receipts/${fresh._id}`} target="_blank"><Icon name="print" /> Print receipt</Link>}>{naira(fresh.amount)} from {fresh.customerName}. Receipt {fresh.number}.</Saved>}
      <Register tab={tab} onTab={setTab} tabs={[['all', 'All payments', counts.all], ['cash', 'Cash', counts.cash], ['bank', 'Bank', counts.bank], ['reversed', 'Reversed', counts.reversed]]} search={search} placeholder={`Search ${who.toLowerCase()}, receipt, bank...`}
        filters={user.isAdmin && mode === 'daily' && <BranchSelect value={f.branch} onChange={(branch) => setF({ ...f, branch })} />}>
        <ListTable list={list} empty={P.daily ? 'No payments recorded today yet.' : 'No payments for these dates.'} rowClass={(r) => (r.status === 'reversed' ? 'is-cancelled' : r._id === fresh?._id ? 'is-new' : '')} columns={[
          { label: 'Receipt', sort: 'number', render: (r) => <div className="docs is-stacked"><Doc to={`/receipts/${r._id}`}>{r.number}</Doc><Doc icon="file-text-o" to={`/receipts/${r._id}?copy=mini`}>Mini</Doc></div> },
          { label: who, sort: 'customerName', render: (r) => <Two top={r.customerName} sub={r.invoiceNumber ? `Invoice ${r.invoiceNumber}` : r.customerType === 'partner' && mode !== 'partner' ? 'Partner' : undefined} /> }, { label: 'Amount', sort: 'amount', num: true, render: (r) => <b>{naira(r.amount)}</b> },
          { label: 'Channel', sort: 'method', render: (r) => (r.method === 'Cash' ? <span className="channel is-cash"><Icon name="money" /> Cash</span> : <span className="channel"><Icon name="university" /> Bank</span>) }, { label: 'Bank', sort: 'bank', render: (r) => (r.method === 'Cash' ? 'Cash' : r.bank || 'Not given') },
          { label: 'Type', sort: 'method', render: (r) => r.method }, ...(user.isAdmin ? [{ label: 'Branch', sort: 'branch.name', render: (r) => r.branch?.name }] : []),
          P.daily ? { label: 'Time', sort: 'createdAt', render: (r) => timeText(r.createdAt) } : { label: 'Date', sort: 'day', render: (r) => dmy(r.day) }, { label: 'Prepared by', sort: 'staff.name', render: (r) => r.staff?.name },
          { key: 'Reverse', label: '', render: (r) => (r.status === 'reversed' ? <Badge tone="off">Reversed</Badge> : r.invoice ? <span className="muted">At sale</span> : user.isAdmin ? <Act danger icon="undo" onClick={() => setOpen({ reverse: r })}>Reverse</Act> : null) },
        ]} />
      </Register>
      {open?.add && <PaymentDialog type={P.add} onSaved={setFresh} onClose={() => setOpen(null)} />}
      {open?.reverse && <ReasonDialog title={`Reverse payment ${open.reverse.number}?`} intro={`${naira(open.reverse.amount)} comes off ${open.reverse.customerName}'s balance. Only the customer's latest transaction can be reversed.`} action="Reverse payment" onClose={() => setOpen(null)} onConfirm={(reason) => api(`/payments/${open.reverse._id}/reverse`, { method: 'POST', body: { reason } })} />}
    </Page>
  );
}

export function Receipt() {
  const { id } = useParams();
  const [mini, setMini] = useState(useSearchParams()[0].get('copy') === 'mini');
  const { data: p, error } = useQuery({ queryKey: ['/payments', id], queryFn: () => api(`/payments/${id}`) });
  useTabTitle(p && `Receipt ${p.number}`);
  if (error) return <Page area="Payment" title="Receipt"><Alert>{error.message}</Alert></Page>;
  if (!p) return <p className="loading">Loading...</p>;
  const title = p.amount < 0 ? 'Refund' : 'Payment receipt';
  const when = `${dayText(p.day)}, ${timeText(p.createdAt)}`;
  const method = [p.method, p.bank].filter(Boolean).join(', ');
  const balances = p.customer && <><div><dt>Balance before</dt><dd><Balance value={p.balanceBefore} /></dd></div><div><dt>Balance after</dt><dd><Balance value={p.balanceAfter} /></dd></div></>;
  const facts = (list) => list.filter(Boolean).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>);
  return (
    <Page area="Payment" title={`Receipt ${p.number}`} actions={<>
      <div className="tabs" role="group" aria-label="Copy">{[['Receipt', false], ['Mini', true]].map(([label, on]) => <button type="button" key={label} aria-pressed={mini === on} onClick={() => setMini(on)}>{label}</button>)}</div>
      <Button onClick={() => window.print()}><Icon name="print" /> Print</Button></>}>
      <article className={`paper ${mini ? 'is-receipt is-mini' : ''}`}>
        {p.status === 'reversed' && <div className="stamp">Reversed</div>}
        {mini ? <>
          <header className="receipt-head"><img src="/logo.svg" alt="" width="56" height="56" /><h2>{COMPANY.name}</h2><p>{p.branch?.name} branch, {p.branch?.address}</p><h3>{title}</h3></header>
          <dl className="facts is-list">{facts([['Receipt', p.number], ['Date', when], ['Customer', p.customerName], ['Method', method], p.invoiceNumber && ['Invoice', p.invoiceNumber], ['Received by', p.staff?.name]])}{balances}</dl>
          <div className="grand"><span>Amount</span><strong>{naira(p.amount)}</strong></div><p className="words">{inWords(p.amount)}</p></> : <>
          <Letterhead branch={p.branch}><b>{title}</b><span>{p.number}</span><span>{when}</span></Letterhead>
          <dl className="facts">{facts([['Customer', p.customerName], ['Phone', p.customer?.phone || '-'], ['Customer ID', p.customer?.code || '-'], ['Received by', p.staff?.name]])}</dl>
          <Table rows={[p]} columns={[{ label: '#', render: () => 1 }, { label: 'Description', render: () => (p.invoiceNumber ? `${p.amount < 0 ? 'Refund' : 'Payment'} for invoice ${p.invoiceNumber}` : `${p.amount < 0 ? 'Refund' : 'Payment'} on account`) }, { label: 'Method', render: () => method }, { label: 'Amount', num: true, render: () => naira(p.amount) }]}
            footer={<tr><td colSpan={3}>Total</td><td className="num">{naira(p.amount)}</td></tr>} />
          <p className="words">{inWords(p.amount)}</p>
          {balances && <dl className="totals">{balances}</dl>}</>}
      </article>
    </Page>
  );
}

const EXPENSES = {
  office: { area: 'Expenditure / Office', title: 'Office Expenses', intro: 'Record what the company spent: who was paid, for what, and who approved it.', dialog: 'Every expense is dated today and kept under your name.', who: 'Payee' },
  customer: { area: 'Expenditure / Customers', title: 'Customer Expenses', intro: "Record an expense paid for a customer. The amount is taken off the customer's balance.", dialog: "The amount is taken off the customer's balance.", who: 'Customer' },
  partner: { area: 'Partners / Expenses', title: 'Partner Expenses', intro: "Record an expense against a partner. The amount is taken off the partner's balance.", dialog: "The amount is taken off the partner's balance.", who: 'Partner' },
};
const NO_EXPENSE = { payee: '', description: '', approvedBy: '' };
function ExpenseDialog({ type, onClose }) {
  const { busy, error, save, fail } = useSave();
  const [customer, setCustomer] = useState(null);
  const [amount, setAmount] = useState('');
  const [f, setF] = useState(NO_EXPENSE);
  const set = (key) => (e) => setF({ ...f, [key]: e.target.value });
  const submit = async (e) => {
    e.preventDefault();
    if (type !== 'office' && !customer) { fail(`Choose the ${type} first.`); return; }
    const saved = await save(() => api('/expenses', { method: 'POST', body: { type, customerId: customer?._id, amount: readMoney(amount), ...f } }));
    if (saved) onClose(saved);
  };
  return (
    <Dialog area="New expense" title={`Add ${type} expense`} intro={EXPENSES[type].dialog} onClose={() => onClose()}>
      <form className="form" onSubmit={submit}>
        <Alert>{error}</Alert>
        {type === 'office' ? <Field wide label="Payee" placeholder="Who was paid, e.g. the electricity company" required maxLength={120} value={f.payee} onChange={set('payee')} /> : <div className="is-wide"><CustomerPicker type={type === 'partner' ? 'partner' : 'regular'} value={customer} onPick={setCustomer} /></div>}
        {customer && <div className="shift is-wide"><div><span>Current balance</span><strong><Balance value={customer.balance} /></strong></div><Icon name="arrow-right" size={20} /><div><span>After this expense</span><strong><Balance value={customer.balance - readMoney(amount)} /></strong></div></div>}
        <MoneyBox label="Amount" required value={amount} onChange={setAmount} /><Field label="Date" readOnly value={dayText(today())} />
        <Field wide label="Description" as="textarea" rows={2} placeholder="e.g. monthly electricity bill" required minLength={2} maxLength={120} value={f.description} onChange={set('description')} />
        <Field wide label="Approved by" maxLength={120} value={f.approvedBy} onChange={set('approvedBy')} />
        <div className="form-actions"><ClearButton onClick={() => { setF(NO_EXPENSE); setAmount(''); setCustomer(null); fail(''); }} /><Button type="submit" busy={busy}><Icon name="check" /> Add expense</Button></div>
      </form>
    </Dialog>
  );
}
const KIND = { office: 'Office', customer: 'Customer', partner: 'Partner' };
const expenseColumns = (who) => [
  { label: 'Date', sort: 'day', render: (r) => dmy(r.day) }, { label: 'Reference', sort: 'number', render: (r) => r.number }, { label: who, sort: 'payee', render: (r) => <Two top={r.payee} sub={r.customer?.code} /> },
  { label: 'Amount', sort: 'amount', num: true, render: (r) => <b>{naira(r.amount)}</b> }, { label: 'Description', sort: 'description', render: (r) => r.description }, { label: 'Branch', sort: 'branch.name', render: (r) => r.branch?.name }, { label: 'Approved by', sort: 'approvedBy', render: (r) => r.approvedBy || '-' },
];
/** Office, customer and partner expenses: the same register, newest first. */
export function Expenses({ type }) {
  const E = EXPENSES[type];
  const search = useSearch();
  const [tab, setTab] = useState('');
  const [open, setOpen] = useState(false);
  const [fresh, setFresh] = useState(null);
  const list = useList('/expenses', { q: search.q, type, tab }, '-day');
  const { data: partners } = useQuery({ queryKey: ['/customers', 'partners'], queryFn: () => api('/customers?type=partner&limit=1'), enabled: type === 'partner' });
  const { today: now, month, counts = {} } = list.data ?? {};
  return (
    <Page area={E.area} title={E.title} intro={E.intro} actions={<Button onClick={() => setOpen(true)}><Icon name="plus" /> Add expense</Button>}>
      <Stats items={[['Today', naira(now), `${count(counts.today ?? 0, 'expense')} dated today`], ['This month', naira(month), `${count(counts.month ?? 0, 'expense')} this month`], ...(type === 'partner' ? [['Partners', num(partners?.total), 'Partner accounts']] : []), ['Listed', num(list.data?.total), 'Newest first', true]]} />
      {fresh && <Saved title="Expense recorded" onClose={() => setFresh(null)}>{naira(fresh.amount)} for {fresh.description}. Reference {fresh.number}.</Saved>}
      <Register tab={tab} onTab={setTab} tabs={[['', 'All', counts.all ?? undefined], ['today', 'Today', counts.today]]} search={search} placeholder={`Search ${E.who.toLowerCase()}, description, reference...`}>
        <ListTable list={list} empty="No expenses match." rowClass={(r) => (r._id === fresh?._id ? 'is-new' : '')} columns={expenseColumns(E.who)} />
      </Register>
      {open && <ExpenseDialog type={type} onClose={(x) => { setOpen(false); if (x) setFresh(x); }} />}
    </Page>
  );
}

/** Every kind of expense entered today. */
export function DailyExpenses() {
  const { user } = useSession();
  const search = useSearch();
  const [tab, setTab] = useState('');
  const list = useList('/expenses', { daily: 1, q: search.q, type: tab }, '-createdAt');
  const { data: whole } = useQuery({ queryKey: ['/expenses', 'today'], queryFn: () => api('/expenses?daily=1&limit=1') });
  const kind = (k) => whole?.kinds[k] ?? { total: 0, count: 0 };
  const perBranch = (whole?.branches ?? []).map((b) => `${b.name} ${naira(b.total)}`).join(' · ');
  const accounts = { total: kind('customer').total + kind('partner').total, count: kind('customer').count + kind('partner').count };
  return (
    <Page area="Expenditure / Daily overview" title="Daily Expenses" pill="Today" intro="Office and customer expenses entered today, with who entered and who approved each one." actions={<BusinessDate branches={user.isAdmin ? 'All branches' : user.branch.name} />}>
      <Stats items={[['Office expenses', naira(kind('office').total), perBranch || 'None today'], ['Customer expenses', naira(accounts.total), `${count(accounts.count, 'expense')} charged to accounts`], ['Listed today', num(whole?.total), naira(whole?.sum), true]]} />
      <Register tab={tab} onTab={setTab} tabs={[['', 'All', whole?.total], ['office', 'Office', kind('office').count], ['customer', 'Customer', kind('customer').count], ...(kind('partner').count ? [['partner', 'Partner', kind('partner').count]] : [])]} search={search} placeholder="Search payee, description, reference...">
        <ListTable list={list} empty="No expenses entered today." columns={[
          { label: 'Reference', sort: 'number', render: (r) => <Two top={r.number} sub={timeText(r.createdAt)} /> }, { label: 'Kind', sort: 'type', render: (r) => <span className={`kind is-${r.type === 'office' ? 'payment' : 'invoice'}`}>{KIND[r.type]}</span> }, { label: 'Branch', sort: 'branch.name', render: (r) => r.branch?.name },
          { label: 'Payee', sort: 'payee', render: (r) => <b>{r.payee}</b> }, { label: 'Amount', sort: 'amount', num: true, render: (r) => <b>{naira(r.amount)}</b> }, { label: 'Description', sort: 'description', render: (r) => r.description }, { label: 'Entered by', sort: 'staff.name', render: (r) => r.staff?.name }, { label: 'Approved by', sort: 'approvedBy', render: (r) => r.approvedBy || '-' },
        ]} />
      </Register>
    </Page>
  );
}

const Office = { _id: '', name: 'Office expenses' };
/** The office expenses of a branch, or what was spent for one customer, for a period. */
export function ViewExpenses() {
  const { user } = useSession();
  const search = useSearch();
  const branches = useBranches();
  const [who, setWho] = useState(Office);
  const [branch, setBranch] = useState(user.branch.id);
  const [shown, setShown] = useState(null);
  const office = shown?.who === Office;
  const list = useList('/expenses', { q: search.q, type: office ? 'office' : '', customer: shown?.who._id, branch: shown?.branch, from: shown?.from, to: shown?.to }, '-day', { enabled: Boolean(shown) });
  const d = list.data;
  const where = branches.find((b) => b._id === shown?.branch)?.name ?? 'All branches';
  return (
    <Page area="Expenditure / Report" title="View Expenses" intro="Office expenses of a branch, or the expenses of one customer, for a period." actions={<Button disabled={!shown || !d?.total} onClick={() => window.print()}><Icon name="print" /> Print</Button>}>
      <ReportForm range={{ from: `${today().slice(0, 8)}01`, to: today() }} button="Show expenses" onRun={(range) => setShown({ ...range, who, branch })}>
        <div className="report-who"><CustomerPicker label="Expenses" value={who} onPick={setWho} />{who !== Office && <button type="button" className="link" onClick={() => setWho(Office)}>Office expenses</button>}</div>
        <BranchField value={branch} disabled={!user.isAdmin} onChange={setBranch} />
      </ReportForm>
      {!shown ? <ReportEmpty title="Choose what to see">Pick “Office expenses” and a branch, or a customer, then the period.</ReportEmpty> : <>
        <Stats items={[['Total spent', naira(d?.sum), span(shown)], ['Expenses', num(d?.total), 'In this period'], ['Average', naira(d?.total ? Math.round(d.sum / d.total) : 0), 'For each expense', true]]} />
        <Register tab="" onTab={() => {}} tabs={[['', shown.who.name, d?.total]]} search={search} placeholder="Search payee, description, reference..." note={where}>
          <PrintHead title={`${shown.who.name}`}>{span(shown)} · {where} · Total {naira(d?.sum)}</PrintHead>
          <ListTable list={list} empty="No expenses in this period." columns={expenseColumns(office ? 'Payee' : 'Customer')} footer={d && <tr><td colSpan={3}>Total</td><td className="num">{naira(d.sum)}</td><td colSpan={3} /></tr>} />
        </Register></>}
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
        {customer && <div className="shift is-wide"><div><span>Current balance</span><strong><Balance value={customer.balance} /></strong></div><Icon name="arrow-right" size={20} /><div><span>After this debit</span><strong><Balance value={customer.balance - readMoney(amount)} /></strong></div></div>}
        <Field wide label="Description" required minLength={5} maxLength={500} value={description} onChange={(e) => setDescription(e.target.value)} />
        <div className="form-actions"><ClearButton onClick={() => { setCustomer(null); setAmount(''); setDescription(''); fail(''); }} /><Button type="submit" busy={busy}><Icon name="check" /> Debit partner</Button></div>
      </form>
    </Dialog>
  );
}
export function DebitPartner() {
  const search = useSearch();
  const [tab, setTab] = useState('');
  const [open, setOpen] = useState(false);
  const [fresh, setFresh] = useState(null);
  const list = useList('/partners/debits', { q: search.q, tab }, '-day');
  const { all, partners, today: now, month } = list.data ?? {};
  return (
    <Page area="My Invoice / Debit partner" title="Debit Partner Account" intro="Debit a partner account. The amount is taken off the partner's balance." actions={<Button onClick={() => setOpen(true)}><Icon name="plus" /> Debit partner</Button>}>
      <Stats items={[['Today', naira(now?.total), `${num(now?.n)} recorded today`], ['This month', naira(month?.total), `${num(month?.n)} recorded this month`], ['Partners', num(partners), 'Partner accounts'], ['Listed', num(list.data?.total), 'Partner debits, newest first', true]]} />
      {fresh && <Saved title="Partner debited" onClose={() => setFresh(null)}>{naira(-fresh.delta)} taken off {fresh.name}. Reference {fresh.ref}. New balance: <Balance value={fresh.balanceAfter} />.</Saved>}
      <Register tab={tab} onTab={setTab} tabs={[['', 'All', all], ['today', 'Today', now?.n]]} search={search} placeholder="Search partner, description, reference...">
        <ListTable list={list} empty="No partner debits match." rowClass={(r) => (r._id === fresh?._id ? 'is-new' : '')} columns={[
          { label: 'Date', sort: 'day', render: (r) => dmy(r.day) }, { label: 'Reference', sort: 'ref', render: (r) => r.ref }, { label: 'Partner', sort: 'customer.name', render: (r) => <Two top={r.customer?.name} sub={r.customer?.code} /> },
          { label: 'Amount', sort: 'delta', num: true, render: (r) => <b>{naira(-r.delta)}</b> }, { label: 'Description', sort: 'note', render: (r) => r.note }, { label: 'Branch', sort: 'branch.name', render: (r) => r.branch?.name }, { label: 'Approved by', sort: 'staff.name', render: (r) => r.staff?.name },
        ]} />
      </Register>
      {open && <DebitDialog onClose={(entry) => { setOpen(false); if (entry) setFresh(entry); }} />}
    </Page>
  );
}
