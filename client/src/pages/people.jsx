import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Icon } from '../components/icon.jsx';
import { Act, Alert, Ask, Badge, Balance, Button, ClearButton, Dialog, Field, ListTable, LocalTable, MoneyBox, Page, readMoney, Register, Saved, Stats, Two, useBranches, useList, useSave, useSearch, Who } from '../components/ui.jsx';
import { api } from '../lib/api.js';
import { count, dmy, naira, num } from '../lib/format.js';
import { useCan } from '../lib/session.jsx';

const useForm = (start) => {
  const [f, setF] = useState(start);
  const bind = (key) => ({ value: f[key] ?? '', onChange: (e) => setF((old) => ({ ...old, [key]: e.target.value })) });
  return { f, setF, bind };
};
const Status = ({ value, onChange, on = 'Active', off = 'Suspended', label = 'Status' }) => <Field label={label} as="select" value={value ? 'yes' : 'no'} onChange={(e) => onChange(e.target.value === 'yes')}><option value="yes">{on}</option><option value="no">{off}</option></Field>;
const capital = (word) => word[0].toUpperCase() + word.slice(1);

/* ---------- Customers and partners ---------- */
const PersonFields = ({ bind, noun }) => <><Field wide label={`${noun} names`} placeholder="Full name or business name" required minLength={2} maxLength={120} {...bind('name')} />
  <Field label="Gender" as="select" {...bind('gender')}><option value="" /><option>Female</option><option>Male</option><option>Business</option></Field><Field label="Mobile no" placeholder="080..." maxLength={30} {...bind('phone')} />
  <Field wide label="Address" placeholder="Street and town" maxLength={500} {...bind('address')} /></>;

