import { useState } from 'react';
import { api, errorText } from '../api';

export default function Login({ onDone }: { onDone: () => void }) {
  const [pw, setPw] = useState('');
  const [err, setErr] = useState('');
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    try { await api('/login', { method: 'POST', body: { password: pw } }); onDone(); } catch (x) { setErr(errorText(x)); }
  };
  return (
    <div className="login card">
      <h1>Leads_Gen</h1>
      <p className="muted" style={{ marginBottom: 20 }}>Enter your password to continue.</p>
      <form onSubmit={submit}>
        <div className="field"><label htmlFor="pw">Password</label><input id="pw" className="input" type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoFocus /></div>
        {err && <div className="banner bad">{err}</div>}
        <button className="btn primary" type="submit">Log in</button>
      </form>
    </div>
  );
}
