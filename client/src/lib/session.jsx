import { useQueryClient } from '@tanstack/react-query';
import { createContext, use, useCallback, useEffect, useMemo, useState } from 'react';
import { api } from './api.js';

const Session = createContext(null);
export const useSession = () => use(Session);
export const useCan = () => {
  const { user } = useSession();
  return useCallback((key) => user.menu.some((m) => m.key === key), [user]);
};

export function SessionProvider({ children }) {
  const cache = useQueryClient();
  const [user, setUser] = useState(undefined);   // undefined = still checking
  const [notice, setNotice] = useState('');
  useEffect(() => { api('/auth/me').then(setUser, () => setUser(null)); }, []);

  const end = useCallback((message = '') => {
    api('/auth/logout', { method: 'POST', body: {} }).catch(() => {});
    cache.clear();   // the next person on this computer must not see this person's data
    setNotice(message);
    setUser(null);
  }, [cache]);
  const start = useCallback((profile) => { cache.clear(); setNotice(''); setUser(profile); }, [cache]);

  useEffect(() => {
    const expired = () => { cache.clear(); setNotice('Your session has expired. Please sign in again.'); setUser(null); };
    window.addEventListener('session-expired', expired);
    return () => window.removeEventListener('session-expired', expired);
  }, [cache]);

  const value = useMemo(() => ({ user, notice, start, end }), [user, notice, start, end]);
  return <Session value={value}>{children}</Session>;
}

const LIMIT = 600;
/** Signs out after 10 idle minutes. Measured on the clock, so a computer that slept is signed out as soon as it wakes.
 *  The time is shared between tabs: a forgotten invoice tab does not sign out somebody who is working in another one. */
export function useIdleLogout(onIdle) {
  const [left, setLeft] = useState(LIMIT);
  useEffect(() => {
    const KEY = 'last-active';
    let last = Date.now();
    localStorage.setItem(KEY, last);
    let pinged = last;
    let done = false;
    const check = () => {
      last = Math.max(last, Number(localStorage.getItem(KEY)) || 0);
      const remaining = LIMIT - Math.floor((Date.now() - last) / 1000);
      setLeft(Math.max(0, remaining));
      if (remaining <= 0 && !done) { done = true; onIdle(); }
    };
    const active = () => {
      check();
      if (done) return;
      last = Date.now();
      localStorage.setItem(KEY, last);
      if (last - pinged > 60000) { pinged = last; api('/auth/ping', { method: 'POST', body: {} }).catch((e) => { if (e.status === 401) window.dispatchEvent(new Event('session-expired')); }); }
    };
    const events = ['click', 'mousemove', 'keydown', 'touchstart', 'wheel'];
    events.forEach((e) => document.addEventListener(e, active, { passive: true }));
    const timer = setInterval(check, 1000);
    return () => { clearInterval(timer); events.forEach((e) => document.removeEventListener(e, active)); };
  }, [onIdle]);
  return left;
}
