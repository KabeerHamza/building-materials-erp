import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Icon, MENU_ICONS } from '../components/icon.jsx';
import { Alert, Button, Field, Page, Saved, SearchBox, useSave } from '../components/ui.jsx';
import { api } from '../lib/api.js';

const ROLE_ICONS = [[/cash|till|account/i, 'money'], [/store|stock|ware/i, 'cubes'], [/manag|super/i, 'briefcase'], [/sale/i, 'shopping-cart'], [/audit/i, 'search']];
const roleIcon = (role) => (role.isSuper || role.isAdmin ? 'shield' : ROLE_ICONS.find(([word]) => word.test(role.name))?.[1] ?? 'user');
const namesOf = (staff) => staff.map((s) => s.name).join(', ');

function RoleCard({ role, staff, total, active, onEdit }) {
  const granted = role.isSuper ? total : role.permissions.length;
  return (
    <article className={`role-card ${role.locked ? 'is-locked' : ''} ${active ? 'is-active' : ''}`}>
      <div className="role-top"><i><Icon size={18} name={roleIcon(role)} /></i><span><b>{granted}</b> / {total} menus</span></div>
      <h2>{role.name}</h2>
      <div className="role-meter" aria-hidden="true"><span style={{ width: `${(granted / total) * 100}%` }} /></div>
      <p className="role-people">{namesOf(staff) || 'No staff assigned'}</p>
      {role.locked ? <p className="role-locked"><Icon name="info-circle" /> {role.locked}</p> : <button type="button" className="role-edit" aria-label={`Edit permissions of ${role.name}`} onClick={onEdit}><Icon name="sliders" /> Edit permissions</button>}
    </article>
  );
}

function Category({ name, items, keys, shown, onFlip }) {
  const on = items.filter((p) => keys.has(p.key)).length;
  const all = on === items.length;
  return (
    <section className="card perm-card" aria-label={name}>
      <header><span><Icon name={MENU_ICONS[name]} size={16} /> {name}</span>
        <label className="perm-all"><input type="checkbox" aria-label={`All of ${name}`} checked={all} ref={(el) => { if (el) el.indeterminate = on > 0 && !all; }} onChange={() => onFlip(items, !all)} /> All</label></header>
      {shown.map((p) => <label className="switch" key={p.key}><input type="checkbox" role="switch" checked={keys.has(p.key)} onChange={(e) => onFlip([p], e.target.checked)} /><i /><span>{p.label}</span></label>)}
    </section>
  );
}

