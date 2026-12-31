import { useQuery } from '@tanstack/react-query';
import { Printer } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { Alert, Badge, Balance, BranchSelect, Button, Card, CustomerPicker, DateRange, Field, ListTable, MoneyField, Page, readMoney, ReasonDialog, SearchBox, Two, useList, useSave, useSearch } from '../components/ui.jsx';
import { api } from '../lib/api.js';
import { COMPANY, dayText, inWords, naira, timeText, today } from '../lib/format.js';
import { useSession } from '../lib/session.jsx';

const Chosen = ({ customer }) => customer && <p className="is-wide">{customer.code} · {customer.phone || 'no phone'} · Balance <Balance value={customer.balance} /></p>;

export function AddPayment({ type }) {
  const navigate = useNavigate();
  const { busy, error, save, fail } = useSave();
  const [customer, setCustomer] = useState(null);
  const [amount, setAmount] = useState('');
  const [rest, setRest] = useState({ method: 'Cash', bank: '' });
  const partner = type === 'partner';
  const submit = async (e) => {
    e.preventDefault();
    if (!customer) { fail(`Select a ${partner ? 'partner' : 'customer'} first.`); return; }
    const payment = await save(() => api('/payments', { method: 'POST', body: { customerId: customer._id, amount: readMoney(amount), ...rest } }));
    if (payment) navigate(`/receipts/${payment._id}`);
  };
  return (
    <Page area={partner ? 'Partner' : 'Payment'} title={partner ? 'Pay Partner' : 'Add Payment'} intro="The amount is added to the account balance and a receipt is made.">
      <Card className="narrow"><form className="form" onSubmit={submit}>
        <Alert>{error}</Alert>
        <CustomerPicker type={type} value={customer} onPick={setCustomer} /><MoneyField required value={amount} onChange={setAmount} /><Chosen customer={customer} />
        <Field label="Method" as="select" value={rest.method} onChange={(e) => setRest({ ...rest, method: e.target.value })}><option>Cash</option><option>Transfer</option><option>POS</option></Field>
        <Field label="Bank or reference" maxLength={100} value={rest.bank} onChange={(e) => setRest({ ...rest, bank: e.target.value })} />
        <div className="form-actions"><Button type="submit" busy={busy}>Record payment</Button></div>
      </form></Card>
    </Page>
  );
}