const NOBODY = { name: '', phone: '', gender: '', address: '' };
function AddCustomer({ type, noun, next, onClose }) {
  const { f, setF, bind } = useForm(NOBODY);
  const [opening, setOpening] = useState('');
  const [side, setSide] = useState('positive');
  const { busy, error, save } = useSave();
  const submit = async (e) => {
    e.preventDefault();
    const amount = readMoney(opening);
    const added = await save(() => api('/customers', { method: 'POST', body: { ...f, type, openingBalance: side === 'negative' ? -amount : amount } }));
    if (added) onClose(added);
  };
  return (
    <Dialog area={`New account${next ? ` · ${next}` : ''}`} title={`Add ${noun}`} intro={`The ${noun} ID is assigned automatically.`} onClose={() => onClose()}>
      <form className="form" onSubmit={submit}>
        <Alert>{error}</Alert><PersonFields bind={bind} noun={noun} />
        <MoneyBox label="Opening balance" value={opening} onChange={setOpening} />
        <Field label="Prefix" as="select" value={side} onChange={(e) => setSide(e.target.value)}><option value="positive">Positive (in credit)</option><option value="negative">Negative (owing)</option></Field>
        <div className="form-actions"><ClearButton onClick={() => { setF(NOBODY); setOpening(''); setSide('positive'); }} /><Button type="submit" busy={busy}><Icon name="plus" /> Add {noun}</Button></div>
      </form>
    </Dialog>
  );
}
function EditCustomer({ customer, noun, onClose }) {
  const { f, setF, bind } = useForm(customer);
  const { busy, error, save } = useSave();
  const submit = async (e) => { e.preventDefault(); const { name, phone, gender, address, active } = f; if (await save(() => api(`/customers/${customer._id}`, { method: 'PUT', body: { name, phone, gender, address, active } }))) onClose(); };
  return (
    <Dialog area={`Edit profile · ${customer.code}`} title={customer.name} intro={<>Balance <Balance value={customer.balance} />. It changes only through invoices and payments.</>} onClose={onClose}>
      <form className="form" onSubmit={submit}><Alert>{error}</Alert><PersonFields bind={bind} noun={noun} /><Status value={f.active} off="Closed" onChange={(active) => setF({ ...f, active })} />
        <div className="form-actions"><Button tone="plain" onClick={onClose}>Close</Button><Button type="submit" busy={busy}><Icon name="check" /> Save changes</Button></div></form>
    </Dialog>
  );
}
/** Add Customer, List Customers, Add Partner and List Partners are one register. Accounts are opened on the Add pages and edited on all of them. */
export function CustomerRegister({ type, add }) {
  const can = useCan();
  const search = useSearch();
  const [tab, setTab] = useState('');
  const [open, setOpen] = useState(null);
  const [added, setAdded] = useState(null);
  const noun = type === 'partner' ? 'partner' : 'customer';
  const list = useList('/customers', { type, q: search.q, balance: tab }, 'name');
  const { data: sum } = useQuery({ queryKey: ['/customers/summary', type], queryFn: () => api(`/customers/summary?type=${type}`) });
  const { negative, positive } = sum ?? { negative: { count: 0, total: 0 }, positive: { count: 0, total: 0 } };
  const all = negative.count + positive.count;
  return (
    <Page area={`${noun}s / ${add ? 'New account' : 'Accounts'}`} title={`${add ? 'Add' : 'List'} ${capital(noun)}${add ? '' : 's'}`}
      intro={add ? `Open a new ${noun} account. Existing ${noun}s are listed below.` : `${capital(noun)} accounts, contact details and balances. Search, sort, or edit a profile.`}
      actions={add && <Button onClick={() => setOpen({ add: true })}><Icon name="plus" /> Add {noun}</Button>}>
      <Stats items={[[`${capital(noun)}s`, num(all), `${num(sum?.opened)} opened this month`], ['Negative balance', naira(negative.total), `${count(negative.count, noun)} owing`], ['Positive balance', naira(positive.total), `${count(positive.count, noun)} in credit or settled`], ['Grand total', naira(negative.total + positive.total), 'All accounts combined', true]]} />
      {added && <Saved title={`${added.name} has been added`} onClose={() => setAdded(null)}>{capital(noun)} ID {added.code}</Saved>}
      <Register tab={tab} onTab={setTab} tabs={[['', `All ${noun}s`, all], ['positive', 'Positive balance', positive.count], ['negative', 'Negative balance', negative.count]]} search={search} placeholder="Search name, phone, address, ID...">
        <ListTable list={list} empty="No accounts match." rowClass={(c) => (c._id === added?._id ? 'is-new' : c.active ? '' : 'is-faded')} columns={[
          { label: capital(noun), sort: 'name', render: (c) => <Who name={c.name} sub={[c.code, c.gender, !c.active && 'Closed'].filter(Boolean).join(' · ')} /> }, { label: 'Phone', sort: 'phone', render: (c) => c.phone || '-' }, { label: 'Address', sort: 'address', render: (c) => c.address || '-' },
          { label: 'Opened', sort: 'createdAt', render: (c) => dmy(c.createdAt) }, { label: 'Balance', sort: 'balance', num: true, render: (c) => <b><Balance value={c.balance} /></b> },
          ...(can(`${noun}.list`) ? [{ key: 'Edit', label: '', render: (c) => <Act icon="pencil" onClick={() => setOpen({ edit: c })}>Edit</Act> }] : []),
        ]} />
      </Register>
      {open?.add && <AddCustomer type={type} noun={noun} next={sum?.next} onClose={(c) => { setOpen(null); if (c) setAdded(c); }} />}
      {open?.edit && <EditCustomer customer={open.edit} noun={noun} onClose={() => setOpen(null)} />}
    </Page>
  );
}

