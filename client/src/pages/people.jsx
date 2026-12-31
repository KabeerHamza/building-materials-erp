import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Alert, Badge, Balance, Button, Card, Dialog, Field, ListTable, MoneyField, Page, readMoney, SearchBox, Table, Two, useBranches, useList, useSave, useSearch } from '../components/ui.jsx';
import { api } from '../lib/api.js';
import { balanceText } from '../lib/format.js';

const useForm = (start) => {
  const [f, setF] = useState(start);
  const bind = (key) => ({ value: f[key] ?? '', onChange: (e) => setF((old) => ({ ...old, [key]: e.target.value })) });
  return { f, setF, bind };
};
const Status = ({ value, onChange, on = 'Active', off = 'Suspended', label = 'Status' }) => <Field label={label} as="select" value={value ? 'yes' : 'no'} onChange={(e) => onChange(e.target.value === 'yes')}><option value="yes">{on}</option><option value="no">{off}</option></Field>;
const PersonFields = ({ bind }) => <><Field label="Full name" required minLength={2} maxLength={120} {...bind('name')} /><Field label="Phone" maxLength={30} {...bind('phone')} />
  <Field label="Gender" as="select" {...bind('gender')}><option value="">Not given</option><option>Female</option><option>Male</option><option>Business</option></Field><Field label="Address" maxLength={500} {...bind('address')} /></>;

export function AddCustomer({ type }) {
  const blank = { name: '', phone: '', gender: '', address: '' };
  const { f, setF, bind } = useForm(blank);
  const [opening, setOpening] = useState('');
  const [side, setSide] = useState('owes');
  const { busy, error, done, save } = useSave();
  const partner = type === 'partner';
  const submit = async (e) => {
    e.preventDefault();
    const amount = readMoney(opening);
    if (await save(() => api('/customers', { method: 'POST', body: { ...f, type, openingBalance: side === 'owes' ? -amount : amount } }), (c) => `${c.name} added as ${c.code}.`)) { setF(blank); setOpening(''); }
  };
  return (
    <Page area={partner ? 'Partner' : 'Customer'} title={partner ? 'Add Partner' : 'Add Customer'} intro="Opens an account that can be invoiced and paid into.">
      <Card className="narrow"><form className="form" onSubmit={submit}>
        <Alert>{error}</Alert><Alert kind="ok">{done}</Alert><PersonFields bind={bind} />
        <MoneyField label="Opening balance (₦)" value={opening} onChange={setOpening} /><Field label="Opening balance is" as="select" value={side} onChange={(e) => setSide(e.target.value)}><option value="owes">Money they owe us</option><option value="credit">Money we hold for them</option></Field>
        <div className="form-actions"><Button type="submit" busy={busy}>Add {partner ? 'partner' : 'customer'}</Button></div>
      </form></Card>
    </Page>
  );
}

