import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { Icon } from '../components/icon.jsx';
import { Alert, Balance, BranchField, BranchSelect, BusinessDate, Button, CustomerPicker, Doc, ListTable, LocalTable, Page, PrintHead, Register, ReportEmpty, ReportForm, span, Stats, Two, useBranches, useList, useSearch } from '../components/ui.jsx';
import { api, query } from '../lib/api.js';
import { count, dayText, dmy, naira, num, timeText, today } from '../lib/format.js';
import { useSession } from '../lib/session.jsx';

const useReport = (path, params, enabled = true) => useQuery({ queryKey: [path, params], queryFn: ({ signal }) => api(path + query(params), { signal }), enabled, placeholderData: (o) => o });
const PrintButton = ({ children = 'Print', ...rest }) => <Button onClick={() => window.print()} {...rest}><Icon name="print" /> {children}</Button>;
const useBranchName = (id, fallback = 'All branches') => useBranches().find((b) => b._id === id)?.name ?? fallback;
const monthSoFar = () => ({ from: `${today().slice(0, 8)}01`, to: today() });

const kindOf = (e) => (e.status === 'cancelled' ? 'reversed' : /invoice/i.test(e.type) ? 'invoice' : e.type === 'Payment' ? 'payment' : 'other');
const atSale = ({ invoice: i }) => (!i || i.kind === 'own' ? undefined : i.paidAtSale >= i.total ? 'Paid in full at sale' : i.paidAtSale > 0 ? `Paid at sale ${naira(i.paidAtSale)}` : 'On account');
const ALL = { _id: 'all', name: 'All partners' };
function Document({ entry: e }) {
  const to = e.invoice ? `/invoices/${e.invoice._id}` : e.receipt && `/receipts/${e.receipt}`;
  return to ? <Doc icon="file-text-o" to={to}>{e.ref}</Doc> : <b>{e.ref}</b>;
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
    <Page area={partner ? 'Partners / Ledger' : 'Report / Customers'} title={`${Who} Ledger`} intro={`A ${partner ? 'partner' : 'regular customer'}'s invoices and payments for a period, with the balance after each. A minus sign is what the ${who} owes.`} actions={<PrintButton disabled={!all.length}>Print statement</PrintButton>}>
      <ReportForm range={{ from: `${today().slice(0, 4)}-01-01`, to: today() }} button="Show ledger" disabled={!customer} onRun={(range) => { setShown({ ...range, customer, branch }); setTab(''); }} after={<BranchField value={branch} onChange={setBranch} />}>
        <div className="report-who"><CustomerPicker type={type} value={customer} onPick={pick} />{partner && customer !== ALL && <button type="button" className="link" onClick={() => pick(ALL)}>All partners</button>}</div>
      </ReportForm>
      <Alert>{error?.message}</Alert>
      {!shown && <ReportEmpty title={`Choose a ${who}`}>Pick the {who} and the period, then press Show ledger.</ReportEmpty>}
      {shown && !ready && !error && <p className="loading">Loading...</p>}
      {ready && <>
        <Stats items={[
          everyone ? ['Partners', num(new Set(active.map((e) => e.customer?._id)).size), `With entries in the period, of ${num(data.partners)}`] : ['Opening balance', naira(data.opening), 'Before the first entry in the period'],
          ['Invoiced', naira(sum(invoices)), count(invoices.length, 'invoice')], ['Paid', naira(sum(payments)), count(payments.length, 'payment')],
          everyone ? ['Partner balances now', naira(data.balance), `All ${num(data.partners)} accounts combined`, true] : ['Closing balance', naira(data.closing), <>Account now: <Balance value={data.customer.balance} /></>, true]]} />
        <Register tab={tab} onTab={setTab} search={search} placeholder="Search reference, staff..." tabs={[['', 'All', all.length], ['invoice', 'Invoices', invoices.length], ['payment', 'Payments', payments.length], ...(reversed.length ? [['reversed', 'Reversed', reversed.length]] : []), ...(other.length ? [['other', 'Other', other.length]] : [])]}
          note={<><b>{shown.customer.name}</b>{!everyone && ` · ${data.customer.code}${data.customer.phone ? ` · ${data.customer.phone}` : ''}`} · {branchName}</>}>
          <PrintHead title={`${Who} Ledger · ${shown.customer.name}`}>{[!everyone && data.customer.code, span(shown), branchName].filter(Boolean).join(' · ')}</PrintHead>
          <LocalTable rows={tab ? all.filter((e) => kindOf(e) === tab) : all} search={search} start="createdAt" fields={['ref', 'type', 'note', 'staff.name', 'branch.name', 'customer.name']} empty="No transactions match. Try a longer period or another tab." rowClass={(e) => (e.status === 'cancelled' ? 'is-cancelled' : '')} columns={[
            { label: 'Date', sort: 'createdAt', render: (e) => <Two top={dayText(e.day)} sub={timeText(e.createdAt)} /> }, { label: 'Reference', sort: 'ref', render: (e) => <Document entry={e} /> },
            ...(everyone ? [{ label: 'Partner', sort: 'customer.name', render: (e) => <Two top={e.customer?.name} sub={e.customer?.code} /> }] : []),
            { label: 'Transaction', sort: 'type', render: (e) => <><span className={`kind is-${kindOf(e)}`}>{e.type}</span>{kindOf(e) === 'other' && e.note && <small className="under">{e.note}</small>}</> },
            { label: 'Amount', sort: 'delta', num: true, render: (e) => <Two top={naira(Math.abs(e.delta))} sub={kindOf(e) === 'invoice' ? atSale(e) : e.paidFor && `for invoice ${e.paidFor}`} /> },
            { label: 'Balance before', num: true, render: (e) => (e.status === 'cancelled' ? '-' : <Balance value={e.balanceBefore} />) }, { label: 'Balance after', num: true, render: (e) => (e.status === 'cancelled' ? '-' : <b><Balance value={e.balanceAfter} /></b>) },
            { label: 'Branch', sort: 'branch.name', render: (e) => e.branch?.name }, { label: 'Prepared by', sort: 'staff.name', render: (e) => e.staff?.name },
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
      <Stats items={[['Units in stock', num(sum('quantity')), count(sum('products'), 'stock record')], ['Value at cost', naira(sum('cost')), 'Quantity in stock × cost price'], ['Value at selling price', naira(sum('worth')), 'Quantity in stock × selling price'], ['Expected profit', naira(sum('profit')), "If everything sells at today's prices", true]]} />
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

const isLoss = (n) => (n < 0 ? 'owing' : '');
/** Every line sold in a period with its profit, then the quantity sold of each product. */
function SalesLines({ range, daily, form, ...page }) {
  const { user } = useSession();
  const search = useSearch();
  const byProduct = useSearch();
  const [branch, setBranch] = useState('');
  const [tab, setTab] = useState('');
  const [printing, setPrinting] = useState(false);   // the printed report holds every line, not one page
  const on = Boolean(range);
  const { data, error } = useReport('/reports/sales-summary', { ...range, branch }, on);
  const list = useList('/reports/sales-lines', { ...range, branch, q: search.q, tab, ...(printing && { limit: 5000 }) }, '-number', { enabled: on });
  const loaded = list.data?.limit === 5000 && !list.isPlaceholderData;
  useEffect(() => { if (printing && (loaded || list.error)) { if (loaded) window.print(); setPrinting(false); } }, [printing, loaded, list.error]);
  const t = data?.totals ?? {};
  return (
    <Page {...page} pill={daily && 'Today'} actions={<>{daily && <BusinessDate branches={user.isAdmin ? 'All branches' : user.branch.name} />}<Button busy={printing} disabled={!t.lines} onClick={() => setPrinting(true)}><Icon name="print" /> Print</Button></>}>
      {form}
      <Alert>{error?.message}</Alert>
      {!on ? <ReportEmpty title="Choose the period">Pick the start and end dates, then press Extract report.</ReportEmpty> : <>
        <Stats items={[['Sales', naira(t.amount), `${count(t.invoices ?? 0, 'invoice')}, ${count(t.lines ?? 0, 'line')}`], ['Quantity sold', num(t.qty), 'All lines'], ['Sold below cost', num(t.below), 'Lines with a negative profit', false, t.below > 0], [daily ? 'Daily profit' : 'Total profit', naira(t.profit), daily ? 'Sold price less cost price' : span(range), true]]} />
        <Register tab={tab} onTab={setTab} tabs={[['', 'All lines', t.lines], ['below', 'Below cost', t.below]]} search={search} placeholder="Search product, invoice, customer..." filters={user.isAdmin && <BranchSelect value={branch} onChange={setBranch} />}>
          <PrintHead title={page.title}>{span(range)} · Profit {naira(t.profit)}</PrintHead>
          <ListTable list={list} empty={daily ? 'No sales today yet.' : 'No sales match. Try a longer period.'} columns={[
            { label: 'Invoice', sort: 'number', render: (r) => <><Doc icon="file-text-o" to={`/invoices/${r.invoice}`}>{r.number}</Doc>{!daily && <small className="under">{dmy(r.day)}</small>}</> }, { label: 'Product', sort: 'name', render: (r) => <Two top={r.name} sub={r.description} /> },
            { label: 'Cost price', sort: 'cost', num: true, render: (r) => naira(r.cost) }, { label: 'Sold price', sort: 'price', num: true, render: (r) => naira(r.price) }, { label: 'Diff', sort: 'diff', num: true, render: (r) => <span className={isLoss(r.diff)}>{naira(r.diff)}</span> },
            { label: 'Qty', sort: 'qty', num: true, render: (r) => num(r.qty) }, { label: 'Amount', sort: 'amount', num: true, render: (r) => naira(r.amount) }, { label: 'Staff', render: (r) => <Two top={r.staff} sub={r.branch} /> },
            { label: 'Profit', sort: 'profit', num: true, render: (r) => <b className={isLoss(r.profit)}>{naira(r.profit)}</b> },
          ]} footer={!search.q && !tab && <tr><td colSpan={6}>Total for {daily ? 'today' : 'the period'}</td><td className="num">{naira(t.amount)}</td><td /><td className="num">{naira(t.profit)}</td></tr>} />
        </Register>
        <Register className="no-print" tab="" onTab={() => {}} tabs={[['', `Quantity sold per product${daily ? ' today' : ''}`, data?.products.length]]} search={byProduct} placeholder="Search product...">
          <LocalTable rows={data?.products ?? []} size={25} search={byProduct} start="-qty" fields={['name', 'description']} empty="Nothing sold." columns={[
            { label: 'Product', sort: 'name', render: (p) => <Two top={p.name} sub={p.description} /> }, { label: 'Total quantity', sort: 'qty', num: true, render: (p) => num(p.qty) }, { label: 'Sales', sort: 'amount', num: true, render: (p) => naira(p.amount) }, { label: 'Profit', sort: 'profit', num: true, render: (p) => <span className={isLoss(p.profit)}>{naira(p.profit)}</span> },
          ]} />
        </Register></>}
    </Page>
  );
}
export function SalesSummary() {
  const [range, setRange] = useState(null);
  return <SalesLines area="Audit / Sales profit" title="List Sales Summary" intro="Profit on the products sold in a period: sold price less the cost price on the day of the sale, times the quantity." range={range}
    form={<ReportForm range={monthSoFar()} labels={['Start date', 'End date']} button="Extract report" onRun={setRange} />} />;
}
export function DailySummary() {
  const [day] = useState(today);
  return <SalesLines daily area="Audit / Sales profit" title="Daily Sales Summary" intro="Profit on the products sold today: sold price less the cost price, times the quantity." range={{ from: day, to: day }} />;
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
      <Stats items={[['Customers', num(rows.length), 'With a transaction on the day'], ['In credit', naira(sum(sets.credit, 'closing')), count(sets.credit.length, 'customer')], ['Owing', naira(sum(sets.owing, 'closing')), count(sets.owing.length, 'customer')], ['Net balance', naira(sum(rows, 'closing')), dayText(day), true]]} />
      <Register tab={tab} onTab={setTab} tabs={[['', 'All', rows.length], ['credit', 'In credit', sets.credit.length], ['owing', 'Owing', sets.owing.length]]} search={search} placeholder="Search customer or ID..." filters={<label>Date <input type="date" value={day} max={today()} onChange={(e) => e.target.value && setDay(e.target.value)} /></label>}>
        <PrintHead title="Daily Customer Balance">{dayText(day)}</PrintHead>
        {!data && !error ? <p className="loading">Loading...</p> : <LocalTable rows={sets[tab]} search={search} fields={['name', 'code']} empty="No account transactions match for this day." columns={[
          { label: 'Customer', sort: 'name', render: (r) => <Two top={r.name} sub={r.code} /> }, { label: 'Opening balance', sort: 'opening', num: true, render: (r) => <Balance value={r.opening} /> }, { label: 'Charged', sort: 'charged', num: true, render: (r) => naira(r.charged) }, { label: 'Credited', sort: 'credited', num: true, render: (r) => naira(r.credited) }, { label: 'Closing balance', sort: 'closing', num: true, render: (r) => <b><Balance value={r.closing} /></b> },
        ]} footer={<tr><td colSpan={2}>Total</td><td className="num">{naira(sum(sets[tab], 'charged'))}</td><td className="num">{naira(sum(sets[tab], 'credited'))}</td><td className="num"><Balance value={sum(sets[tab], 'closing')} /></td></tr>} />}
      </Register>
    </Page>
  );
}
