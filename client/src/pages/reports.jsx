import { useQuery } from '@tanstack/react-query';
import { FileText, Printer } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { Alert, Balance, BranchSelect, Button, CustomerPicker, Field, ListTable, LocalTable, Page, PrintHead, Register, ReportForm, span, Stats, Two, useBranches, useList, useSearch } from '../components/ui.jsx';
import { api, query } from '../lib/api.js';
import { dayText, naira, num, timeText, today } from '../lib/format.js';
import { useSession } from '../lib/session.jsx';

const useReport = (path, params, enabled = true) => useQuery({ queryKey: [path, params], queryFn: ({ signal }) => api(path + query(params), { signal }), enabled, placeholderData: (o) => o });
const PrintButton = ({ children = 'Print', ...rest }) => <Button onClick={() => window.print()} {...rest}><Printer size={18} /> {children}</Button>;
const BranchField = ({ value, onChange }) => <Field label="Branch" as="select" value={value} onChange={(e) => onChange(e.target.value)}><option value="">All branches</option>{useBranches().map((b) => <option key={b._id} value={b._id}>{b.name}</option>)}</Field>;
const useBranchName = (id, fallback = 'All branches') => useBranches().find((b) => b._id === id)?.name ?? fallback;
const monthSoFar = () => ({ from: `${today().slice(0, 8)}01`, to: today() });
const plural = (n, word) => `${num(n)} ${word}${n === 1 ? '' : 's'}`;

const kindOf = (e) => (e.status === 'cancelled' ? 'reversed' : /invoice/i.test(e.type) ? 'invoice' : e.type === 'Payment' ? 'payment' : 'other');
const atSale = ({ invoice: i }) => (!i || i.kind === 'own' ? undefined : i.paidAtSale >= i.total ? 'Paid in full at sale' : i.paidAtSale > 0 ? `Paid at sale ${naira(i.paidAtSale)}` : 'On account');
const ALL = { _id: 'all', name: 'All partners' };
function Document({ entry: e }) {
  const to = e.invoice ? `/invoices/${e.invoice._id}` : e.receipt && `/receipts/${e.receipt}`;
  return to ? <Link className="pill-link" to={to}><FileText size={14} /> {e.ref}</Link> : <b>{e.ref}</b>;
}