/* ---------- Staff ---------- */
const NEW_STAFF = { name: '', username: '', phone: '', address: '', sex: '', role: '', branch: '', password: '' };
function StaffDialog({ staff, next, onClose }) {
  const branches = useBranches();
  const { data } = useQuery({ queryKey: ['/roles'], queryFn: () => api('/roles') });
  const { f, setF, bind } = useForm(staff ? { ...staff, role: staff.role?._id, branch: staff.branch?._id } : NEW_STAFF);
  const { busy, error, save } = useSave();
  const submit = async (e) => {
    e.preventDefault();
    const { name, username, phone, address, sex, role, branch, password } = f;
    const body = { name, username, phone, address, sex, role, branch, ...(!staff && { password }) };
    if (await save(() => api(staff ? `/staff/${staff._id}` : '/staff', { method: staff ? 'PUT' : 'POST', body }))) onClose(name.trim());
  };
  return (
    <Dialog area={staff ? `Staff · ${staff.code}` : `New staff${next ? ` · ${next}` : ''}`} title={staff ? `Edit ${staff.name}` : 'Create a staff account'} intro={staff ? 'The rank decides which menus the staff member sees.' : 'The staff ID is assigned automatically.'} onClose={() => onClose()}>
      <form className="form" onSubmit={submit}><Alert>{error}</Alert>
        <Field wide label="Staff names" placeholder="First name and surname" required minLength={2} maxLength={120} {...bind('name')} />
        <Field label="Branch name" as="select" required {...bind('branch')}><option value="" />{branches.map((b) => <option key={b._id} value={b._id}>{b.name}</option>)}</Field>
        <Field label="Rank" as="select" required {...bind('role')}><option value="" />{data?.roles.map((r) => <option key={r._id} value={r._id}>{r.name}</option>)}</Field>
        <Field label="Gender" as="select" {...bind('sex')}><option value="" /><option>Female</option><option>Male</option></Field><Field label="Mobile no" placeholder="08012345678" maxLength={30} {...bind('phone')} />
        <Field wide={Boolean(staff)} label="Username" placeholder="e.g. amara.okafor" required minLength={3} maxLength={40} autoComplete="off" {...bind('username')} />
        {!staff && <Field label="Password" type="password" placeholder="At least 8 characters" autoComplete="new-password" required minLength={8} {...bind('password')} />}
        <Field wide label="Address" placeholder="Street and town" maxLength={500} {...bind('address')} />
        <div className="form-actions">{staff ? <Button tone="plain" onClick={() => onClose()}>Close</Button> : <ClearButton onClick={() => setF(NEW_STAFF)} />}<Button type="submit" busy={busy}><Icon name={staff ? 'check' : 'plus'} /> {staff ? 'Save changes' : 'Create account'}</Button></div></form>
    </Dialog>
  );
}
function ResetDialog({ staff, onClose }) {
  const { busy, error, save } = useSave();
  const submit = async (e) => { e.preventDefault(); const { password } = Object.fromEntries(new FormData(e.target)); if (await save(() => api(`/staff/${staff._id}/password`, { method: 'POST', body: { password } }))) onClose(`The password of ${staff.name}`); };
  return <Dialog area={`Staff · ${staff.code}`} title="Reset password" intro={`${staff.name} signs in with the new password from now on.`} onClose={() => onClose()}><form className="form" onSubmit={submit}><Alert>{error}</Alert><Field wide label="New password" name="password" type="password" autoComplete="new-password" required minLength={8} placeholder="At least 8 characters" /><div className="form-actions"><Button tone="plain" onClick={() => onClose()}>Close</Button><Button type="submit" busy={busy}><Icon name="key" /> Reset password</Button></div></form></Dialog>;
}
function AccessDialog({ staff, onClose }) {
  const { busy, error, save } = useSave();
  const stop = staff.active;
  const go = async () => { if (await save(() => api(`/staff/${staff._id}/active`, { method: 'PUT', body: { active: !stop } }))) onClose(staff.name); };
  return <Ask title={`${stop ? 'Suspend' : 'Activate'} ${staff.name}?`} onClose={() => onClose()} actions={<><Button tone="plain" onClick={() => onClose()}>Cancel</Button><Button tone={stop ? 'danger' : 'primary'} busy={busy} onClick={go}>{stop ? 'Suspend' : 'Activate'}</Button></>}><Alert>{error}</Alert>{stop ? 'They are signed out at once and cannot sign in again until you activate them. Their records are kept.' : 'They will be able to sign in again.'}</Ask>;
}
const STAFF_PAGES = {
  add: { area: 'Staff / New account', title: 'Add Staff', intro: 'Create a staff login. The rank chosen here decides which menus the staff member sees.', saved: 'has been saved' },
  reset: { area: 'Staff / Security', title: 'Reset Password', intro: 'Set a new password for any staff member who cannot sign in.', saved: 'has been changed' },
  suspend: { area: 'Staff / Access', title: 'Suspend / Activate Staff', intro: 'Stop a staff member from signing in, or let them back in. Their records are kept.', saved: 'has been updated' },
};
const rankOf = (s) => (s.role?.isSuper || s.role?.isAdmin ? 'badge is-plain is-ok' : 'badge is-plain is-tag');
/** Add Staff, Reset Password and Suspend/Activate Staff: one register with a different button in each row. */
export function StaffPage({ mode }) {
  const P = STAFF_PAGES[mode];
  const branches = useBranches();
  const search = useSearch();
  const [tab, setTab] = useState('');
  const [open, setOpen] = useState(null);
  const [saved, setSaved] = useState('');
  const access = mode === 'suspend';
  const list = useList('/staff', { q: search.q, ...(access ? { active: tab } : { role: tab }) }, 'name');
  const { counts = {}, ranks = [], next } = list.data ?? {};
  const close = (name) => { setOpen(null); if (name) setSaved(name); };
  const button = (s) => {
    if (mode === 'reset') return <Act icon="key" onClick={() => setOpen({ staff: s })}>Reset password</Act>;
    if (access) return s.active ? <Act danger icon="ban" onClick={() => setOpen({ staff: s })}>Suspend</Act> : <Act icon="unlock-alt" onClick={() => setOpen({ staff: s })}>Activate</Act>;
    return <Act icon="pencil" onClick={() => setOpen({ staff: s })}>Edit</Act>;
  };
  return (
    <Page area={P.area} title={P.title} intro={P.intro} actions={mode === 'add' && <Button onClick={() => setOpen({})}><Icon name="plus" /> Add staff</Button>}>
      <Stats items={[['Staff', num(counts.all), 'Staff accounts'], ['Active', num(counts.active), 'Can sign in'], ['Suspended', num(counts.suspended), 'Cannot sign in', false, counts.suspended > 0], ['Admins', num(counts.admin), `Full access · ${num(branches.length)} ${branches.length === 1 ? 'branch' : 'branches'}`, true]]} />
      {saved && <Saved title={`${saved} ${P.saved}`} onClose={() => setSaved('')} />}
      <Register tab={tab} onTab={setTab} tabs={[['', 'All staff', counts.all], ...(access ? [['yes', 'Active', counts.active], ['no', 'Suspended', counts.suspended]] : ranks.map((r) => [r._id, r.name, r.n]))]} search={search} placeholder="Search name, username, phone...">
        <ListTable list={list} empty="No staff match." rowClass={(s) => (s.active ? '' : 'is-faded')} columns={[
          { label: 'Staff', sort: 'name', render: (s) => <Who name={s.name} sub={`${s.username} · ${s.code}`} /> }, { label: 'Phone', sort: 'phone', render: (s) => s.phone || '-' }, { label: 'Rank', sort: 'role.name', render: (s) => <span className={rankOf(s)}>{s.role?.name}</span> },
          { label: 'Branch', sort: 'branch.name', render: (s) => s.branch?.name }, { label: 'Address', sort: 'address', render: (s) => s.address || '-' }, { label: 'Status', sort: 'active', render: (s) => <Badge tone={s.active ? 'ok' : 'off'}>{s.active ? 'Active' : 'Suspended'}</Badge> },
          { label: 'Created', sort: 'createdAt', render: (s) => dmy(s.createdAt) }, { key: 'Action', label: '', render: button },
        ]} />
      </Register>
      {open && mode === 'add' && <StaffDialog staff={open.staff} next={next} onClose={close} />}
      {open && mode === 'reset' && <ResetDialog staff={open.staff} onClose={close} />}
      {open && access && <AccessDialog staff={open.staff} onClose={close} />}
    </Page>
  );
}

