import { useEffect, useRef, useState } from 'react';
import { api, errorText } from '../api';
import type { Meta, Search } from '../types';
import { Icon, languageName } from '../components/ui';
import { Reveal } from '../components/fx';

const STEPS = [
  { key: 'PLANNING', label: 'Plan who buys this' },
  { key: 'DISCOVERY', label: 'Find companies' },
  { key: 'VALIDATING', label: 'Remove duplicates and opt-outs' },
  { key: 'READING', label: 'Read websites and score' },
  { key: 'DONE', label: 'Ready to review' }
];

export default function FindBuyers({ meta, onViewLeads, say }: { meta: Meta; onViewLeads: () => void; say: (t: string, bad?: boolean) => void }) {
  const [category, setCategory] = useState('');
  const [region, setRegion] = useState(meta.regions[0]?.id || '');
  const [picked, setPicked] = useState<string[]>(meta.sources.filter((s) => s.available && (s.id === 'business_websites' || s.id === 'google_places')).map((s) => s.id));
  const [search, setSearch] = useState<Search | null>(null);
  const [expoUrls, setExpoUrls] = useState('');
  const [busy, setBusy] = useState(false);
  const timer = useRef<number | null>(null);

  const poll = (id: number) => {
    timer.current = window.setTimeout(async () => {
      try {
        const r = await api<{ search: Search }>(`/searches/${id}`);
        setSearch(r.search);
        if (r.search.status === 'RUNNING') poll(id); else setBusy(false);
      } catch { poll(id); }
    }, 1500);
  };

  useEffect(() => {
    api<{ search: Search | null }>('/searches/latest').then((r) => {
      if (r.search) { setSearch(r.search); if (r.search.status === 'RUNNING') { setBusy(true); poll(r.search.id); } }
    }).catch(() => undefined);
    return () => { if (timer.current) window.clearTimeout(timer.current); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));

  const start = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!category.trim()) { say('Please enter a product category.', true); return; }
    setBusy(true);
    try {
      const r = await api<{ id: number }>('/searches', { method: 'POST', body: { category, region, sources: picked, trade_show_urls: expoUrls } });
      setSearch(null);
      poll(r.id);
      const first = await api<{ search: Search }>(`/searches/${r.id}`);
      setSearch(first.search);
    } catch (err) { say(errorText(err), true); setBusy(false); }
  };

  const stepIndex = search ? Math.max(0, STEPS.findIndex((s) => s.key === (search.stage || 'PLANNING'))) : -1;
  const langs = search?.plan ? [...new Set(search.plan.countries.flatMap((c) => c.queries.map((q) => q.language)))] : [];
  const c = search?.counts || {};
  const regionObj = meta.regions.find((r) => r.id === region);
  const regionLangs = regionObj ? [...new Set(regionObj.countries.flatMap((x) => x.languages))].map(languageName) : [];

  return (
    <div className="grid-2">
      <Reveal><div className="card">
        <h1>Who do you want to sell to?</h1>
        <p className="muted">Enter a product and a region. The agent finds likely buyers, scores them and prepares outreach.</p>
        <form className="form-card" onSubmit={start}>
          <div className="field">
            <label htmlFor="cat">Product category</label>
            <input id="cat" className="input" value={category} onChange={(e) => setCategory(e.target.value)} placeholder="e.g. PPE: safety helmets, gloves, masks" disabled={busy} />
            <div className="examples"><span className="muted small">Try:</span>
              {['Safety gloves and helmets', 'Solar panels', 'Packaging boxes'].map((x) => <button type="button" key={x} onClick={() => setCategory(x)} disabled={busy}>{x}</button>)}
            </div>
          </div>
          <div className="field">
            <label htmlFor="reg">Region</label>
            <select id="reg" className="input" value={region} onChange={(e) => setRegion(e.target.value)} disabled={busy}>
              {meta.regions.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
            </select>
            {regionObj && (
              <div className="region-preview">
                {regionObj.countries.slice(0, 6).map((x) => <span className="mini" key={x.code}>{x.name}</span>)}
                {regionObj.countries.length > 6 && <span className="mini">+{regionObj.countries.length - 6} more</span>}
                <span className="small muted" style={{ flexBasis: '100%' }}>Searched in {regionLangs.join(', ')}. You only see English.</span>
              </div>
            )}
          </div>
          <div className="field">
            <span className="label">Where to look</span>
            <div className="tiles">
              {meta.sources.map((s) => (
                <label key={s.id} className={`tile ${!s.available ? 'off' : picked.includes(s.id) ? 'on' : ''}`} title={s.gives}>
                  <input type="checkbox" disabled={!s.available || busy} checked={s.available && picked.includes(s.id)} onChange={() => toggle(s.id)} />
                  <span className="tile-text"><span>{s.label}</span>{!s.available ? <small>Unavailable</small> : s.hint ? <small>{s.hint}</small> : null}</span>
                </label>
              ))}
            </div>
          </div>
          {picked.includes('trade_shows') && (
            <div className="field">
              <label htmlFor="expo">Exhibitor list pages (one web address per line)</label>
              <textarea id="expo" className="input" style={{ minHeight: 84 }} value={expoUrls} onChange={(e) => setExpoUrls(e.target.value)} placeholder="https://example-expo.com/exhibitors" disabled={busy} />
              <p className="hint">The agent opens these public pages and collects the companies they link to.</p>
            </div>
          )}
          {picked.includes('shipment_data') && meta.shipments.total === 0 && (
            <div className="banner soft">No shipment file imported yet. Import a CSV on the <b>Data Sources</b> page, or this source will be skipped.</div>
          )}
          <button className="btn primary" type="submit" disabled={busy}><Icon name="find" />{busy ? 'Searching…' : 'Find buyers'}{!busy && <Icon name="arrow" className="arrow" />}</button>
          <p className="note"><Icon name="info" />LinkedIn and Facebook are not searched by the agent. Look there by hand.</p>
        </form>
      </div></Reveal>

      <Reveal delay={90}><div className="card">
        <h2>{search ? 'Search progress' : 'How it works'}</h2>
        {!search && (
          <ol className="how">
            <li><span className="num">1</span><div><b>The agent plans</b><span className="muted">Works out who buys your product and which languages to search in.</span></div></li>
            <li><span className="num">2</span><div><b>It finds and reads companies</b><span className="muted">Removes duplicates and opt-outs, reads each website, scores the fit.</span></div></li>
            <li><span className="num">3</span><div><b>You review and approve</b><span className="muted">Nothing is emailed until you approve each draft.</span></div></li>
          </ol>
        )}
        {search && (
          <>
            <p style={{ marginBottom: 18, fontSize: 17 }}><b>{search.category}</b> <span className="muted">· {search.region_label}</span></p>
            <div className="steps">
              {STEPS.map((s, i) => {
                const done = search.status === 'DONE' || i < stepIndex;
                const now = search.status === 'RUNNING' && i === stepIndex;
                return <div key={s.key} className={`step ${done ? 'done' : now ? 'now' : ''}`}><span className="dot">{done && <Icon name="check" />}</span>{s.label}</div>;
              })}
            </div>
            {search.status === 'RUNNING' && <div className="bar" role="progressbar" aria-label="Search in progress" />}
            {search.status === 'FAILED' && <div className="banner bad">The search stopped: {search.error}</div>}
            {search.sources_skipped.length > 0 && <div className="banner">Skipped: {search.sources_skipped.map((s) => `${s.label} (${/\.env|api key/i.test(s.reason) ? 'unavailable' : s.reason})`).join(', ')}.</div>}
            <div className="stats">
              <div className="stat"><b>{c.candidates ?? 0}</b><span>companies found</span></div>
              <div className="stat"><b>{c.ready ?? 0}</b><span>new leads ready</span></div>
              <div className="stat"><b>{(c.duplicates ?? 0) + (c.suppressed ?? 0)}</b><span>already known or opted out</span></div>
            </div>
            {search.plan && (
              <>
                <span className="section-label">Likely buyer types{search.plan.used_ai ? '' : ' (basic)'}</span>
                <div className="pills">{search.plan.buyer_types.map((t) => <span className="chip" key={t}>{t}</span>)}</div>
                <span className="section-label">Countries</span>
                <div className="pills">{search.plan.countries.map((x) => <span className="chip" key={x.code}>{x.name}</span>)}</div>
                <span className="section-label">Searched in</span>
                <div className="pills">{langs.map((l) => <span className="chip" key={l}>{languageName(l)}</span>)}</div>
              </>
            )}
            {search.status === 'DONE' && (
              <div style={{ marginTop: 26 }}>
                {(c.ready ?? 0) === 0 && (c.duplicates ?? 0) > 0 && <div className="banner soft">No new companies this time. The ones found are already in your list, and you can see them on the Leads page.</div>}
                {(c.ready ?? 0) === 0 && (c.duplicates ?? 0) === 0 && <div className="banner">No usable companies this time. Try a different product wording or region.</div>}
                <button className="btn primary" onClick={onViewLeads}>View leads<Icon name="arrow" className="arrow" /></button>
              </div>
            )}
          </>
        )}
      </div></Reveal>
    </div>
  );
}
