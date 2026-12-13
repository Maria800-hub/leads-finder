import { useCallback, useEffect, useState } from 'react';
import { api, errorText } from '../api';
import type { Suppressed } from '../types';
import { Empty, Pill } from '../components/ui';

const REASONS = [['MANUAL_EXCLUSION', 'Manual exclusion'], ['UNSUBSCRIBE', 'Unsubscribed'], ['BOUNCE', 'Bounced'], ['SPAM_COMPLAINT', 'Spam complaint'], ['COMPETITOR', 'Competitor']];

export default function Suppression({ say }: { say: (t: string, bad?: boolean) => void }) {
  const [rows, setRows] = useState<Suppressed[] | null>(null);
  const [email, setEmail] = useState('');
  const [domain, setDomain] = useState('');
  const [reason, setReason] = useState('MANUAL_EXCLUSION');
  const load = useCallback(() => api<{ records: Suppressed[] }>('/suppression').then((r) => setRows(r.records)).catch((e) => { say(errorText(e), true); setRows([]); }), [say]);
  useEffect(() => { load(); }, [load]);

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    try { await api('/suppression', { method: 'POST', body: { email, domain, reason } }); setEmail(''); setDomain(''); say('Added.'); load(); } catch (x) { say(errorText(x), true); }
  };
  const remove = async (id: number) => {
    if (!window.confirm('Remove this entry? The address could be emailed again.')) return;
    try { await api(`/suppression/${id}`, { method: 'DELETE' }); load(); } catch (x) { say(errorText(x), true); }
  };

  return (
    <>
      <div className="page-head"><div><h1>Suppression list</h1><p className="muted">Addresses and companies that must never be emailed. Checked before every send. Unsubscribes land here automatically.</p></div></div>
      <form className="card" onSubmit={add} style={{ marginBottom: 20 }}>
        <div className="row" style={{ alignItems: 'flex-end' }}>
          <div style={{ flex: 1, minWidth: 200 }}><label className="label" htmlFor="se">Email address</label><input id="se" className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@company.com" /></div>
          <div style={{ flex: 1, minWidth: 200 }}><label className="label" htmlFor="sd">Or whole company domain</label><input id="sd" className="input" value={domain} onChange={(e) => setDomain(e.target.value)} placeholder="company.com" /></div>
          <div style={{ minWidth: 180 }}><label className="label" htmlFor="sr">Reason</label><select id="sr" className="input" value={reason} onChange={(e) => setReason(e.target.value)}>{REASONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
          <button className="btn primary" type="submit">Add</button>
        </div>
      </form>
      <div className="card flush">
        {rows && rows.length === 0 ? <Empty title="Nothing here yet">Opt-outs and exclusions you add will be listed here.</Empty> : (
          <div className="table-wrap"><table>
            <thead><tr><th>Email</th><th>Domain</th><th>Reason</th><th>Added</th><th /></tr></thead>
            <tbody>{(rows || []).map((r) => (
              <tr key={r.id}>
                <td>{r.email || <span className="muted">any address</span>}</td>
                <td>{r.domain || <span className="muted">-</span>}</td>
                <td><Pill tone={r.reason === 'UNSUBSCRIBE' ? 'warn' : 'neutral'}>{REASONS.find(([v]) => v === r.reason)?.[1] || r.reason}</Pill>{r.notes && <div className="company-sub">{r.notes}</div>}</td>
                <td className="muted">{new Date(r.created_at).toLocaleDateString()}</td>
                <td><button className="btn sm danger" onClick={() => remove(r.id)}>Remove</button></td>
              </tr>))}</tbody>
          </table></div>)}
      </div>
    </>
  );
}
