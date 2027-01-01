import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { Icon } from '../components/icon.jsx';
import { Ask, Balance, Button, Card, CustomerPicker, Dialog, Field, MoneyBox, MoneyField, Page, readMoney, StockPicker, Table, Tick, Two, useSave } from '../components/ui.jsx';
import { api, query } from '../lib/api.js';
import { BANKS, fromKobo, naira, num, timeText } from '../lib/format.js';
import { useCan, useSession } from '../lib/session.jsx';

const KINDS = {
  regular: { area: 'Sales', title: 'Generate Invoice', intro: "Sell on account to a regular customer: the invoice is charged to the customer's balance. Stock and prices are checked as each product is added.", party: 'Regular customer', cart: true, account: 'regular', path: '/sales/new' },
  walkin: { area: 'Sales', title: 'Walk-In-Customer', intro: "Cash and transfer sales: type the customer's name if they give one, add the products, and enter how they paid. Stock and prices are checked as each product is added.", party: 'Walk-in customer', cart: true, path: '/sales/walk-in' },
  partner: { area: 'Partners', title: 'Partner Invoice', intro: "Sell on account to a partner: the invoice is charged to the partner's balance. Stock and prices are checked as each product is added.", party: 'Partner', cart: true, account: 'partner', path: '/partners/invoice' },
  own: { area: 'My Invoice', title: 'Own Invoice', intro: "Raise an own invoice to a partner's account. No stock is taken out of the branch.", party: 'Partner', account: 'partner', button: 'Create own invoice', icon: 'file-text-o', received: true, note: "The total is credited to the partner's account. No stock is taken out." },
  estimate: { area: 'Estimate', title: 'Cost Estimate', intro: "Price a list of products for a customer. An estimate changes neither the stock nor the customer's balance.", party: 'Customer', button: 'Create estimate', icon: 'calculator', note: "The estimate is saved with its own number for printing. Stock and the customer's balance stay as they are." },
};
const METHOD_ICON = { Cash: 'money', Transfer: 'university', POS: 'credit-card' };
const stockName = (s) => `${s.product.name} ${s.product.description}`.trim();
const sumOf = (rows) => rows.reduce((sum, r) => sum + r.amount, 0);

function StockTag({ item }) {
  const [tone, text] = item.quantity === 0 ? ['is-out', 'Out of stock'] : item.quantity <= item.reorderLevel ? ['is-low', `Low: ${num(item.quantity)} left`] : ['', `${num(item.quantity)} in stock`];
  return <span className={`stock-tag ${tone}`}>{text}</span>;
}

/** Product search, the card of the product chosen, then quantity and price. */
function AddItem({ onAdd, busy }) {
  const [item, setItem] = useState(null);
  const [qty, setQty] = useState('1');
  const [price, setPrice] = useState('');
  const pick = (s) => { setItem(s); setPrice(fromKobo(s.sellPrice)); setQty('1'); };
  useEffect(() => { if (item) document.querySelector('.pos-add input').select(); }, [item]);
  const submit = async (e) => {
    e.preventDefault();
    if (item && await onAdd({ item, qty: Number(qty), price: readMoney(price) })) { setItem(null); setQty('1'); setPrice(''); }
  };
  return (
    <form className="pos-find" onSubmit={submit}>
      <StockPicker onPick={pick} value={item && stockName(item)} />
      {item
        ? <div className="prod"><h3>{stockName(item)}</h3><p>{item.group.name} · {item.product.code}</p><div className="prod-badges"><StockTag item={item} /><span className="stock-tag">Price list {naira(item.sellPrice)}</span><span className="stock-tag is-branch">{item.branch.name}</span></div></div>
        : <p className="prod-hint">Choose a product above, then enter the quantity and press Add.</p>}
      <div className="pos-add">
        <Field label="Qty" type="number" min="1" step="1" required disabled={!item} value={qty} onChange={(e) => setQty(e.target.value)} />
        <MoneyField label="Unit price (₦)" placeholder="0.00" required disabled={!item} value={price} onChange={setPrice} />
        <Button type="submit" busy={busy} disabled={!item}><Icon name="shopping-cart" /> Add</Button>
      </div>
    </form>
  );
}