export function PaymentList({ title, daily }) {
  const { user } = useSession();
  const { text, setText, q } = useSearch();
  const [range, setRange] = useState(() => (daily ? { from: today(), to: today() } : { from: `${today().slice(0, 8)}01`, to: today() }));
  const [f, setF] = useState({ method: '', type: '', branch: '' });
  const [reversing, setReversing] = useState(null);
  const list = useList('/payments', { q, ...f, ...range });
  const sums = list.data?.sums ?? {};
  return (
    <Page area="Payment" title={title} intro="Reversed payments are shown but not counted.">
      <div className="stats">{['Cash', 'Transfer', 'POS'].map((m) => <div key={m}><span>{m}</span><strong>{naira(sums[m])}</strong></div>)}<div className="is-main"><span>Total</span><strong>{naira(Object.values(sums).reduce((a, b) => a + b, 0))}</strong></div></div>
      <Card>
        <div className="toolbar"><SearchBox value={text} onChange={setText} placeholder="Receipt, invoice or customer" />
          <select aria-label="Method" value={f.method} onChange={(e) => setF({ ...f, method: e.target.value })}><option value="">Any method</option><option>Cash</option><option>Transfer</option><option>POS</option></select>
          <select aria-label="Customer type" value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}><option value="">Any customer</option><option value="regular">Regular</option><option value="walkin">Walk-in</option><option value="partner">Partner</option></select>
          {user.isAdmin && <BranchSelect value={f.branch} onChange={(branch) => setF({ ...f, branch })} />}<DateRange {...range} onChange={setRange} /></div>
        <ListTable list={list} empty="No payments for these dates." rowClass={(r) => (r.status === 'reversed' ? 'is-cancelled' : '')} columns={[
          { label: 'Receipt', render: (r) => <Link to={`/receipts/${r._id}`}><b>{r.number}</b></Link> }, { label: 'Customer', render: (r) => <Two top={r.customerName} sub={r.invoiceNumber && `Invoice ${r.invoiceNumber}`} /> },
          { label: 'Date', render: (r) => <Two top={dayText(r.day)} sub={timeText(r.createdAt)} /> }, { label: 'Method', render: (r) => <Two top={r.method} sub={r.bank} /> }, { label: 'Staff', render: (r) => <Two top={r.staff?.name} sub={r.branch?.name} /> },
          { label: 'Amount', num: true, render: (r) => naira(r.amount) },
          { label: 'Status', render: (r) => (r.status === 'reversed' ? <Badge tone="off">Reversed</Badge> : user.isAdmin && !r.invoice ? <button type="button" className="link" onClick={() => setReversing(r)}>Reverse</button> : <Badge>Active</Badge>) },
        ]} />
      </Card>
      {reversing && <ReasonDialog title={`Reverse payment ${reversing.number}?`} intro={`${naira(reversing.amount)} comes off ${reversing.customerName}'s balance. Only the customer's latest transaction can be reversed.`} action="Reverse payment" onClose={() => setReversing(null)} onConfirm={(reason) => api(`/payments/${reversing._id}/reverse`, { method: 'POST', body: { reason } })} />}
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

const EXPENSES = { office: ['Expenditure', 'Office Expenses', 'Money spent running the business.'], customer: ['Expenditure', 'Customer Expenses', 'Money spent for a customer. It is taken off their balance.'], partner: ['Partner', 'Partner Expenses', 'Money spent for a partner. It is taken off their balance.'] };
export function AddExpense({ type }) {
  const [area, title, intro] = EXPENSES[type];
  const { busy, error, done, save, fail } = useSave();
  const blank = { payee: '', description: '', approvedBy: '' };
  const [customer, setCustomer] = useState(null);
  const [amount, setAmount] = useState('');
  const [f, setF] = useState(blank);
  const set = (key) => (e) => setF({ ...f, [key]: e.target.value });
  const submit = async (e) => {
    e.preventDefault();
    if (type !== 'office' && !customer) { fail('Select an account first.'); return; }
    if (await save(() => api('/expenses', { method: 'POST', body: { type, customerId: customer?._id, amount: readMoney(amount), ...f } }), (x) => `Expense ${x.number} recorded.`)) { setF(blank); setAmount(''); setCustomer(null); }
  };
  const list = useList('/expenses', { type });
  return (
    <Page area={area} title={title} intro={intro}>
      <Card><form className="form" onSubmit={submit}>
        <Alert>{error}</Alert><Alert kind="ok">{done}</Alert>
        {type === 'office' ? <Field label="Paid to" required maxLength={120} value={f.payee} onChange={set('payee')} /> : <CustomerPicker type={type === 'partner' ? 'partner' : 'regular'} value={customer} onPick={setCustomer} />}
        <MoneyField required value={amount} onChange={setAmount} /><Chosen customer={customer} />
        <Field label="What it was for" required minLength={2} maxLength={120} value={f.description} onChange={set('description')} /><Field label="Approved by" maxLength={120} value={f.approvedBy} onChange={set('approvedBy')} />
        <div className="form-actions"><Button type="submit" busy={busy}>Record expense</Button></div>
      </form></Card>
      <Card title="Recorded so far"><ExpenseTable list={list} /></Card>
    </Page>
  );
}
const ExpenseTable = ({ list }) => <ListTable list={list} empty="No expenses found." columns={[
  { label: 'Number', render: (r) => <b>{r.number}</b> }, { label: 'Date', render: (r) => dayText(r.day) }, { label: 'Paid to', render: (r) => <Two top={r.payee} sub={r.type} /> },
  { label: 'For', render: (r) => <Two top={r.description} sub={r.approvedBy && `Approved by ${r.approvedBy}`} /> }, { label: 'Staff', render: (r) => <Two top={r.staff?.name} sub={r.branch?.name} /> }, { label: 'Amount', num: true, render: (r) => naira(r.amount) },
]} />;

export function ExpenseList() {
  const { text, setText, q } = useSearch();
  const [type, setType] = useState('');
  const [range, setRange] = useState(() => ({ from: `${today().slice(0, 8)}01`, to: today() }));
  const list = useList('/expenses', { q, type, ...range });
  return (
    <Page area="Expenditure" title="View Expenses" intro={list.data && `Total: ${naira(list.data.sum)}`}>
      <Card><div className="toolbar"><SearchBox value={text} onChange={setText} placeholder="Number, payee or purpose" /><select aria-label="Type" value={type} onChange={(e) => setType(e.target.value)}><option value="">Any type</option><option value="office">Office</option><option value="customer">Customer</option><option value="partner">Partner</option></select><DateRange {...range} onChange={setRange} /></div><ExpenseTable list={list} /></Card>
    </Page>
  );
}

export function DebitPartner() {
  const { busy, error, done, save, fail } = useSave();
  const [customer, setCustomer] = useState(null);
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const submit = async (e) => {
    e.preventDefault();
    if (!customer) { fail('Select a partner first.'); return; }
    if (await save(() => api('/partners/debit', { method: 'POST', body: { customerId: customer._id, amount: readMoney(amount), description } }), (x) => `Debit ${x.ref} recorded. New balance: ${naira(x.balanceAfter)}.`)) { setCustomer(null); setAmount(''); setDescription(''); }
  };
  return (
    <Page area="My Invoice" title="Debit Partner Account" intro="Takes an amount off a partner's balance, for example when you pay them for goods.">
      <Card className="narrow"><form className="form" onSubmit={submit}>
        <Alert>{error}</Alert><Alert kind="ok">{done}</Alert>
        <CustomerPicker type="partner" value={customer} onPick={setCustomer} /><MoneyField required value={amount} onChange={setAmount} /><Chosen customer={customer} />
        <Field wide label="Reason" required minLength={5} maxLength={500} value={description} onChange={(e) => setDescription(e.target.value)} />
        <div className="form-actions"><Button type="submit" busy={busy}>Debit account</Button></div>
      </form></Card>
    </Page>
  );
}