/* ---------- Branches ---------- */
const NEW_BRANCH = { name: '', head: '', state: '', address: '', open: true };
function BranchDialog({ branch, next, onClose }) {
  const { f, setF, bind } = useForm(branch ?? NEW_BRANCH);
  const { busy, error, save } = useSave();
  const submit = async (e) => { e.preventDefault(); const { name, head, state, address, open } = f; if (await save(() => api(branch ? `/branches/${branch._id}` : '/branches', { method: branch ? 'PUT' : 'POST', body: { name, head, state, address, open } }))) onClose(); };
  return (
    <Dialog area={`${branch ? 'Branch' : 'New branch'} · ${branch?.code ?? next}`} title={branch ? `Edit ${branch.name}` : 'Add branch'} intro={branch ? 'Staff of a closed branch cannot sign in.' : 'The branch ID is assigned automatically.'} onClose={onClose}><form className="form" onSubmit={submit}><Alert>{error}</Alert>
      <Field label="Branch name" required minLength={2} maxLength={120} {...bind('name')} /><Field label="Branch head" maxLength={120} {...bind('head')} /><Field wide label="Address" maxLength={500} {...bind('address')} /><Field label="State / LGA" maxLength={60} {...bind('state')} />
      <Status value={f.open} on="Open" off="Closed (staff cannot sign in)" onChange={(open) => setF({ ...f, open })} />
      <div className="form-actions">{branch ? <Button tone="plain" onClick={onClose}>Close</Button> : <ClearButton onClick={() => setF(NEW_BRANCH)} />}<Button type="submit" busy={busy}><Icon name={branch ? 'check' : 'plus'} /> {branch ? 'Save changes' : 'Add branch'}</Button></div></form></Dialog>
  );
}
const branchCode = (n) => `BR${String(n).padStart(2, '0')}`;
export function Branches() {
  const branches = useBranches();
  const { data: staff = {} } = useQuery({ queryKey: ['/branches/staff'], queryFn: () => api('/branches/staff') });
  const search = useSearch();
  const [tab, setTab] = useState('');
  const [open, setOpen] = useState(null);
  // Branches are never deleted, so their order of creation is a lasting number.
  const order = branches.map((b) => b._id).sort();
  const all = branches.map((b) => ({ ...b, code: branchCode(order.indexOf(b._id) + 1), staff: staff[b._id] ?? 0 }));
  const sets = { '': all, open: all.filter((b) => b.open), closed: all.filter((b) => !b.open) };
  const next = branchCode(all.length + 1);
  return (
    <Page area="Settings / Branches" title="Add Branch" intro="The company's branches, their heads and locations. Add a new branch here." actions={<Button onClick={() => setOpen({})}><Icon name="plus" /> Add branch</Button>}>
      <Stats items={[['Branches', num(all.length), 'All branches'], ['Open', num(sets.open.length), 'Staff can sign in'], ['Closed by admin', num(sets.closed.length), 'Sign-in blocked', false, sets.closed.length > 0], ['Next branch ID', next, 'Assigned automatically', true]]} />
      <Register tab={tab} onTab={setTab} tabs={[['', 'All branches', all.length], ['open', 'Open', sets.open.length], ['closed', 'Closed', sets.closed.length]]} search={search} placeholder="Search branch, head, state...">
        <LocalTable rows={sets[tab]} search={search} start="name" fields={['name', 'code', 'head', 'state', 'address']} empty="No branches match." rowClass={(b) => (b.open ? '' : 'is-faded')} columns={[
          { label: 'Branch', sort: 'name', render: (b) => <Two top={b.name} sub={b.code} /> }, { label: 'Branch head', sort: 'head', render: (b) => b.head || '-' }, { label: 'Address', sort: 'address', render: (b) => b.address || '-' }, { label: 'State / LGA', sort: 'state', render: (b) => b.state || '-' },
          { label: 'Active staff', sort: 'staff', num: true, render: (b) => num(b.staff) }, { label: 'Status', sort: 'open', render: (b) => <Badge tone={b.open ? 'ok' : 'off'}>{b.open ? 'Open' : 'Closed'}</Badge> }, { key: 'Edit', label: '', render: (b) => <Act icon="pencil" onClick={() => setOpen({ branch: b })}>Edit</Act> },
        ]} />
      </Register>
      {open && <BranchDialog branch={open.branch} next={next} onClose={() => setOpen(null)} />}
    </Page>
  );
}