/** One report for customers and partners. Partners can also be listed all together. */
export function Ledger({ type }) {
  const partner = type === 'partner';
  const who = partner ? 'partner' : 'customer';
  const Who = partner ? 'Partner' : 'Customer';
  const search = useSearch();
  const [customer, setCustomer] = useState(null);
  const [branch, setBranch] = useState('');
  const [shown, setShown] = useState(null);   // what the last "Show ledger" asked for
  const [tab, setTab] = useState('');
  const branchName = useBranchName(shown?.branch);
  const everyone = shown?.customer === ALL;
  const { data, error, isPlaceholderData } = useReport(everyone ? '/partners/ledger' : `/customers/${shown?.customer._id}/ledger`, { from: shown?.from, to: shown?.to, branch: shown?.branch }, Boolean(shown));
  const ready = Boolean(shown && data && !isPlaceholderData);
  const active = ready ? data.entries : [];
  const all = ready && data.reversed.length ? [...active, ...data.reversed].sort((a, b) => a.seq - b.seq) : active;
  const [invoices, payments, reversed, other] = ['invoice', 'payment', 'reversed', 'other'].map((kind) => all.filter((e) => kindOf(e) === kind));
  const sum = (list) => Math.abs(list.reduce((t, e) => t + e.delta, 0));
  const pick = (c) => { setCustomer(c); setShown(null); setTab(''); };
  return (
    <Page area={partner ? 'Partners / Ledger' : 'Report / Customers'} title={`${Who} Ledger`} intro={`A ${partner ? 'partner' : 'regular customer'}'s invoices and payments for a period, with the balance after each. “Owing” is what the ${who} owes.`} actions={<PrintButton disabled={!all.length}>Print statement</PrintButton>}>
      <ReportForm range={{ from: `${today().slice(0, 4)}-01-01`, to: today() }} button="Show ledger" disabled={!customer} onRun={(range) => { setShown({ ...range, customer, branch }); setTab(''); }}>
        <div className="report-who"><CustomerPicker type={type} value={customer} onPick={pick} />{partner && customer !== ALL && <button type="button" className="link" onClick={() => pick(ALL)}>All partners</button>}</div>
        <BranchField value={branch} onChange={setBranch} />
      </ReportForm>
      <Alert>{error?.message}</Alert>
      {!shown && <section className="register"><div className="report-empty"><strong>Choose a {who}</strong>Pick the {who} and the period, then press Show ledger.</div></section>}
      {shown && !ready && !error && <p className="loading">Loading...</p>}
      {ready && <>
        <Stats items={[
          everyone ? ['Partners', num(new Set(active.map((e) => e.customer?._id)).size), `With entries in the period, of ${num(data.partners)}`] : ['Opening balance', <Balance key="o" value={data.opening} />, 'Before the first entry in the period'],
          ['Invoiced', naira(sum(invoices)), plural(invoices.length, 'invoice')], ['Paid', naira(sum(payments)), plural(payments.length, 'payment')],
          everyone ? ['Partner balances now', <Balance key="c" value={data.balance} />, `All ${num(data.partners)} accounts combined`, true] : ['Closing balance', <Balance key="c" value={data.closing} />, <>Account now: <Balance value={data.customer.balance} /></>, true]]} />
        <Register tab={tab} onTab={setTab} search={search} placeholder="Search reference, staff..." tabs={[['', 'All', all.length], ['invoice', 'Invoices', invoices.length], ['payment', 'Payments', payments.length], ...(reversed.length ? [['reversed', 'Reversed', reversed.length]] : []), ...(other.length ? [['other', 'Other', other.length]] : [])]}
          note={<><b>{shown.customer.name}</b>{!everyone && ` · ${data.customer.code}${data.customer.phone ? ` · ${data.customer.phone}` : ''}`} · {branchName}</>}>
          <PrintHead title={`${Who} Ledger · ${shown.customer.name}`}>{[!everyone && data.customer.code, span(shown), branchName].filter(Boolean).join(' · ')}</PrintHead>
          <LocalTable rows={tab ? all.filter((e) => kindOf(e) === tab) : all} search={search} fields={['ref', 'type', 'note', 'staff.name', 'branch.name', 'customer.name']} empty="No transactions match. Try a longer period or another tab." rowClass={(e) => (e.status === 'cancelled' ? 'is-cancelled' : '')} columns={[
            { label: 'Date', sort: 'createdAt', render: (e) => <Two top={dayText(e.day)} sub={timeText(e.createdAt)} /> }, { label: 'Reference', sort: 'ref', render: (e) => <Document entry={e} /> },
            ...(everyone ? [{ label: 'Partner', sort: 'customer.name', render: (e) => <Two top={e.customer?.name} sub={e.customer?.code} /> }] : []),
            { label: 'Transaction', sort: 'type', render: (e) => <><span className={`kind is-${kindOf(e)}`}>{e.type}</span>{kindOf(e) === 'other' && e.note && <small className="under">{e.note}</small>}</> },
            { label: 'Amount', sort: 'delta', num: true, render: (e) => <Two top={naira(Math.abs(e.delta))} sub={kindOf(e) === 'invoice' ? atSale(e) : e.paidFor && `for invoice ${e.paidFor}`} /> },
            { label: 'Balance before', num: true, render: (e) => (e.status === 'cancelled' ? '-' : <Balance value={e.balanceBefore} />) }, { label: 'Balance after', num: true, render: (e) => (e.status === 'cancelled' ? '-' : <b><Balance value={e.balanceAfter} /></b>) },
            { label: 'Branch', render: (e) => e.branch?.name }, { label: 'Prepared by', sort: 'staff.name', render: (e) => e.staff?.name },
          ]} footer={<tr><td colSpan={everyone ? 9 : 5}>Invoiced {naira(sum(invoices))} · Paid {naira(sum(payments))}</td>{!everyone && <><td className="num"><Balance value={data.closing} /></td><td colSpan={2}>Closing balance</td></>}</tr>} />
        </Register>
      </>}
    </Page>
  );
}