/** What the customer hands over, split into what is recorded and the change to give back. */
function settle(rows, total) {
  const entered = rows.map((r) => ({ ...r, amount: readMoney(r.amount) })).filter((r) => r.amount > 0);
  let left = total - sumOf(entered.filter((r) => r.method !== 'Cash'));
  const over = left < 0;
  const payments = entered.map(({ method, bank, amount }) => {
    if (method !== 'Cash') return { method, bank, amount };
    const taken = Math.max(0, Math.min(amount, left));
    left -= taken;
    return { method, bank: '', amount: taken };
  }).filter((p) => p.amount > 0);
  const tendered = sumOf(entered);
  const noBank = entered.some((r) => r.method !== 'Cash' && !r.bank);
  return { payments, tendered, paid: sumOf(payments), change: over ? 0 : tendered - sumOf(payments), problem: over ? 'Transfers and POS come to more than the invoice. Lower one of them.' : noBank ? 'Choose the bank for each transfer or POS payment.' : '' };
}

let rowId = 0;
const blankRow = () => ({ id: (rowId += 1), amount: '', method: 'Cash', bank: '' });
function MultiplePay({ total, count, credit, notes, setNotes, onClose, onConfirm }) {
  const [rows, setRows] = useState(() => [blankRow()]);
  const set = (id, patch) => setRows(rows.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  const { payments, paid, tendered, change, problem } = settle(rows, total);
  const advance = Math.min(credit, total - paid > 0 ? total - paid : 0);
  const due = Math.max(0, total - paid - advance);
  const covered = total ? Math.min(100, Math.round(((paid + advance) / total) * 100)) : 0;
  const fill = () => { const last = rows.at(-1); const others = rows.slice(0, -1).reduce((sum, r) => sum + readMoney(r.amount), 0); set(last.id, { amount: fromKobo(Math.max(0, total - Math.min(credit, total) - others)) }); };
  return (
    <Dialog wide title="Multiple Pay" intro="Split the invoice across one or more payment methods. Anything left goes on the customer's account." onClose={onClose}>
      <div className="multi">
        <div>
          <span className="advance"><Icon name="google-wallet" /> Advance balance <b>{naira(credit)}</b></span>
          {rows.map((r, i) => (
            <section className="pay-card" key={r.id} aria-label={`Payment ${i + 1}`}>
              <header>Payment {i + 1}{rows.length > 1 && <button type="button" className="icon-btn is-danger" aria-label={`Remove payment ${i + 1}`} onClick={() => setRows(rows.filter((x) => x.id !== r.id))}><Icon name="trash-o" /></button>}</header>
              <div>
                <MoneyBox label="Amount" value={r.amount} onChange={(amount) => set(r.id, { amount })} />
                <fieldset className="pay-method"><legend>Method</legend><div>{['POS', 'Cash', 'Transfer'].map((m) => <button type="button" key={m} aria-pressed={r.method === m} onClick={() => set(r.id, { method: m, bank: m === 'Cash' ? '' : r.bank })}>{m}</button>)}</div></fieldset>
                <Field label="Bank" as="select" disabled={r.method === 'Cash'} value={r.bank} onChange={(e) => set(r.id, { bank: e.target.value })}><option value="">{r.method === 'Cash' ? 'Office cash' : 'Select a bank'}</option>{BANKS.map((b) => <option key={b}>{b}</option>)}</Field>
              </div>
            </section>
          ))}
          <div className="pay-tools"><Button tone="plain" disabled={rows.length >= 5} onClick={() => setRows([...rows, blankRow()])}><Icon name="plus" /> Add payment row</Button><Button tone="plain" onClick={fill}>Pay full balance</Button><Button tone="plain" onClick={() => setRows([blankRow()])}>Clear payments</Button></div>
          <div className="pay-notes">
            <Field label="Invoice note" as="textarea" rows={3} maxLength={255} hint="Printed on the invoice" value={notes.note} onChange={(e) => setNotes({ ...notes, note: e.target.value })} />
            <Field label="Staff note" as="textarea" rows={3} maxLength={255} hint="Seen by staff only" value={notes.staffNote} onChange={(e) => setNotes({ ...notes, staffNote: e.target.value })} />
          </div>
        </div>
        <aside className="order" aria-label="Order summary">
          <h3>ORDER SUMMARY <span>{num(count)} {count === 1 ? 'item' : 'items'}</span></h3>
          <small>TOTAL PAYABLE</small><strong>{naira(total)}</strong>
          <p>Paying <b>{covered}%</b></p><div className="bar"><i style={{ width: `${covered}%` }} /></div>
          {advance > 0 && <p>Advance used <b>{naira(advance)}</b></p>}
          <p>Total paying <b>{naira(tendered)}</b></p>
          {change > 0 && <p>Change to return <b>{naira(change)}</b></p>}
          <p className="is-due">Balance on account <b>{naira(due)}</b></p>
          {problem && <span className="warn" role="alert">{problem}</span>}
          <Button disabled={Boolean(problem) || !payments.length} onClick={() => onConfirm({ payments, change })}>Confirm payment</Button>
          <Button tone="plain" onClick={onClose}>Close</Button>
        </aside>
      </div>
    </Dialog>
  );
}

const Lines = ({ lines, extra = [] }) => (
  <Table rows={lines} empty="Products added to this sale appear here." columns={[
    { label: '#', render: (l, i) => i + 1 }, { label: 'Item', render: (l) => <Two top={stockName(l)} sub={l.branch.name} /> }, { label: 'Qty', num: true, render: (l) => num(l.qty) },
    { label: 'Price', num: true, render: (l) => naira(l.price) }, { label: 'Amount', num: true, render: (l) => <b>{naira(l.qty * l.price)}</b> }, ...extra,
  ]} />
);

function Preview({ kind, party, customer, lines, total, sale, notes, busy, onBack, onConfirm }) {
  const K = KINDS[kind];
  const sells = K.cart;
  const paid = sumOf(sale.payments);
  const advance = customer ? Math.min(Math.max(0, customer.balance), total - paid) : 0;
  const due = total - paid - advance;
  const covered = total ? Math.round(((paid + advance) / total) * 100) : 0;
  const after = customer && (kind === 'own' ? customer.balance + total : customer.balance - total + paid);
  const extras = [notes.receivedBy && ['Received by', notes.receivedBy], sale.change > 0 && ['Change to return', naira(sale.change)], customer && ['Balance now', <Balance key="n" value={customer.balance} />], customer && ['Balance after', <Balance key="a" value={after} />], notes.note && ['Invoice note', notes.note], notes.staffNote && ['Staff note', notes.staffNote]].filter(Boolean);
  return (
    <Dialog wide area={K.title} title={sells ? 'Invoice preview' : 'Preview'} intro="Check it below. Nothing is saved until you press Confirm." onClose={onBack}>
      <div className="pv-party"><span className="avatar" aria-hidden="true">{party.name[0].toUpperCase()}</span><div><small>{K.party}</small><strong>{party.name}</strong><div className="pv-chips">{party.phone && <span><Icon name="phone" /> {party.phone}</span>}{customer && <span><Icon name="user" /> {customer.code}</span>}<span><Icon name="shopping-cart" /> {num(lines.length)} {lines.length === 1 ? 'item' : 'items'}</span></div></div></div>
      {sells && <section className="pv-block"><h3>Payment</h3>
        {sale.payments.map((p, i) => { return <div className="pv-pay" key={i}><i><Icon name={METHOD_ICON[p.method]} /></i><span>{[p.method, p.bank].filter(Boolean).join(' · ')}</span><b>{naira(p.amount)}</b></div>; })}
        {advance > 0 && <div className="pv-pay"><i><Icon name="google-wallet" /></i><span>From the customer's advance balance</span><b>{naira(advance)}</b></div>}
        {due > 0 && <div className="pv-pay is-credit"><i><Icon name="file-text-o" /></i><span>On account</span><b>{naira(due)}</b></div>}
      </section>}
      {extras.length > 0 && <dl className="pv-extras">{extras.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>}
      <div className="pv-total">
        <div><span>Total</span><strong>{naira(total)}</strong></div>
        {sells && <><div className="bar"><i style={{ width: `${covered}%` }} /></div><div><span>Covered {naira(paid + advance)}</span><span>{covered}%</span></div><p className={due > 0 ? 'is-due' : ''}>{due > 0 ? `${naira(due)} will be owed on the account` : 'Fully paid'}</p></>}
      </div>
      <Lines lines={lines} />
      <div className="form-actions"><Button tone="plain" onClick={onBack}>Back to edit</Button><Button busy={busy} onClick={onConfirm}>{sells ? 'Confirm & create invoice' : `Confirm & ${K.button.toLowerCase()}`}</Button></div>
    </Dialog>
  );
}

const Print = ({ to, title, note }) => <Link to={to} target="_blank"><i><Icon name="print" /></i><span><strong>{title}</strong><small>{note}</small></span></Link>;
function Done({ invoice, kind, change, onClose }) {
  const can = useCan();
  const { data } = useQuery({ queryKey: ['/invoices', invoice._id], queryFn: () => api(`/invoices/${invoice._id}`) });
  const receipts = ['payment.list', 'payment.daily', 'payment.create', 'partner.pay'].some(can);
  const name = { own: 'Own invoice', estimate: 'Estimate' }[kind] ?? 'Invoice';
  return (
    <Dialog area={KINDS[kind].title} title={`${name} ${invoice.number} completed`} onClose={onClose}>
      <div className="ask"><Tick /><p><b>{invoice.customerName}</b>: {naira(invoice.total)}{change > 0 && <>. Give back <b>{naira(change)}</b> change.</>}</p>
        <div className="prints">
          <Print to={`/invoices/${invoice._id}`} title={kind === 'estimate' ? 'Print estimate' : 'Customer invoice'} note="With prices and totals" />
          {KINDS[kind].cart && <Print to={`/invoices/${invoice._id}?copy=store`} title="Storekeeper invoice" note="Quantities only, split by store group" />}
          {data?.payments.map((p) => (receipts ? <Print key={p._id} to={`/receipts/${p._id}`} title={`Receipt ${p.number}`} note={`${p.method} ${naira(p.amount)}`} /> : <div key={p._id}><i><Icon name="money" /></i><span><strong>{naira(p.amount)}</strong><small>{p.method}, receipt {p.number}</small></span></div>))}
        </div>
        <div className="ask-actions"><Button onClick={onClose}>Start new {kind === 'walkin' ? 'walk-in sale' : name.toLowerCase()}</Button></div></div>
    </Dialog>
  );
}

function Drafts({ drafts, busy, onOpen, onDiscard, onClose }) {
  return (
    <Dialog title="Draft invoices" intro="Sales you started today and have not finished. Their products stay reserved for you." onClose={onClose}>
      {drafts.map((d) => (
        <div className="draft-row" key={d.id}><Two top={d.customer?.name ?? 'Walk-in customer'} sub={`${KINDS[d.kind].title} · ${num(d.lines)} ${d.lines === 1 ? 'item' : 'items'} · ${timeText(d.at)}`} /><b>{naira(d.total)}</b>
          <Button onClick={() => onOpen(d)}>Continue</Button><Button tone="plain" disabled={busy} onClick={() => onDiscard(d)}>Discard</Button></div>
      ))}
      {!drafts.length && <p className="empty">No draft invoices.</p>}
      <div className="form-actions"><Button tone="plain" onClick={onClose}>{drafts.length ? 'Decide later' : 'Close'}</Button></div>
    </Dialog>
  );
}

const noWho = { customerName: '', customerPhone: '' };
const noTill = { Cash: '', Transfer: '', POS: '' };
const noNotes = { receivedBy: '', note: '', staffNote: '' };

export function InvoiceBuilder({ kind }) {
  const K = KINDS[kind];
  const { user } = useSession();
  const can = useCan();
  const navigate = useNavigate();
  const cache = useQueryClient();
  const [chosen, setCustomer] = useState(useLocation().state?.customer ?? null);   // set when a draft is continued from another page
  const [draft, setDraft] = useState([]);   // lines of estimates and own invoices; sales use the cart on the server
  const [who, setWho] = useState(noWho);
  const [till, setTill] = useState(noTill);
  const [banks, setBanks] = useState({ Transfer: '', POS: '' });
  const [notes, setNotes] = useState(noNotes);
  const [dialog, setDialog] = useState('');
  const [sale, setSale] = useState({ payments: [], change: 0 });
  const [done, setDone] = useState(null);
  const [told, setTold] = useState('');
  const { busy, error, save, fail } = useSave();

  // The balance is read again after every save, so the preview never works from an old figure.
  const fresh = useQuery({ queryKey: ['/customers', chosen?._id], queryFn: () => api(`/customers/${chosen._id}`), enabled: Boolean(chosen) });
  const customer = chosen && (fresh.data ?? chosen);
  const target = { kind, customerId: customer?._id };
  const cartKey = ['/cart', kind, customer?._id];
  const ready = !K.account || customer;
  const cart = useQuery({ queryKey: cartKey, queryFn: () => api(`/cart${query(target)}`), enabled: Boolean(K.cart && ready) });
  const { data: drafts = [] } = useQuery({ queryKey: ['/cart/drafts'], queryFn: () => api('/cart/drafts') });
  const lines = K.cart ? (ready && cart.data) || [] : draft;
  const total = lines.reduce((sum, l) => sum + l.qty * l.price, 0);
  const credit = Math.max(0, customer?.balance ?? 0);
  const party = { name: customer?.name || who.customerName.trim() || 'Walk-in customer', phone: customer?.phone ?? who.customerPhone };
  const noun = K.account === 'partner' ? 'partner' : 'customer';

  const reset = () => { setCustomer(null); setDraft([]); setWho(noWho); setTill(noTill); setBanks({ Transfer: '', POS: '' }); setNotes(noNotes); setSale({ payments: [], change: 0 }); setDialog(''); setDone(null); };
  const add = ({ item, qty, price }) => {
    setTold('');
    if (!ready) { fail(`Choose a ${noun} first.`); return false; }
    const line = { product: item.product._id, branch: item.branch._id, qty, price };
    if (K.cart) return save(async () => { cache.setQueryData(cartKey, await api('/cart', { method: 'POST', body: { ...target, ...line } })); });
    if (!qty || !price) { fail('Enter a quantity and a price above zero.'); return false; }
    if (draft.some((l) => l._id === item._id)) { fail('This product is already on the list.'); return false; }
    setDraft([...draft, { _id: item._id, product: item.product, branch: item.branch, qty, price }]);
    return true;
  };
  const remove = (l) => (K.cart ? save(() => api(`/cart/${l._id}`, { method: 'DELETE' })) : setDraft(draft.filter((x) => x !== l)));
  const clear = async () => { if (K.cart) await save(() => api(`/cart${query(target)}`, { method: 'DELETE' })); else setDraft([]); setDialog(''); };

  const review = (next) => {
    const needsName = K.cart && !notes.receivedBy.trim();
    if (needsName) { fail('Enter who received the goods.'); return; }
    if (kind === 'estimate' && !who.customerName.trim()) { fail('Enter the customer name.'); return; }
    setSale(next);
    setDialog('preview');
  };
  const multiple = () => { if (notes.receivedBy.trim()) setDialog('pay'); else fail('Enter who received the goods.'); };
  const payCash = () => { const amount = total - Math.min(credit, total); review({ payments: amount ? [{ method: 'Cash', bank: '', amount }] : [], change: 0 }); };
  const confirm = async () => {
    const body = { ...target, ...notes, payments: sale.payments, ...(!K.account && { customerName: who.customerName, customerPhone: who.customerPhone }), ...(!K.cart && { lines: draft.map((l) => ({ product: l.product._id, branch: l.branch._id, qty: l.qty, price: l.price })) }) };
    const invoice = await save(() => api('/invoices', { method: 'POST', body }));
    if (invoice) { setDialog(''); setDone(invoice); }
  };
  const openDraft = (d) => { setDialog(''); setTold(''); if (d.kind === kind) setCustomer(d.customer); else navigate(KINDS[d.kind].path, { state: { customer: d.customer } }); };

  const paid = Object.values(till).reduce((sum, v) => sum + readMoney(v), 0);
  const left = total - paid;
  const tillPayments = Object.entries(till).map(([method, v]) => ({ method, bank: banks[method] ?? '', amount: readMoney(v) })).filter((p) => p.amount);
  const tally = !total ? '' : left > 0 ? 'is-short' : left < 0 ? 'is-over' : 'is-balanced';

  return (
    <Page className="is-pos" area={K.area} title={K.title} intro={K.intro} actions={<>
      <button type="button" className={`drafts-btn ${drafts.length ? 'has-drafts' : ''}`} onClick={() => setDialog('drafts')}><Icon name="file-text-o" /> Draft invoices <b>{drafts.length}</b></button>
      <div className="head-branch"><Field label="Branch" as="select" disabled value="1"><option value="1">{user.branch.name}</option></Field></div></>}>
      <div className="pos">
        <Card>
          {(kind === 'regular' || kind === 'walkin') && can('sales.create') && can('sales.walkin') && <div className="seg" role="group" aria-label="Kind of customer">{['regular', 'walkin'].map((k) => <button type="button" key={k} aria-pressed={k === kind} onClick={() => k !== kind && navigate(KINDS[k].path)}>{k === 'regular' ? <><Icon name="user" /> Regular customer</> : <><Icon name="shopping-bag" /> Walk-in</>}</button>)}</div>}
          {K.account
            ? <><CustomerPicker type={K.account} hint={`Search ${noun} by name, phone or ID...`} value={customer} onPick={(c) => { setTold(''); setCustomer(c); }} />
              {customer && <div className="acct"><div><span>Account balance</span><strong className={customer.balance < 0 ? 'is-neg' : ''}><Balance value={customer.balance} /></strong></div><div><span>Phone</span><strong>{customer.phone || '-'}</strong></div><div><span>{noun} ID</span><strong>{customer.code}</strong></div></div>}</>
            : kind === 'estimate' ? <CustomerPicker hint="Search customer by name, phone or ID..." value={who.customerName ? { name: who.customerName } : null} onText={(customerName) => setWho({ customerName, customerPhone: '' })} onPick={(c) => setWho({ customerName: c.name, customerPhone: c.phone })} />
            : <div className="walk-name"><Field label="Customer" maxLength={100} placeholder="Walk-in customer, or type the name" hint="Leave empty to sell as Walk-in customer, or type the customer's name." value={who.customerName} onChange={(e) => setWho({ ...who, customerName: e.target.value })} /><Icon name="search" /></div>}
          <AddItem onAdd={add} busy={busy} />
        </Card>

        <Card>
          <div className="items-head"><h2>{kind === 'estimate' ? 'Estimate items' : 'Invoice items'}</h2>{lines.length > 0 && <span className="links">{K.cart && K.account && <button type="button" className="link" onClick={() => { setCustomer(null); setNotes(noNotes); setTold(`The sale for ${customer.name} is saved. Find it under Draft invoices.`); }}>Save as draft</button>}<button type="button" className="link is-danger" onClick={() => setDialog('clear')}>Clear items</button></span>}</div>
          {told && <p className="pos-note" role="status">{told}</p>}
          <Lines lines={lines} extra={[{ key: 'Remove', label: '', render: (l) => <button type="button" className="icon-btn is-danger" aria-label={`Remove ${stockName(l)}`} disabled={busy} onClick={() => remove(l)}><Icon name="times" /></button> }]} />
          <div className="pos-total"><span>Total</span><strong>{naira(total)}</strong></div>

          {kind === 'walkin' && <div className="till"><h3>Payment</h3><p className="till-note"><Icon name="info-circle" /> <span>Enter how the customer paid. Cash, transfer and POS together must equal the total; leave a method empty if it was not used.</span></p>
            <div className="till-grid">{Object.keys(till).map((m) => <MoneyBox key={m} label={m} value={till[m]} onChange={(v) => setTill({ ...till, [m]: v })} />)}</div>
            <div className="till-grid">{['Transfer', 'POS'].filter((m) => till[m]).map((m) => <div className="till-bank" key={m}><Field label={`${m} bank`} as="select" value={banks[m]} onChange={(e) => setBanks({ ...banks, [m]: e.target.value })}><option value="">Not given</option>{BANKS.map((b) => <option key={b}>{b}</option>)}</Field></div>)}</div>
            <div className="quick"><span>Quick fill</span>{Object.keys(till).map((m) => <button type="button" key={m} onClick={() => setTill({ ...noTill, [m]: fromKobo(total) })}>All {m === 'POS' ? m : m.toLowerCase()}</button>)}</div>
            <div className={`tally ${tally}`} aria-live="polite"><div><span>Payments entered</span><strong>{naira(paid)}</strong></div><div><span>{left < 0 ? 'Too much by' : 'Balance to collect'}</span><strong>{naira(Math.abs(left))}</strong></div></div>
          </div>}
          {(K.cart || K.received) && <Field label="Received by" required={Boolean(K.cart)} maxLength={120} placeholder="Name of the person who received the goods, self for owner" value={notes.receivedBy} onChange={(e) => setNotes({ ...notes, receivedBy: e.target.value })} />}
          

          {K.account && K.cart && <><div className="sale-btns">
            <Button disabled={!lines.length || busy} onClick={() => review({ payments: [], change: 0 })}><Icon name="book" size={18} /> Credit Sale</Button>
            <Button tone="plain" disabled={!lines.length || busy} onClick={payCash}><Icon name="money" size={18} /> Cash</Button>
            <Button tone="plain" disabled={!lines.length || busy} onClick={multiple}><Icon name="list" size={18} /> Multiple Pay</Button></div>
            <p className="pos-note"><Icon name="info-circle" /> <b>Credit Sale</b> charges the invoice to the {noun}'s account. <b>Cash</b> and <b>Multiple Pay</b> also record what is paid now (as Add Payment does), so only the rest stays on the account.</p></>}
          {kind === 'walkin' && <><div className="sale-btns is-one"><Button disabled={!lines.length || left !== 0 || busy} onClick={() => review({ payments: tillPayments, change: 0 })}><Icon name="shopping-cart" size={20} /> Checkout</Button></div><p className="pos-note"><Icon name="info-circle" /> Checkout opens when the payments add up to the total.</p></>}
          {K.button && <><div className="sale-btns"><Button disabled={!lines.length || !ready || busy} onClick={() => review({ payments: [], change: 0 })}><Icon name={K.icon} size={18} /> {K.button}</Button></div><p className="pos-note"><Icon name="info-circle" /> {K.note}</p></>}
        </Card>
      </div>

      {dialog === 'pay' && <MultiplePay total={total} count={lines.length} credit={credit} notes={notes} setNotes={setNotes} onClose={() => setDialog('')} onConfirm={review} />}
      {dialog === 'preview' && <Preview kind={kind} party={party} customer={customer} lines={lines} total={total} sale={sale} notes={notes} busy={busy} onBack={() => setDialog('')} onConfirm={confirm} />}
      {dialog === 'drafts' && <Drafts drafts={drafts} busy={busy} onOpen={openDraft} onDiscard={(d) => save(() => api(`/cart${query({ kind: d.kind, customerId: d.customer?._id })}`, { method: 'DELETE' }))} onClose={() => setDialog('')} />}
      {dialog === 'clear' && <Ask title="Clear all items?" onClose={() => setDialog('')} actions={<><Button tone="plain" onClick={() => setDialog('')}>Keep them</Button><Button tone="danger" busy={busy} onClick={clear}>Clear items</Button></>}>Every product on this list will be removed{K.cart && ' and freed for other staff'}.</Ask>}
      {done && <Done invoice={done} kind={kind} change={sale.change} onClose={reset} />}
      {error && <Ask tone="error" title="Please check" onClose={() => fail('')} actions={<Button onClick={() => fail('')}>OK</Button>}>{error}</Ask>}
    </Page>
  );
}
