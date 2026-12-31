import { lazy, Suspense } from 'react';
import { Link, Navigate, Route, Routes } from 'react-router';
import Layout from './components/Layout.jsx';
import { useCan, useSession } from './lib/session.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Login from './pages/Login.jsx';

const from = (load, name) => lazy(() => load().then((m) => ({ default: m[name] })));
const sales = () => import('./pages/sales.jsx');
const money = () => import('./pages/money.jsx');
const people = () => import('./pages/people.jsx');
const stock = () => import('./pages/inventory.jsx');
const reports = () => import('./pages/reports.jsx');
const settings = () => import('./pages/settings.jsx');

const Builder = from(sales, 'InvoiceBuilder');
const Invoices = from(sales, 'InvoiceList');
const InvoiceView = from(sales, 'InvoiceView');
const AddPayment = from(money, 'AddPayment');
const Payments = from(money, 'PaymentList');
const Receipt = from(money, 'Receipt');
const AddExpense = from(money, 'AddExpense');
const Expenses = from(money, 'ExpenseList');
const Debit = from(money, 'DebitPartner');
const AddCustomer = from(people, 'AddCustomer');
const Customers = from(people, 'CustomerList');
const Staff = from(people, 'StaffList');
const Roles = from(people, 'Roles');
const Branches = from(people, 'Branches');
const Groups = from(stock, 'ProductGroups');
const Products = from(stock, 'Products');
const Supply = from(stock, 'AddSupply');
const Stock = from(stock, 'ViewStock');
const Prices = from(stock, 'Prices');
const Moves = from(stock, 'StockMoves');
const StoreGroups = from(stock, 'StoreGroups');
const Ledger = from(reports, 'Ledger');
const Worth = from(reports, 'StockWorth');
const Summary = from(reports, 'SalesSummary');
const Balances = from(reports, 'DailyBalances');
const Backup = from(settings, 'Backup');
const Tiles = from(settings, 'TilesCalculator');

/** permission, path, page. `key` makes React start fresh when two routes share one page. */
const ROUTES = [
  ['sales.create', '/sales/new', <Builder key="r" kind="regular" />], ['sales.walkin', '/sales/walk-in', <Builder key="w" kind="walkin" />],
  ['sales.daily', '/sales/daily', <Invoices key="d" kinds="regular,walkin" area="Sales" title="Daily Invoice" daily />],
  ['estimate.create', '/estimates/new', <Builder key="e" kind="estimate" />], ['estimate.daily', '/estimates', <Invoices key="e" kinds="estimate" area="Estimate" title="Daily Estimates" daily />],
  ['payment.create', '/payments/new', <AddPayment key="c" type="regular" />], ['payment.daily', '/payments/daily', <Payments key="d" title="Daily Payments" daily />],
  ['payment.list', '/payments', <Payments key="l" title="List Payments" />], ['payment.balances', '/payments/balances', <Balances />],
  ['customer.create', '/customers/new', <AddCustomer key="c" type="regular" />], ['customer.list', '/customers', <Customers key="c" type="regular" />],
  ['inventory.groups', '/inventory/groups', <Groups />], ['inventory.products', '/inventory/products', <Products />], ['inventory.supply', '/inventory/supply', <Supply />],
  ['inventory.logs', '/inventory/supply-logs', <Moves key="s" supply />], ['inventory.stock', '/inventory/stock', <Stock key="v" />], ['inventory.adjust', '/inventory/adjust', <Stock key="a" adjust />],
  ['inventory.prices', '/inventory/prices', <Prices />], ['inventory.ledger', '/inventory/ledger', <Moves key="l" />], ['inventory.storegroups', '/inventory/store-groups', <StoreGroups />],
  ['partner.create', '/partners/new', <AddCustomer key="p" type="partner" />], ['partner.list', '/partners', <Customers key="p" type="partner" />],
  ['partner.pay', '/partners/pay', <AddPayment key="p" type="partner" />], ['partner.invoice', '/partners/invoice', <Builder key="p" kind="partner" />],
  ['partner.daily', '/partners/daily', <Invoices key="p" kinds="partner" area="Partner" title="Daily Invoice - Partner" daily />],
  ['partner.ledger', '/partners/ledger', <Ledger key="p" type="partner" />], ['partner.expense', '/partners/expenses', <AddExpense key="p" type="partner" />],
  ['own.create', '/own/new', <Builder key="o" kind="own" />], ['own.daily', '/own/daily', <Invoices key="o" kinds="own" area="My Invoice" title="Daily Invoice - My Inv" daily />], ['own.debit', '/own/debit', <Debit />],
  ['expense.office', '/expenses/new', <AddExpense key="o" type="office" />], ['expense.customer', '/expenses/customer', <AddExpense key="c" type="customer" />], ['expense.list', '/expenses', <Expenses />],
  ['report.invoices', '/reports/invoices', <Invoices key="all" kinds="regular,walkin,partner,own" area="Report" title="List Invoices" />],
  ['report.ledger', '/reports/ledger', <Ledger key="c" type="regular" />], ['report.worth', '/reports/stock-worth', <Worth />], ['audit.summary', '/audit/sales-summary', <Summary />],
  ['staff.manage', '/staff', <Staff />], ['staff.roles', '/staff/roles', <Roles />], ['settings.branches', '/settings/branches', <Branches />],
  ['settings.backup', '/settings/backup', <Backup />], ['settings.tiles', '/settings/tiles', <Tiles />],
];

const Missing = () => <div className="page-body"><h1>Page not found</h1><p>It may have moved, or your role does not include it. <Link to="/">Back to the dashboard</Link></p></div>;

function Pages() {
  const can = useCan();
  return (
    <Layout>
      <Suspense fallback={<p className="loading">Loading...</p>}>
        <Routes>
          <Route index element={<Dashboard />} />
          {ROUTES.filter(([key]) => can(key)).map(([, path, page]) => <Route key={path} path={path} element={page} />)}
          <Route path="/invoices/:id" element={<InvoiceView />} />
          <Route path="/receipts/:id" element={<Receipt />} />
          <Route path="*" element={<Missing />} />
        </Routes>
      </Suspense>
    </Layout>
  );
}

export default function App() {
  const { user } = useSession();
  if (user === undefined) return <p className="loading">Loading...</p>;
  if (!user) return <Routes><Route path="/login" element={<Login />} /><Route path="*" element={<Navigate to="/login" replace />} /></Routes>;
  return <Routes><Route path="/login" element={<Navigate to="/" replace />} /><Route path="*" element={<Pages />} /></Routes>;
}
