import { lazy, Suspense } from 'react';
import { Link, Navigate, Route, Routes } from 'react-router';
import Layout, { DocumentFrame } from './components/Layout.jsx';
import { useSession } from './lib/session.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Login from './pages/Login.jsx';

const from = (load, name) => lazy(() => load().then((m) => ({ default: m[name] })));
const sales = () => import('./pages/sales.jsx');
const money = () => import('./pages/money.jsx');
const people = () => import('./pages/people.jsx');
const stock = () => import('./pages/inventory.jsx');
const reports = () => import('./pages/reports.jsx');
const settings = () => import('./pages/settings.jsx');

const Builder = from(() => import('./pages/builder.jsx'), 'InvoiceBuilder');
const DailyInvoices = from(sales, 'DailyInvoices');
const ListInvoices = from(sales, 'ListInvoices');
const InvoiceView = from(sales, 'InvoiceView');
const Payments = from(money, 'Payments');
const Receipt = from(money, 'Receipt');
const Expenses = from(money, 'Expenses');
const ViewExpenses = from(money, 'ViewExpenses');
const DailyExpenses = from(money, 'DailyExpenses');
const Debit = from(money, 'DebitPartner');
const Customers = from(people, 'CustomerRegister');
const Staff = from(people, 'StaffPage');
const Roles = from(() => import('./pages/roles.jsx'), 'Roles');
const Branches = from(people, 'Branches');
const Groups = from(stock, 'ProductGroups');
const Products = from(stock, 'Products');
const Supply = from(stock, 'AddSupply');
const BatchSupply = from(stock, 'BatchSupply');
const Stock = from(stock, 'ViewStock');
const SearchProducts = from(stock, 'SearchProducts');
const Prices = from(stock, 'Prices');
const AuditPrices = from(stock, 'AuditPrices');
const Moves = from(stock, 'StockMoves');
const StoreGroups = from(stock, 'StoreGroups');
const Ledger = from(reports, 'Ledger');
const Worth = from(reports, 'StockWorth');
const Summary = from(reports, 'SalesSummary');
const DailySummary = from(reports, 'DailySummary');
const Balances = from(reports, 'DailyBalances');
const Backup = from(settings, 'Backup');
const Tiles = from(settings, 'TilesCalculator');

/** The page of each permission; its address comes with the menu. `key` makes React start fresh when two menu entries share one page. */
const PAGES = {
  'settings.branches': <Branches />, 'settings.backup': <Backup />, 'settings.tiles': <Tiles />,
  'staff.manage': <Staff key="sa" mode="add" />, 'staff.roles': <Roles />, 'staff.reset': <Staff key="sr" mode="reset" />, 'staff.suspend': <Staff key="ss" mode="suspend" />,
  'customer.create': <Customers key="ca" type="regular" add />, 'customer.list': <Customers key="cl" type="regular" />,
  'payment.create': <Payments key="a" mode="add" />, 'payment.list': <Payments key="l" mode="list" />, 'payment.daily': <Payments key="d" mode="daily" />, 'payment.balances': <Balances />,
  'inventory.groups': <Groups />, 'inventory.products': <Products />, 'inventory.supply': <Supply />, 'inventory.supply.batch': <BatchSupply />, 'inventory.ledger': <Moves key="l" />, 'inventory.logs': <Moves key="s" supply />,
  'inventory.adjust': <Stock key="a" adjust />, 'inventory.stock': <Stock key="v" />, 'inventory.stock.search': <SearchProducts />, 'inventory.prices.product': <Prices key="all" mode="all" />, 'inventory.prices': <Prices key="batch" mode="batch" />,
  'inventory.prices.audit': <AuditPrices />, 'inventory.storegroups': <StoreGroups />,
  'sales.create': <Builder key="r" kind="regular" />, 'sales.walkin': <Builder key="w" kind="walkin" />, 'sales.daily': <DailyInvoices key="s" of="sales" />,
  'report.invoices': <ListInvoices />, 'report.ledger': <Ledger key="c" type="regular" />, 'report.worth': <Worth />,
  'expense.office': <Expenses key="o" type="office" />, 'expense.customer': <Expenses key="c" type="customer" />, 'expense.list': <ViewExpenses />, 'expense.daily': <DailyExpenses />,
  'audit.daily': <DailySummary />, 'audit.summary': <Summary />,
  'partner.create': <Customers key="pa" type="partner" add />, 'partner.list': <Customers key="pl" type="partner" />, 'partner.pay': <Payments key="p" mode="partner" />, 'partner.invoice': <Builder key="p" kind="partner" />,
  'partner.ledger': <Ledger key="p" type="partner" />, 'partner.daily': <DailyInvoices key="p" of="partner" />, 'partner.expense': <Expenses key="p" type="partner" />,
  'own.create': <Builder key="o" kind="own" />, 'own.daily': <DailyInvoices key="o" of="own" />, 'own.debit': <Debit />,
  'estimate.create': <Builder key="e" kind="estimate" />, 'estimate.daily': <DailyInvoices key="e" of="estimate" />,
};

const Missing = () => <div className="page-body"><h1>Page not found</h1><p>It may have moved, or your role does not include it. <Link to="/">Back to the dashboard</Link></p></div>;

function Pages() {
  const { user } = useSession();
  return (
    <Layout>
      <Suspense fallback={Loading}>
        <Routes>
          <Route index element={<Dashboard />} />
          {user.menu.map((m) => <Route key={m.path} path={m.path} element={PAGES[m.key]} />)}
          <Route path="*" element={<Missing />} />
        </Routes>
      </Suspense>
    </Layout>
  );
}

const Loading = <p className="loading">Loading...</p>;
const Paper = ({ children }) => <DocumentFrame><Suspense fallback={Loading}>{children}</Suspense></DocumentFrame>;

export default function App() {
  const { user } = useSession();
  if (user === undefined) return Loading;
  if (!user) return <Routes><Route path="/login" element={<Login />} /><Route path="*" element={<Navigate to="/login" replace />} /></Routes>;
  return <Routes><Route path="/login" element={<Navigate to="/" replace />} /><Route path="/invoices/:id" element={<Paper><InvoiceView /></Paper>} /><Route path="/receipts/:id" element={<Paper><Receipt /></Paper>} /><Route path="*" element={<Pages />} /></Routes>;
}
