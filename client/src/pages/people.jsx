import { useQuery } from '@tanstack/react-query';
import { KeyRound, Pencil, Plus, UserPlus } from 'lucide-react';
import { useState } from 'react';
import { Alert, Badge, Balance, Button, Dialog, Field, ListTable, MoneyBox, Page, readMoney, Register, Saved, Stats, Table, useBranches, useList, useSave, useSearch, Who } from '../components/ui.jsx';
import { api } from '../lib/api.js';
import { balanceText, naira, num } from '../lib/format.js';
import { useCan } from '../lib/session.jsx';

const NOUN = { regular: 'customer', partner: 'partner' };

const useForm = (start) => {
  const [f, setF] = useState(start);
  const bind = (key) => ({ value: f[key] ?? '', onChange: (e) => setF((old) => ({ ...old, [key]: e.target.value })) });
  return { f, setF, bind };
};
const Status = ({ value, onChange, on = 'Active', off = 'Suspended', label = 'Status' }) => <Field label={label} as="select" value={value ? 'yes' : 'no'} onChange={(e) => onChange(e.target.value === 'yes')}><option value="yes">{on}</option><option value="no">{off}</option></Field>;
const PersonFields = ({ bind }) => <><Field label="Full name" required minLength={2} maxLength={120} {...bind('name')} /><Field label="Phone" maxLength={30} {...bind('phone')} />
  <Field label="Gender" as="select" {...bind('gender')}><option value="">Not given</option><option>Female</option><option>Male</option><option>Business</option></Field><Field label="Address" maxLength={500} {...bind('address')} /></>;

function AddCustomer({ type, onClose }) {
  const { f, bind } = useForm({ name: '', phone: '', gender: '', address: '' });
  const [opening, setOpening] = useState('');
  const [side, setSide] = useState('negative');
  const { busy, error, save } = useSave();
  const noun = NOUN[type];
  const submit = async (e) => {
    e.preventDefault();
    const amount = readMoney(opening);
    const added = await save(() => api('/customers', { method: 'POST', body: { ...f, type, openingBalance: side === 'negative' ? -amount : amount } }));
    if (added) onClose(added);
  };
  return (
    <Dialog area={`New ${noun}`} title={`Add ${noun}`} intro="Opens an account that can be invoiced and paid into." onClose={() => onClose()}>
      <form className="form" onSubmit={submit}>
        <Alert>{error}</Alert><PersonFields bind={bind} />
        <Field label="Opening balance is" as="select" value={side} onChange={(e) => setSide(e.target.value)}><option value="negative">Negative: they owe us</option><option value="positive">Positive: we hold it for them</option></Field>
        <MoneyBox label="Opening balance" value={opening} onChange={setOpening} />
        <div className="form-actions"><Button tone="plain" onClick={() => onClose()}>Cancel</Button><Button type="submit" busy={busy}>Add {noun}</Button></div>
      </form>
    </Dialog>
  );
}

