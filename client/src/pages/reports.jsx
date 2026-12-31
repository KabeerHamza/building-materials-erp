import { useQuery } from '@tanstack/react-query';
import { Printer } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { Alert, Balance, BranchSelect, Button, Card, CustomerPicker, DateRange, Page, Table, Two } from '../components/ui.jsx';
import { api, query } from '../lib/api.js';
import { dayText, naira, num, timeText, today } from '../lib/format.js';
import { useSession } from '../lib/session.jsx';

const useReport = (path, params, enabled = true) => useQuery({ queryKey: [path, params], queryFn: ({ signal }) => api(path + query(params), { signal }), enabled, placeholderData: (o) => o });
const PrintButton = () => <Button tone="plain" onClick={() => window.print()}><Printer size={16} /> Print</Button>;
const monthSoFar = () => ({ from: `${today().slice(0, 8)}01`, to: today() });

export function Ledger({ type }) {
  const partner = type === 'partner';
  const [customer, setCustomer] = useState(null);
  const [range, setRange] = useState(() => ({ from: `${today().slice(0, 4)}-01-01`, to: today() }));
  const { data, error } = useReport(`/customers/${customer?._id}/ledger`, range, Boolean(customer));
  return (
    <Page area={partner ? 'Partner' : 'Report'} title={partner ? 'Partner Ledger' : 'Customer Ledger'} intro="Every invoice, payment and adjustment, with the balance after each." actions={data && <PrintButton />}>
      <Card className="no-print"><div className="toolbar"><CustomerPicker type={type} value={customer} onPick={setCustomer} /><DateRange {...range} onChange={setRange} /></div></Card>
      <Alert>{error?.message}</Alert>
      {customer && data && <Card title={data.customer.name} intro={`${data.customer.code} · ${data.customer.phone} · ${dayText(range.from)} to ${dayText(range.to)}`}>
        <div className="stats"><div><span>Opening</span><strong><Balance value={data.opening} /></strong></div><div className="is-main"><span>Closing</span><strong><Balance value={data.closing} /></strong></div></div>
        <Table rows={data.entries} empty="No transactions for these dates." columns={[
          { label: 'Date', render: (e) => <Two top={dayText(e.day)} sub={timeText(e.createdAt)} /> }, { label: 'Transaction', render: (e) => <Two top={e.type} sub={e.note} /> }, { label: 'Reference', render: (e) => (e.invoice ? <Link to={`/invoices/${e.invoice}`}>{e.ref}</Link> : e.ref) },
          { label: 'Charged', num: true, render: (e) => (e.delta < 0 ? naira(-e.delta) : '') }, { label: 'Credited', num: true, render: (e) => (e.delta > 0 ? naira(e.delta) : '') }, { label: 'Balance', num: true, render: (e) => <Balance value={e.balanceAfter} /> },
        ]} /></Card>}
    </Page>
  );
}

export function StockWorth() {
  const [branch, setBranch] = useState('');
  const { user } = useSession();
  const { data = [], error } = useReport('/reports/stock-worth', { branch });
  const sum = (key) => data.reduce((t, r) => t + r[key], 0);
  return (
    <Page area="Report" title="Stock Worth" intro="What the goods in store cost, and what they would sell for at today's prices." actions={<PrintButton />}>
      <Alert>{error?.message}</Alert>
      <div className="stats"><div><span>At cost</span><strong>{naira(sum('cost'))}</strong></div><div className="is-main"><span>At selling price</span><strong>{naira(sum('worth'))}</strong></div><div><span>Expected profit</span><strong>{naira(sum('worth') - sum('cost'))}</strong></div></div>
      <Card>{user.isAdmin && <div className="toolbar"><BranchSelect value={branch} onChange={setBranch} /></div>}
        <Table rows={data} columns={[{ label: 'Product group', render: (r) => <b>{r.name}</b> }, { label: 'Items', num: true, render: (r) => num(r.quantity) }, { label: 'At cost', num: true, render: (r) => naira(r.cost) }, { label: 'At selling price', num: true, render: (r) => naira(r.worth) }, { label: 'Expected profit', num: true, render: (r) => naira(r.worth - r.cost) }]}
          footer={<tr><td>Total</td><td className="num">{num(sum('quantity'))}</td><td className="num">{naira(sum('cost'))}</td><td className="num">{naira(sum('worth'))}</td><td className="num">{naira(sum('worth') - sum('cost'))}</td></tr>} /></Card>
    </Page>
  );
}

export function SalesSummary() {
  const { user } = useSession();
  const [range, setRange] = useState(monthSoFar);
  const [branch, setBranch] = useState('');
  const { data, error } = useReport('/reports/sales-summary', { ...range, branch });
  return (
    <Page area="Audit" title="Sales Summary & Profit" intro="Profit is the selling price less the cost recorded on the day of each sale." actions={<PrintButton />}>
      <Alert>{error?.message}</Alert>
      <Card className="no-print"><div className="toolbar">{user.isAdmin && <BranchSelect value={branch} onChange={setBranch} />}<DateRange {...range} onChange={setRange} /></div></Card>
      {data && <>
        <div className="stats"><div><span>Invoices</span><strong>{num(data.totals.invoices)}</strong></div><div className="is-main"><span>Sales</span><strong>{naira(data.totals.amount)}</strong></div><div><span>Profit</span><strong>{naira(data.totals.profit)}</strong></div></div>
        <Card title="By product"><Table rows={data.products} empty="No sales for these dates." columns={[{ label: 'Product', render: (p) => <Two top={p.name} sub={p.description} /> }, { label: 'Sold', num: true, render: (p) => num(p.qty) }, { label: 'Sales', num: true, render: (p) => naira(p.amount) }, { label: 'Profit', num: true, render: (p) => <span className={p.profit < 0 ? 'owing' : ''}>{naira(p.profit)}</span> }]}
          footer={<tr><td colSpan={2}>Total</td><td className="num">{naira(data.totals.amount)}</td><td className="num">{naira(data.totals.profit)}</td></tr>} /></Card>
        <Card title="By day"><Table rows={data.days} empty="No sales for these dates." columns={[{ label: 'Date', render: (d) => dayText(d._id) }, { label: 'Invoices', num: true, render: (d) => num(d.invoices) }, { label: 'Sales', num: true, render: (d) => naira(d.amount) }]} /></Card>
      </>}
    </Page>
  );
}

export function DailyBalances() {
  const [day, setDay] = useState(today);
  const { data = [], error } = useReport('/reports/daily-balances', { from: day, to: day });
  return (
    <Page area="Payment" title="Daily Customer Balance" intro="Accounts that had any transaction on the day." actions={<PrintButton />}>
      <Alert>{error?.message}</Alert>
      <Card><div className="toolbar"><label>Date <input type="date" value={day} max={today()} onChange={(e) => e.target.value && setDay(e.target.value)} /></label></div>
        <Table rows={data} empty="No account transactions on this day." columns={[{ label: 'Customer', render: (r) => <Two top={r.name} sub={r.code} /> }, { label: 'Opening', num: true, render: (r) => <Balance value={r.opening} /> }, { label: 'Charged', num: true, render: (r) => naira(r.charged) }, { label: 'Credited', num: true, render: (r) => naira(r.credited) }, { label: 'Closing', num: true, render: (r) => <Balance value={r.closing} /> }]} /></Card>
    </Page>
  );
}
