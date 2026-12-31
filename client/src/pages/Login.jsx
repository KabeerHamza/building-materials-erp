import { ArrowRight, Eye, EyeOff, KeyRound, Lock, ShieldCheck, User, Wrench } from 'lucide-react';
import { useState } from 'react';
import { api } from '../lib/api.js';
import { COMPANY } from '../lib/format.js';
import { useSession } from '../lib/session.jsx';
import { Alert } from '../components/ui.jsx';

export default function Login() {
  const { start, notice } = useSession();
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      start(await api('/auth/login', { method: 'POST', body: Object.fromEntries(new FormData(e.target)) }));
    } catch (err) { setError(err.message); setBusy(false); }
  };
  return (
    <main className="login">
      <section className="showcase" aria-labelledby="welcome">
        <div className="emblem" aria-hidden="true">
          <span className="emblem-shadow" />
          <div className="emblem-float">
            <span className="emblem-halo" /><span className="emblem-orbit" /><span className="emblem-ring" />
            <div className="emblem-disc"><img src="/logo.svg" alt="" /></div>
            <span className="spark s1" /><span className="spark s2" /><span className="spark s3" /><span className="spark s4" />
          </div>
        </div>
        <div className="show-brand">Ridgeline<small>Building Supplies</small></div>
        <div className="hero">
          <div className="hero-eyebrow">Quality you can build on</div>
          <h1 id="welcome">Built strong.<br /><em>Flowing right.</em></h1>
          <p>Plumbing, water and building materials, from supply and stock to sales, invoices and customer accounts, managed across every branch from one simple business portal.</p>
          <div className="hero-chips"><span><ShieldCheck size={15} /> Quality materials</span><span><Wrench size={15} /> Plumbing solutions</span><span><User size={15} /> Trusted service</span></div>
        </div>
        <div className="goldline" aria-hidden="true" />
      </section>
      <section className="access" aria-labelledby="signin">
        <div className="login-card">
          <div className="secure"><i><Lock size={14} /></i> Secure staff access</div>
          <h2 id="signin">Welcome back.</h2>
          <p className="login-copy">Sign in to manage sales, supply, stock, invoices and customer accounts.</p>
          <Alert>{error || notice}</Alert>
          <form onSubmit={submit}>
            <label htmlFor="username">Username</label>
            <div className="control"><User size={16} /><input id="username" name="username" placeholder="Enter your username" autoComplete="username" autoCapitalize="none" required /></div>
            <label htmlFor="password">Password</label>
            <div className="control"><KeyRound size={16} /><input id="password" name="password" type={show ? 'text' : 'password'} placeholder="Enter your password" autoComplete="current-password" required />
              <button type="button" className="reveal" aria-label={show ? 'Hide password' : 'Show password'} onClick={() => setShow(!show)}>{show ? <EyeOff size={17} /> : <Eye size={17} />}</button></div>
            <button className="submit" type="submit" disabled={busy}>{busy ? 'Signing in...' : <>Member Login <ArrowRight size={17} /></>}</button>
          </form>
          <div className="portal-note"><ShieldCheck size={16} /><span>This portal is for authorised {COMPANY.name} staff. Contact your administrator if you need access.</span></div>
          <footer>© {new Date().getFullYear()} {COMPANY.name}</footer>
        </div>
      </section>
    </main>
  );
}