function EditCustomer({ customer, onClose }) {
  const { f, setF, bind } = useForm(customer);
  const { busy, error, save } = useSave();
  const submit = async (e) => { e.preventDefault(); const { name, phone, gender, address, active } = f; if (await save(() => api(`/customers/${customer._id}`, { method: 'PUT', body: { name, phone, gender, address, active } }))) onClose(); };
  return <Dialog area="Account" title={`Edit ${customer.name}`} intro={`Balance: ${balanceText(customer.balance)}. It changes only through invoices and payments.`} onClose={onClose}><form className="form" onSubmit={submit}><Alert>{error}</Alert><PersonFields bind={bind} /><Status value={f.active} off="Closed" onChange={(active) => setF({ ...f, active })} /><div className="form-actions"><Button tone="plain" onClick={onClose}>Close</Button><Button type="submit" busy={busy}>Save</Button></div></form></Dialog>;
}
/** Add Customer, List Customers, Add Partner and List Partners are one register. */
export function CustomerRegister({ type, title }) {
  const can = useCan();
  const search = useSearch();
  const [tab, setTab] = useState('');
  const [open, setOpen] = useState(null);
  const [added, setAdded] = useState(null);
  const noun = NOUN[type];
  const key = type === 'partner' ? 'partner' : 'customer';
  const list = useList('/customers', { type, q: search.q, balance: tab });
  const { data: sum } = useQuery({ queryKey: ['/customers/summary', type], queryFn: () => api(`/customers/summary?type=${type}`) });
  const { negative, positive } = sum ?? { negative: {}, positive: {} };
  const all = (negative.count ?? 0) + (positive.count ?? 0);
  return (
    <Page area={`${noun}s / Register`} title={title} intro={`Every ${noun} account with its running balance. Balances change only through invoices, payments and expenses.`}
      actions={can(`${key}.create`) && <Button onClick={() => setOpen({ add: true })}><UserPlus size={18} /> Add {noun}</Button>}>
      <Stats items={[[type === 'partner' ? 'Partners' : 'Customers', num(all), 'Accounts on the register'], ['Negative balance', naira(negative.total), `${num(negative.count)} owe us money`], ['Positive balance', naira(positive.total), 'Money we hold for them'], ['Grand total', naira((negative.total ?? 0) + (positive.total ?? 0)), 'All balances together', true]]} />
      {added && <Saved title={`${added.name} has been added`} onClose={() => setAdded(null)}>Account number {added.code}</Saved>}
      <Register tab={tab} onTab={setTab} tabs={[['', `All ${noun}s`, all], ['positive', 'Positive', positive.count], ['negative', 'Negative', negative.count]]} search={search} placeholder="Search name, phone, code...">
        <ListTable list={list} empty="No accounts match." rowClass={(c) => (c._id === added?._id ? 'is-new' : '')} columns={[
          { label: 'Name', sort: 'name', render: (c) => <Who name={c.name} sub={c.code} /> }, { label: 'Phone', sort: 'phone', render: (c) => c.phone || '-' }, { label: 'Address', render: (c) => c.address || '-' }, { label: 'Balance', sort: 'balance', num: true, render: (c) => <b><Balance value={c.balance} /></b> },
          { label: 'Status', render: (c) => <Badge tone={c.active ? 'ok' : 'off'}>{c.active ? 'Active' : 'Closed'}</Badge> }, ...(can(`${key}.list`) ? [{ key: 'Edit', label: '', render: (c) => <button type="button" className="pill-link btn-row" onClick={() => setOpen({ edit: c })}><Pencil size={14} /> Edit</button> }] : []),
        ]} />
      </Register>
      {open?.add && <AddCustomer type={type} onClose={(c) => { setOpen(null); if (c) setAdded(c); }} />}
      {open?.edit && <EditCustomer customer={open.edit} onClose={() => setOpen(null)} />}
    </Page>
  );
}

