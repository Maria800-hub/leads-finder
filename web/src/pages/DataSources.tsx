import { useRef, useState } from 'react';
import { api, errorText } from '../api';
import type { Meta, Profile } from '../types';
import { Pill } from '../components/ui';

export default function DataSources({ meta, reloadMeta, say }: { meta: Meta; reloadMeta: () => void; say: (t: string, bad?: boolean) => void }) {
  const [p, setP] = useState<Profile>(meta.profile);
  const [saving, setSaving] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const [importing, setImporting] = useState(false);
  const importFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImporting(true);
    try {
      const r = await api<{ imported: number }>('/shipments/import', { method: 'POST', body: { csv: await file.text() } });
      say(`${r.imported} rows imported.`);
      reloadMeta();
    } catch (x) { say(errorText(x), true); } finally { setImporting(false); if (fileRef.current) fileRef.current.value = ''; }
  };
  const clearShipments = async () => {
    if (!window.confirm('Delete all imported shipment rows?')) return;
    try { await api('/shipments', { method: 'DELETE' }); reloadMeta(); } catch (x) { say(errorText(x), true); }
  };
  const set = (k: keyof Profile) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setP({ ...p, [k]: e.target.value });
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try { await api('/profile', { method: 'PUT', body: p }); say('Saved.'); reloadMeta(); } catch (x) { say(errorText(x), true); } finally { setSaving(false); }
  };
  return (
    <>
      <div className="page-head"><div><h1>Data sources</h1><p className="muted">Where the agent looks for buyers, and your business details for outreach.</p></div></div>
      <div className="grid-2">
        <div className="stack">
          <div className="card flush">
            {meta.sources.map((s) => (
              <div className="source-row" key={s.id}>
                <div><b>{s.label}</b><div className="muted small">{s.gives}</div></div>
                <span className="muted small">{/\bkey\b/i.test(s.needs) ? '' : s.needs}</span>
                <Pill tone={s.available ? 'good' : 'neutral'}>{s.available ? 'Active' : 'Unavailable'}</Pill>
              </div>
            ))}
          </div>
          <div className="card">
            <h2>Shipment data</h2>
            <p className="muted" style={{ marginBottom: 14 }}>Import a CSV of importers from ImportYeti, Panjiva or any provider you use. The file needs a <b>Company</b> column; <b>Country</b>, <b>Product</b>, <b>Website</b> and <b>Shipments</b> columns are used when present.</p>
            <div className="row">
              <input ref={fileRef} type="file" accept=".csv,text/csv" onChange={importFile} disabled={importing} aria-label="Shipment CSV file" />
              {meta.shipments.total > 0 && <button type="button" className="btn sm danger" onClick={clearShipments}>Delete imported rows</button>}
            </div>
            <p className="hint">{meta.shipments.total ? `${meta.shipments.total} rows imported (${meta.shipments.countries.map((c) => `${c.country}: ${c.n}`).join(', ')})` : 'Nothing imported yet.'}</p>
          </div>
        </div>
        <form className="card" onSubmit={save}>
          <h2>Your business</h2>
          <p className="muted" style={{ marginBottom: 18 }}>Used to write your emails and for the footer every email must carry.</p>
          <div className="field"><label htmlFor="bn">Business name</label><input id="bn" className="input" value={p.business_name} onChange={set('business_name')} /></div>
          <div className="field"><label htmlFor="of">What you sell</label><input id="of" className="input" value={p.offer} onChange={set('offer')} placeholder="e.g. safety gloves and helmets" /></div>
          <div className="field"><label htmlFor="sn">Your name (shown as sender)</label><input id="sn" className="input" value={p.sender_name} onChange={set('sender_name')} /></div>
          <div className="field"><label htmlFor="ad">Postal address</label><textarea id="ad" className="input" style={{ minHeight: 80 }} value={p.address} onChange={set('address')} /><p className="hint">Anti-spam laws such as CAN-SPAM expect a physical address in commercial email.</p></div>
          <button className="btn primary" type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save'}</button>
        </form>
      </div>
    </>
  );
}
