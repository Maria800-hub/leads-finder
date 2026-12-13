import { useState } from 'react';
import { api, errorText } from '../api';

export interface AuthUser {
  id: number;
  name: string;
  email: string;
}

export default function Login({ onDone }: { onDone: (user: AuthUser | null) => void }) {
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const switchMode = (next: 'login' | 'signup') => {
    setMode(next);
    setErr('');
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    setBusy(true);
    try {
      const path = mode === 'signup' ? '/signup' : '/login';
      const body = mode === 'signup' ? { name, email, password: pw } : { email, password: pw };
      const res = await api<{ user: AuthUser | null }>(path, { method: 'POST', body });
      onDone(res.user ?? null);
    } catch (x) {
      setErr(errorText(x));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login card">
      <h1>Leads_Gen</h1>
      <p className="muted" style={{ marginBottom: 18 }}>
        {mode === 'login' ? 'Log in to your account to continue.' : 'Create an account to get started.'}
      </p>
      <div className="seg" role="tablist" aria-label="Account mode" style={{ marginBottom: 20 }}>
        <button type="button" role="tab" aria-selected={mode === 'login'} className={mode === 'login' ? 'on' : ''} onClick={() => switchMode('login')}>Log in</button>
        <button type="button" role="tab" aria-selected={mode === 'signup'} className={mode === 'signup' ? 'on' : ''} onClick={() => switchMode('signup')}>Sign up</button>
      </div>
      <form onSubmit={submit}>
        {mode === 'signup' && (
          <div className="field">
            <label htmlFor="name">Full name</label>
            <input id="name" className="input" type="text" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} required autoFocus />
          </div>
        )}
        <div className="field">
          <label htmlFor="em">Email</label>
          <input id="em" className="input" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus={mode === 'login'} />
        </div>
        <div className="field">
          <label htmlFor="pw">Password</label>
          <input
            id="pw"
            className="input"
            type="password"
            autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
            minLength={mode === 'signup' ? 8 : undefined}
            placeholder={mode === 'signup' ? 'At least 8 characters' : undefined}
            value={pw}
            onChange={(e) => setPw(e.target.value)}
            required
          />
        </div>
        {err && <div className="banner bad">{err}</div>}
        <button className="btn primary" type="submit" disabled={busy} style={{ width: '100%', justifyContent: 'center' }}>
          {busy ? (mode === 'signup' ? 'Creating account…' : 'Logging in…') : (mode === 'signup' ? 'Create account' : 'Log in')}
        </button>
      </form>
      <p className="muted small" style={{ marginTop: 16, textAlign: 'center' }}>
        {mode === 'login' ? (
          <>Don&apos;t have an account? <button type="button" className="link-btn" onClick={() => switchMode('signup')}>Sign up</button></>
        ) : (
          <>Already have an account? <button type="button" className="link-btn" onClick={() => switchMode('login')}>Log in</button></>
        )}
      </p>
    </div>
  );
}