function StaffDialog({ staff, onClose }) {
  const branches = useBranches();
  const { data } = useQuery({ queryKey: ['/roles'], queryFn: () => api('/roles') });
  const { f, setF, bind } = useForm(staff ? { ...staff, role: staff.role?._id, branch: staff.branch?._id } : { name: '', username: '', phone: '', address: '', sex: '', role: '', branch: '', password: '', active: true });
  const { busy, error, save } = useSave();
  const submit = async (e) => {
    e.preventDefault();
    const { name, username, phone, address, sex, role, branch, active, password } = f;
    const body = { name, username, phone, address, sex, role, branch, ...(staff ? { active } : { password }) };
    if (await save(() => api(staff ? `/staff/${staff._id}` : '/staff', { method: staff ? 'PUT' : 'POST', body }))) onClose();
  };
  return (
    <Dialog area={staff ? 'Staff' : 'New staff'} title={staff ? `Edit ${staff.name}` : 'Add staff'} onClose={onClose}><form className="form" onSubmit={submit}><Alert>{error}</Alert>
      <Field label="Full name" required minLength={2} maxLength={120} {...bind('name')} /><Field label="Username" required minLength={3} maxLength={40} autoComplete="off" {...bind('username')} />
      <Field label="Role" as="select" required {...bind('role')}><option value="">Choose a role</option>{data?.roles.map((r) => <option key={r._id} value={r._id}>{r.name}</option>)}</Field>
      <Field label="Branch" as="select" required {...bind('branch')}><option value="">Choose a branch</option>{branches.map((b) => <option key={b._id} value={b._id}>{b.name}</option>)}</Field>
      <Field label="Phone" maxLength={30} {...bind('phone')} /><Field label="Address" maxLength={500} {...bind('address')} />
      {staff ? <Status value={f.active} onChange={(active) => setF({ ...f, active })} /> : <Field label="First password" type="password" autoComplete="new-password" required minLength={8} hint="At least 8 characters" {...bind('password')} />}
      <div className="form-actions"><Button tone="plain" onClick={onClose}>Close</Button><Button type="submit" busy={busy}>Save</Button></div></form></Dialog>
  );
}
function ResetDialog({ staff, onClose }) {
  const { busy, error, save } = useSave();
  const submit = async (e) => { e.preventDefault(); const { password } = Object.fromEntries(new FormData(e.target)); if (await save(() => api(`/staff/${staff._id}/password`, { method: 'POST', body: { password } }))) onClose(); };
  return <Dialog area="Staff" title={`New password for ${staff.name}`} onClose={onClose}><form className="form" onSubmit={submit}><Alert>{error}</Alert><Field wide label="New password" name="password" type="password" autoComplete="new-password" required minLength={8} hint="At least 8 characters" /><div className="form-actions"><Button tone="plain" onClick={onClose}>Close</Button><Button type="submit" busy={busy}>Set password</Button></div></form></Dialog>;
}
export function StaffList() {
  const search = useSearch();
  const [tab, setTab] = useState('');
  const [role, setRole] = useState('');
  const [open, setOpen] = useState(null);
  const list = useList('/staff', { q: search.q, active: tab, role });
  const { data } = useQuery({ queryKey: ['/roles'], queryFn: () => api('/roles') });
  const counts = list.data?.counts ?? {};
  return (
    <Page area="Staff / Register" title="Staff" intro="Everyone who can sign in, with their role and branch. Suspending someone signs them out at once." actions={<Button onClick={() => setOpen({ mode: 'edit' })}><UserPlus size={18} /> Add staff</Button>}>
      <Stats items={[['Staff', num(counts.all), 'On the register'], ['Active', num(counts.active), 'Can sign in'], ['Suspended', num(counts.suspended), 'Cannot sign in'], ['Administrators', num(counts.admin), 'May edit, cancel and reverse', true]]} />
      <Register tab={tab} onTab={setTab} tabs={[['', 'All staff', counts.all], ['yes', 'Active', counts.active], ['no', 'Suspended', counts.suspended]]} search={search} placeholder="Search name, username, code..."
        filters={<select aria-label="Role" value={role} onChange={(e) => setRole(e.target.value)}><option value="">Any role</option>{data?.roles.map((r) => <option key={r._id} value={r._id}>{r.name}</option>)}</select>}>
        <ListTable list={list} empty="No staff match." columns={[
          { label: 'Name', sort: 'name', render: (s) => <Who name={s.name} sub={`${s.code} · ${s.username}`} /> }, { label: 'Role', render: (s) => s.role?.name }, { label: 'Branch', render: (s) => s.branch?.name }, { label: 'Phone', sort: 'phone', render: (s) => s.phone || '-' },
          { label: 'Status', render: (s) => <Badge tone={s.active ? 'ok' : 'off'}>{s.active ? 'Active' : 'Suspended'}</Badge> },
          { key: 'Actions', label: '', render: (s) => <span className="links is-tight"><button type="button" className="pill-link btn-row" onClick={() => setOpen({ mode: 'edit', staff: s })}><Pencil size={14} /> Edit</button><button type="button" className="pill-link btn-row" onClick={() => setOpen({ mode: 'reset', staff: s })}><KeyRound size={14} /> Reset password</button></span> },
        ]} />
      </Register>
      {open?.mode === 'edit' && <StaffDialog staff={open.staff} onClose={() => setOpen(null)} />}
      {open?.mode === 'reset' && <ResetDialog staff={open.staff} onClose={() => setOpen(null)} />}
    </Page>
  );
}