function EditCustomer({ customer, onClose }) {
  const { f, setF, bind } = useForm(customer);
  const { busy, error, save } = useSave();
  const submit = async (e) => { e.preventDefault(); const { name, phone, gender, address, active } = f; if (await save(() => api(`/customers/${customer._id}`, { method: 'PUT', body: { name, phone, gender, address, active } }))) onClose(); };
  return <Dialog title={`Edit ${customer.name}`} intro={`Balance: ${balanceText(customer.balance)}. It changes only through invoices and payments.`} onClose={onClose}><form className="form" onSubmit={submit}><Alert>{error}</Alert><PersonFields bind={bind} /><Status value={f.active} off="Closed" onChange={(active) => setF({ ...f, active })} /><div className="form-actions"><Button tone="plain" onClick={onClose}>Close</Button><Button type="submit" busy={busy}>Save</Button></div></form></Dialog>;
}
export function CustomerList({ type }) {
  const { text, setText, q } = useSearch();
  const [owing, setOwing] = useState(false);
  const [editing, setEditing] = useState(null);
  const list = useList('/customers', { type, q, owing: owing ? 'true' : '' });
  const partner = type === 'partner';
  return (
    <Page area={partner ? 'Partner' : 'Customer'} title={partner ? 'List Partners' : 'List Customers'}>
      <Card><div className="toolbar"><SearchBox value={text} onChange={setText} placeholder="Name, phone or code" /><button type="button" className="chip" aria-pressed={owing} onClick={() => setOwing(!owing)}>Owing only</button></div>
        <ListTable list={list} empty="No accounts match." columns={[
          { label: 'Name', render: (c) => <Two top={c.name} sub={c.code} /> }, { label: 'Phone', render: (c) => c.phone || '-' }, { label: 'Address', render: (c) => c.address || '-' }, { label: 'Balance', num: true, render: (c) => <Balance value={c.balance} /> },
          { label: 'Status', render: (c) => <Badge tone={c.active ? 'ok' : 'off'}>{c.active ? 'Active' : 'Closed'}</Badge> }, { key: 'Edit', label: '', render: (c) => <button type="button" className="link" onClick={() => setEditing(c)}>Edit</button> },
        ]} /></Card>
      {editing && <EditCustomer customer={editing} onClose={() => setEditing(null)} />}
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
    <Dialog title={staff ? `Edit ${staff.name}` : 'Add staff'} onClose={onClose}><form className="form" onSubmit={submit}><Alert>{error}</Alert>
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
  return <Dialog title={`New password for ${staff.name}`} onClose={onClose}><form className="form" onSubmit={submit}><Alert>{error}</Alert><Field wide label="New password" name="password" type="password" autoComplete="new-password" required minLength={8} hint="At least 8 characters" /><div className="form-actions"><Button tone="plain" onClick={onClose}>Close</Button><Button type="submit" busy={busy}>Set password</Button></div></form></Dialog>;
}
export function StaffList() {
  const { text, setText, q } = useSearch();
  const [open, setOpen] = useState(null);
  const list = useList('/staff', { q });
  return (
    <Page area="Staff" title="Staff" intro="Suspending someone signs them out at once." actions={<Button onClick={() => setOpen({ mode: 'edit' })}>Add staff</Button>}>
      <Card><div className="toolbar"><SearchBox value={text} onChange={setText} placeholder="Name, username or code" /></div>
        <ListTable list={list} columns={[
          { label: 'Name', render: (s) => <Two top={s.name} sub={`${s.code} · ${s.username}`} /> }, { label: 'Role', render: (s) => s.role?.name }, { label: 'Branch', render: (s) => s.branch?.name }, { label: 'Phone', render: (s) => s.phone || '-' },
          { label: 'Status', render: (s) => <Badge tone={s.active ? 'ok' : 'off'}>{s.active ? 'Active' : 'Suspended'}</Badge> },
          { key: 'Actions', label: '', render: (s) => <span className="links"><button type="button" className="link" onClick={() => setOpen({ mode: 'edit', staff: s })}>Edit</button><button type="button" className="link" onClick={() => setOpen({ mode: 'reset', staff: s })}>Reset password</button></span> },
        ]} /></Card>
      {open?.mode === 'edit' && <StaffDialog staff={open.staff} onClose={() => setOpen(null)} />}
      {open?.mode === 'reset' && <ResetDialog staff={open.staff} onClose={() => setOpen(null)} />}
    </Page>
  );
}

function RoleDialog({ role, permissions, onClose }) {
  const [name, setName] = useState(role?.name ?? '');
  const [isAdmin, setAdmin] = useState(role?.isAdmin ?? false);
  const [keys, setKeys] = useState(() => new Set(role?.permissions));
  const { busy, error, save } = useSave();
  const flip = (list, on) => setKeys((old) => { const next = new Set(old); list.forEach((k) => (on ? next.add(k) : next.delete(k))); return next; });
  const submit = async (e) => { e.preventDefault(); if (await save(() => api(role ? `/roles/${role._id}` : '/roles', { method: role ? 'PUT' : 'POST', body: { name, isAdmin, permissions: [...keys] } }))) onClose(); };
  return (
    <Dialog wide title={role ? `Edit ${role.name}` : 'Add role'} intro="Ticked pages appear in the menu. The server checks the same list." onClose={onClose}><form className="form" onSubmit={submit}><Alert>{error}</Alert>
      <Field label="Role name" required minLength={2} maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
      <label className="check is-box"><input type="checkbox" checked={isAdmin} onChange={(e) => setAdmin(e.target.checked)} /> Administrator: every branch, and may edit, cancel and reverse</label>
      <div className="is-wide perms">{Object.entries(Object.groupBy(permissions, (p) => p.category)).map(([category, items]) => {
        const all = items.every((p) => keys.has(p.key));
        return <fieldset key={category}><legend><label className="check"><input type="checkbox" checked={all} onChange={() => flip(items.map((p) => p.key), !all)} /> {category}</label></legend>{items.map((p) => <label className="check" key={p.key}><input type="checkbox" checked={keys.has(p.key)} onChange={(e) => flip([p.key], e.target.checked)} /> {p.label}</label>)}</fieldset>;
      })}</div>
      <div className="form-actions"><Button tone="plain" onClick={onClose}>Close</Button><Button type="submit" busy={busy}>Save role</Button></div></form></Dialog>
  );
}
export function Roles() {
  const { data, error } = useQuery({ queryKey: ['/roles'], queryFn: () => api('/roles') });
  const [open, setOpen] = useState(null);
  return (
    <Page area="Staff" title="Roles & Access" actions={<Button onClick={() => setOpen({})}>Add role</Button>}>
      <Alert>{error?.message}</Alert>
      <Card><Table rows={data?.roles ?? []} columns={[
        { label: 'Role', render: (r) => <b>{r.name}</b> }, { label: 'Access', render: (r) => (r.isSuper ? 'Everything' : `${r.permissions.length} of ${data.permissions.length} pages`) }, { label: 'Administrator', render: (r) => (r.isAdmin ? <Badge>Yes</Badge> : 'No') },
        { key: 'Edit', label: '', render: (r) => !r.isSuper && <button type="button" className="link" onClick={() => setOpen({ role: r })}>Edit</button> },
      ]} /></Card>
      {open && data && <RoleDialog role={open.role} permissions={data.permissions} onClose={() => setOpen(null)} />}
    </Page>
  );
}

function BranchDialog({ branch, onClose }) {
  const { f, setF, bind } = useForm(branch ?? { name: '', head: '', state: '', address: '', open: true });
  const { busy, error, save } = useSave();
  const submit = async (e) => { e.preventDefault(); const { name, head, state, address, open } = f; if (await save(() => api(branch ? `/branches/${branch._id}` : '/branches', { method: branch ? 'PUT' : 'POST', body: { name, head, state, address, open } }))) onClose(); };
  return <Dialog title={branch ? `Edit ${branch.name}` : 'Add branch'} onClose={onClose}><form className="form" onSubmit={submit}><Alert>{error}</Alert><Field label="Branch name" required minLength={2} maxLength={120} {...bind('name')} /><Field label="Branch head" maxLength={120} {...bind('head')} /><Field label="State" maxLength={60} {...bind('state')} /><Field label="Address" maxLength={500} {...bind('address')} /><Status value={f.open} on="Open" off="Closed (staff cannot sign in)" onChange={(open) => setF({ ...f, open })} /><div className="form-actions"><Button tone="plain" onClick={onClose}>Close</Button><Button type="submit" busy={busy}>Save</Button></div></form></Dialog>;
}
export function Branches() {
  const [open, setOpen] = useState(null);
  return (
    <Page area="Settings" title="Branches" actions={<Button onClick={() => setOpen({})}>Add branch</Button>}>
      <Card><Table rows={useBranches()} columns={[
        { label: 'Branch', render: (b) => <Two top={b.name} sub={b.state} /> }, { label: 'Head', render: (b) => b.head || '-' }, { label: 'Address', render: (b) => b.address || '-' }, { label: 'Status', render: (b) => <Badge tone={b.open ? 'ok' : 'off'}>{b.open ? 'Open' : 'Closed'}</Badge> },
        { key: 'Edit', label: '', render: (b) => <button type="button" className="link" onClick={() => setOpen({ branch: b })}>Edit</button> },
      ]} /></Card>
      {open && <BranchDialog branch={open.branch} onClose={() => setOpen(null)} />}
    </Page>
  );
}