export function StockWorth() {
  const { user } = useSession();
  const search = useSearch();
  const [branch, setBranch] = useState('');
  const branchName = useBranchName(branch, user.isAdmin ? 'All branches' : user.branch.name);
  const { data, error } = useReport('/reports/stock-worth', { branch });
  const rows = (data ?? []).map((r) => ({ ...r, profit: r.worth - r.cost }));
  const sum = (key) => rows.reduce((t, r) => t + r[key], 0);
  return (
    <Page area="Report / Stock" title="Stock Worth" intro="What the goods in store cost, and what they would sell for at today's prices." actions={<PrintButton disabled={!rows.length} />}>
      <Alert>{error?.message}</Alert>
      <Stats items={[['Units in stock', num(sum('quantity')), plural(sum('products'), 'stock record')], ['Value at cost', naira(sum('cost')), 'Quantity in stock × cost price'], ['Value at selling price', naira(sum('worth')), 'Quantity in stock × selling price'], ['Expected profit', naira(sum('profit')), "If everything sells at today's prices", true]]} />
      <Register tab="" onTab={() => {}} tabs={[['', 'Product groups', rows.length]]} search={search} placeholder="Search product group..." filters={user.isAdmin && <BranchSelect value={branch} onChange={setBranch} />}>
        <PrintHead title="Stock Worth">{dayText(today())} · {branchName}</PrintHead>
        {!data && !error ? <p className="loading">Loading...</p> : <LocalTable rows={rows} search={search} fields={['name']} empty="No product groups match." columns={[
          { label: 'Product group', sort: 'name', render: (r) => <b>{r.name}</b> }, { label: 'Units in stock', sort: 'quantity', num: true, render: (r) => num(r.quantity) }, { label: 'Value at cost', sort: 'cost', num: true, render: (r) => naira(r.cost) },
          { label: 'Value at selling price', sort: 'worth', num: true, render: (r) => naira(r.worth) }, { label: 'Expected profit', sort: 'profit', num: true, render: (r) => <b className={r.profit < 0 ? 'owing' : ''}>{naira(r.profit)}</b> },
        ]} footer={<tr><td>Total, all groups</td><td className="num">{num(sum('quantity'))}</td><td className="num">{naira(sum('cost'))}</td><td className="num">{naira(sum('worth'))}</td><td className="num">{naira(sum('profit'))}</td></tr>} />}
      </Register>
    </Page>
  );
}

export function SalesSummary() {
  const { user } = useSession();
  const search = useSearch();
  const byProduct = useSearch();
  const [range, setRange] = useState(monthSoFar);
  const [branch, setBranch] = useState('');
  const [tab, setTab] = useState('');
  const [printing, setPrinting] = useState(false);   // the printed report holds every line, not one page
  const { data, error } = useReport('/reports/sales-summary', { ...range, branch });
  const list = useList('/reports/sales-lines', { ...range, branch, q: search.q, tab, ...(printing && { limit: 5000 }) });
  const loaded = list.data?.limit === 5000 && !list.isPlaceholderData;
  useEffect(() => { if (printing && (loaded || list.error)) { if (loaded) window.print(); setPrinting(false); } }, [printing, loaded, list.error]);
  const t = data?.totals ?? {};
  return (
    <Page area="Audit / Sales profit" title="Sales Summary & Profit" intro="Profit on the products sold in a period: sold price less the cost price on the day of the sale, times the quantity." actions={<Button busy={printing} disabled={!t.lines} onClick={() => setPrinting(true)}><Printer size={18} /> Print</Button>}>
      <ReportForm range={range} button="Extract report" onRun={setRange}>{user.isAdmin && <BranchField value={branch} onChange={setBranch} />}</ReportForm>
      <Alert>{error?.message}</Alert>
      <Stats items={[['Sales', naira(t.amount), `${plural(t.invoices ?? 0, 'invoice')}, ${plural(t.lines ?? 0, 'line')}`], ['Quantity sold', num(t.qty), 'All lines'], ['Sold below cost', num(t.below), 'Lines with a negative profit'], ['Total profit', naira(t.profit), span(range), true]]} />
      <Register tab={tab} onTab={setTab} tabs={[['', 'All lines', t.lines], ['below', 'Below cost', t.below]]} search={search} placeholder="Search product, invoice, customer...">
        <PrintHead title="Sales Summary">{span(range)} · Profit {naira(t.profit)}</PrintHead>
        <ListTable list={list} empty="No sales match. Try a longer period." columns={[
          { label: 'Invoice', sort: 'number', render: (r) => <><Link className="pill-link" to={`/invoices/${r.invoice}`}>{r.number}</Link><small className="under">{dayText(r.day)}</small></> }, { label: 'Product', sort: 'name', render: (r) => <Two top={r.name} sub={r.description} /> },
          { label: 'Cost price', sort: 'cost', num: true, render: (r) => naira(r.cost) }, { label: 'Sold price', sort: 'price', num: true, render: (r) => naira(r.price) }, { label: 'Diff', sort: 'diff', num: true, render: (r) => <span className={r.diff < 0 ? 'owing' : ''}>{naira(r.diff)}</span> },
          { label: 'Qty', sort: 'qty', num: true, render: (r) => num(r.qty) }, { label: 'Amount', sort: 'amount', num: true, render: (r) => naira(r.amount) }, { label: 'Staff', render: (r) => <Two top={r.staff} sub={r.branch} /> },
          { label: 'Profit', sort: 'profit', num: true, render: (r) => <b className={r.profit < 0 ? 'owing' : ''}>{naira(r.profit)}</b> },
        ]} footer={!search.q && !tab && <tr><td colSpan={6}>Total for the period</td><td className="num">{naira(t.amount)}</td><td /><td className="num">{naira(t.profit)}</td></tr>} />
      </Register>
      <Register className="no-print" tab="" onTab={() => {}} tabs={[['', 'Quantity sold per product', data?.products.length]]} search={byProduct} placeholder="Search product...">
        <LocalTable rows={data?.products ?? []} size={25} search={byProduct} fields={['name', 'description']} empty="Nothing sold in this period." columns={[
          { label: 'Product', sort: 'name', render: (p) => <Two top={p.name} sub={p.description} /> }, { label: 'Total quantity', sort: 'qty', num: true, render: (p) => num(p.qty) }, { label: 'Sales', sort: 'amount', num: true, render: (p) => naira(p.amount) }, { label: 'Profit', sort: 'profit', num: true, render: (p) => <span className={p.profit < 0 ? 'owing' : ''}>{naira(p.profit)}</span> },
        ]} />
      </Register>
    </Page>
  );
}