function BranchDialog({ branch, onClose }) {
  const { f, setF, bind } = useForm(branch ?? { name: '', head: '', state: '', address: '', open: true });
  const { busy, error, save } = useSave();
  const submit = async (e) => { e.preventDefault(); const { name, head, state, address, open } = f; if (await save(() => api(branch ? `/branches/${branch._id}` : '/branches', { method: branch ? 'PUT' : 'POST', body: { name, head, state, address, open } }))) onClose(); };
  return <Dialog area={branch ? 'Branch' : 'New branch'} title={branch ? `Edit ${branch.name}` : 'Add branch'} onClose={onClose}><form className="form" onSubmit={submit}><Alert>{error}</Alert><Field label="Branch name" required minLength={2} maxLength={120} {...bind('name')} /><Field label="Branch head" maxLength={120} {...bind('head')} /><Field label="State" maxLength={60} {...bind('state')} /><Field label="Address" maxLength={500} {...bind('address')} /><Status value={f.open} on="Open" off="Closed (staff cannot sign in)" onChange={(open) => setF({ ...f, open })} /><div className="form-actions"><Button tone="plain" onClick={onClose}>Close</Button><Button type="submit" busy={busy}>Save</Button></div></form></Dialog>;
}
export function Branches() {
  const branches = useBranches();
  const search = useSearch();
  const [tab, setTab] = useState('all');
  const [open, setOpen] = useState(null);
  const shut = branches.filter((b) => !b.open).length;
  const rows = branches.filter((b) => (tab === 'all' || b.open === (tab === 'open')) && `${b.name} ${b.state} ${b.head} ${b.address}`.toLowerCase().includes(search.q.toLowerCase()));
  return (
    <Page area="Settings / Branches" title="Branches" intro="Every store and sales point. Staff of a closed branch cannot sign in." actions={<Button onClick={() => setOpen({})}><Plus size={18} /> Add branch</Button>}>
      <Stats items={[['Branches', num(branches.length), 'On the register'], ['Open', num(branches.length - shut), 'Trading now'], ['Closed', num(shut), 'Not trading'], ['States covered', num(new Set(branches.map((b) => b.state).filter(Boolean)).size), 'Where the branches are', true]]} />
      <Register tab={tab} onTab={setTab} tabs={[['all', 'All branches', branches.length], ['open', 'Open', branches.length - shut], ['closed', 'Closed', shut]]} search={search} placeholder="Search name, state, head...">
        <Table rows={rows} empty="No branches match." columns={[
          { label: 'Branch', render: (b) => <Who name={b.name} sub={b.state} /> }, { label: 'Head', render: (b) => b.head || '-' }, { label: 'Address', render: (b) => b.address || '-' }, { label: 'Status', render: (b) => <Badge tone={b.open ? 'ok' : 'off'}>{b.open ? 'Open' : 'Closed'}</Badge> },
          { key: 'Edit', label: '', render: (b) => <button type="button" className="pill-link btn-row" onClick={() => setOpen({ branch: b })}><Pencil size={14} /> Edit</button> },
        ]} />
      </Register>
      {open && <BranchDialog branch={open.branch} onClose={() => setOpen(null)} />}
    </Page>
  );
}