function PermissionPanel({ role, staff, permissions, onSaved, onClose }) {
  const ref = useRef(null);
  const start = { name: role.name ?? '', isAdmin: role.isAdmin ?? false, keys: new Set(role.permissions) };
  const [f, setF] = useState(start);
  const [tab, setTab] = useState('all');
  const [text, setText] = useState('');
  const { busy, error, done, save, fail } = useSave();
  useEffect(() => { ref.current.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); }, []);

  const dirty = f.name !== start.name || f.isAdmin !== start.isAdmin || f.keys.size !== start.keys.size || [...f.keys].some((k) => !start.keys.has(k));
  const flip = (items, on) => setF((old) => { const keys = new Set(old.keys); items.forEach((p) => (on ? keys.add(p.key) : keys.delete(p.key))); return { ...old, keys }; });
  const match = (p) => (tab === 'all' || f.keys.has(p.key) === (tab === 'on')) && `${p.category} ${p.label}`.toLowerCase().includes(text.trim().toLowerCase());
  const groups = Object.entries(Object.groupBy(permissions, (p) => p.category)).map(([name, items]) => ({ name, items, shown: items.filter(match) })).filter((g) => g.shown.length);
  const submit = async (e) => {
    e.preventDefault();
    if (!f.keys.size) { fail('Tick at least one menu before saving.'); return; }
    const body = { name: f.name, isAdmin: f.isAdmin, permissions: [...f.keys] };
    const saved = await save(() => api(role._id ? `/roles/${role._id}` : '/roles', { method: role._id ? 'PUT' : 'POST', body }), 'Permissions saved. Staff see the new menu the next time they sign in or reload the portal.');
    if (saved) onSaved(saved);
  };
  return (
    <form className="register perm-panel" ref={ref} onSubmit={submit}>
      <div className="perm-banner">
        <div><span className="eyebrow">{role._id ? 'Editing role' : 'New role'}</span><h2>{f.name || 'Name this role'}</h2><p>{staff.length ? `Applies to ${staff.length} staff: ${namesOf(staff)}` : 'No staff hold this role yet.'}</p></div>
        <div className="perm-count"><strong>{f.keys.size}</strong><small>of {permissions.length} menus granted</small></div>
      </div>
      <div className="perm-role">
        <Field label="Role name" required minLength={2} maxLength={120} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        <label className="switch"><input type="checkbox" role="switch" checked={f.isAdmin} onChange={(e) => setF({ ...f, isAdmin: e.target.checked })} /><i /><span>Administrator: sees every branch, and may edit, cancel and reverse</span></label>
      </div>
      <div className="register-bar">
        <div className="tabs" role="group" aria-label="Show">{[['all', 'All', permissions.length], ['on', 'Granted', f.keys.size], ['off', 'Not granted', permissions.length - f.keys.size]].map(([key, label, n]) => <button type="button" key={key} aria-pressed={tab === key} onClick={() => setTab(key)}>{label}<span>{n}</span></button>)}</div>
        <SearchBox value={text} onChange={setText} placeholder="Search menus..." />
      </div>
      {groups.length ? <div className="perm-grid">{groups.map((g) => <Category key={g.name} {...g} keys={f.keys} onFlip={flip} />)}</div> : <p className="empty">No menus match.</p>}
      <div className="perm-save">
        <span role="status" className={dirty ? 'is-dirty' : ''}>{error ? <span className="owing">{error}</span> : dirty ? 'Unsaved changes' : done ? <><Icon name="check" /> {done}</> : 'No changes'}</span>
        <div>{role._id ? <Button tone="plain" disabled={!dirty} onClick={() => { setF(start); fail(''); }}>Undo changes</Button> : <Button tone="plain" onClick={onClose}>Cancel</Button>}<Button type="submit" busy={busy} disabled={!dirty}>Save permissions</Button></div>
      </div>
    </form>
  );
}

export function Roles() {
  const { data, error } = useQuery({ queryKey: ['/roles'], queryFn: () => api('/roles') });
  const [open, setOpen] = useState('');   // a role id, or 'new'
  const [person, setPerson] = useState('');
  const [warning, setWarning] = useState('');
  const [added, setAdded] = useState('');
  const edit = (id) => { setWarning(''); setOpen(id); };
  const pick = (id) => {
    setPerson(id);
    const role = data.roles.find((r) => r._id === data.staff.find((s) => s._id === id)?.role);
    if (!role) return;
    setOpen(role.locked ? '' : role._id);
    setWarning(role.locked && `${role.name}: ${role.locked}`);
  };
  const role = open === 'new' ? { permissions: [] } : data?.roles.find((r) => r._id === open);
  const holders = (id) => data.staff.filter((s) => s.role === id);
  return (
    <Page area="Staff / Roles & permissions" title="Assign Role" intro="Choose which menus a role can open. Permissions belong to the role, so a change applies to everyone who has it."
      actions={<Button onClick={() => { setPerson(''); edit('new'); }}><Icon name="plus" /> Add role</Button>}>
      <Alert>{error?.message}</Alert>
      {added && <Saved title={`${added} has been added`} onClose={() => setAdded('')}>Give it to someone on the Add Staff page.</Saved>}
      {data && <>
        <div className="role-grid">{data.roles.map((r) => <RoleCard key={r._id} role={r} staff={holders(r._id)} total={data.permissions.length} active={open === r._id} onEdit={() => { setPerson(''); edit(r._id); }} />)}</div>
        <div className="role-pick">
          <Field label="Or pick a staff member" as="select" value={person} onChange={(e) => pick(e.target.value)}>
            <option value="">Choose a staff member to open their role</option>
            {data.staff.map((s) => <option key={s._id} value={s._id}>{[s.name, data.roles.find((r) => r._id === s.role)?.name, s.branch?.name].filter(Boolean).join(' · ')}</option>)}
          </Field>
          {warning && <p className="owing" role="alert">{warning}</p>}
        </div>
        {role && <PermissionPanel key={open} role={role} staff={role._id ? holders(role._id) : []} permissions={data.permissions} onSaved={(r) => { if (open === 'new') setAdded(r.name); edit(r._id); }} onClose={() => setOpen('')} />}
      </>}
    </Page>
  );
}