export function DailyBalances() {
  const search = useSearch();
  const [day, setDay] = useState(today);
  const [tab, setTab] = useState('');
  const { data, error } = useReport('/reports/daily-balances', { from: day, to: day });
  const rows = data ?? [];
  const sets = { '': rows, credit: rows.filter((r) => r.closing > 0), owing: rows.filter((r) => r.closing < 0) };
  const sum = (list, key) => list.reduce((t, r) => t + r[key], 0);
  return (
    <Page area="Payments / Balances" title="Daily Customer Balance" pill={day === today() && 'Today'} intro="Customers in credit and customers owing, with their totals. Lists every account that had a transaction on the day." actions={<PrintButton disabled={!rows.length} />}>
      <Alert>{error?.message}</Alert>
      <Stats items={[['Customers', num(rows.length), 'With a transaction on the day'], ['In credit', naira(sum(sets.credit, 'closing')), plural(sets.credit.length, 'customer')], ['Owing', naira(-sum(sets.owing, 'closing')), plural(sets.owing.length, 'customer')], ['Net balance', <Balance key="n" value={sum(rows, 'closing')} />, dayText(day), true]]} />
      <Register tab={tab} onTab={setTab} tabs={[['', 'All', rows.length], ['credit', 'In credit', sets.credit.length], ['owing', 'Owing', sets.owing.length]]} search={search} placeholder="Search customer or ID..." filters={<label>Date <input type="date" value={day} max={today()} onChange={(e) => e.target.value && setDay(e.target.value)} /></label>}>
        <PrintHead title="Daily Customer Balance">{dayText(day)}</PrintHead>
        {!data && !error ? <p className="loading">Loading...</p> : <LocalTable rows={sets[tab]} search={search} fields={['name', 'code']} empty="No account transactions match for this day." columns={[
          { label: 'Customer', sort: 'name', render: (r) => <Two top={r.name} sub={r.code} /> }, { label: 'Opening balance', sort: 'opening', num: true, render: (r) => <Balance value={r.opening} /> }, { label: 'Charged', sort: 'charged', num: true, render: (r) => naira(r.charged) }, { label: 'Credited', sort: 'credited', num: true, render: (r) => naira(r.credited) }, { label: 'Closing balance', sort: 'closing', num: true, render: (r) => <b><Balance value={r.closing} /></b> },
        ]} footer={<tr><td colSpan={2}>Total</td><td className="num">{naira(sum(sets[tab], 'charged'))}</td><td className="num">{naira(sum(sets[tab], 'credited'))}</td><td className="num"><Balance value={sum(sets[tab], 'closing')} /></td></tr>} />}
      </Register>
    </Page>
  );
}
