import { useEffect, useState } from 'react';
import { api } from '../api';
import type { Draft, Lead, Meta, Search } from '../types';
import type { TabId } from '../App';
import { Icon, Pill } from '../components/ui';
import { CountUp, Reveal } from '../components/fx';
import OrbitArt from '../components/OrbitArt';

const greeting = () => { const h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'; };

export default function Dashboard({ meta, go }: { meta: Meta; go: (id: TabId) => void }) {
  const [leads, setLeads] = useState<Lead[] | null>(null);
  const [drafts, setDrafts] = useState<Draft[] | null>(null);
  const [searches, setSearches] = useState<Search[] | null>(null);

  useEffect(() => {
    api<{ leads: Lead[] }>('/leads').then((r) => setLeads(r.leads)).catch(() => setLeads([]));
    api<{ drafts: Draft[] }>('/drafts').then((r) => setDrafts(r.drafts)).catch(() => setDrafts([]));
    api<{ searches: Search[] }>('/searches').then((r) => setSearches(r.searches)).catch(() => setSearches([]));
  }, []);

  const search = searches && searches.length ? searches[0] : null;
  const withEmail = leads?.filter((l) => l.email).length ?? 0;
  const scored = leads?.filter((l) => l.score != null) ?? [];
  const avg = scored.length ? Math.round(scored.reduce((n, l) => n + (l.score || 0), 0) / scored.length) : 0;
  const waiting = drafts?.filter((d) => d.status === 'PENDING').length ?? 0;
  const c = search?.counts || {};
  const name = (meta.profile.sender_name || '').trim().split(/\s+/)[0];
  const summary = waiting > 0
    ? `${waiting} draft${waiting === 1 ? ' is' : 's are'} waiting for your approval.`
    : search ? `Your latest search, “${search.category}”, found ${c.ready ?? 0} new lead${(c.ready ?? 0) === 1 ? '' : 's'}.` : 'Tell the agent what you sell and where. It searches, reads and scores companies for you.';

  return (
    <>
      <section className="hero spot">
        <div>
          <span className="eyebrow">Buyer discovery</span>
          <h1>{greeting()}{name ? `, ${name}` : ''}. <em>Let’s find your next buyers.</em></h1>
          <p>{summary}</p>
          <div className="hero-actions">
            <button className="btn light" onClick={() => go('find')}>Find buyers<Icon name="arrow" className="arrow" /></button>
            <button className="btn ghost-light" onClick={() => go('outreach')}>Review drafts{waiting ? ` (${waiting})` : ''}</button>
          </div>
          <div className="hero-stats">
            <div className="hero-stat"><b>{leads ? <CountUp value={leads.length} /> : '–'}</b><span>leads found</span></div>
            <div className="hero-stat"><b>{drafts ? <CountUp value={waiting} /> : '–'}</b><span>drafts waiting</span></div>
            <div className="hero-stat"><b><CountUp value={meta.send.sent_today} /><small style={{ fontSize: 14, opacity: 0.7 }}> / {meta.send.daily_limit}</small></b><span>sent today</span></div>
          </div>
        </div>
        <OrbitArt />
      </section>

      <div className="stat-grid">
        {([
          ['With an email', leads ? <CountUp value={withEmail} /> : '–', 'ready to be contacted'],
          ['Searches run', searches ? <CountUp value={searches.length} /> : '–', 'all saved in the background'],
          ['Average fit', leads ? <><CountUp value={avg} /><small style={{ fontSize: 16, opacity: 0.55 }}> /100</small></> : '–', 'across every lead'],
          ['Send mode', <span style={{ fontSize: 28 }}>{meta.send.mode === 'live' ? 'Live' : 'Simulation'}</span>, meta.send.mode === 'live' ? 'Emails are really sent' : 'Nothing is really sent']
        ] as [string, React.ReactNode, string][]).map(([label, value, sub], i) => (
          <Reveal key={label} delay={i * 70}><div className="kpi spot"><span>{label}</span><b>{value}</b><span className="small muted" style={{ textTransform: 'none', letterSpacing: 0, fontWeight: 500 }}>{sub}</span></div></Reveal>
        ))}
      </div>

      <Reveal delay={60}>
        <div className="card spot">
          <h2>Latest search</h2>
          {!search ? <p className="muted">No search yet. Start one on the Find Buyers page.</p> : (
            <>
              <p style={{ marginBottom: 16 }}><b>{search.category}</b> <span className="muted">· {search.region_label}</span></p>
              <div className="stats" style={{ marginBottom: 20 }}>
                <div className="stat"><b><CountUp value={c.candidates ?? 0} /></b><span>companies found</span></div>
                <div className="stat"><b><CountUp value={c.ready ?? 0} /></b><span>new leads ready</span></div>
                <div className="stat"><b><CountUp value={(c.duplicates ?? 0) + (c.suppressed ?? 0)} /></b><span>already known</span></div>
              </div>
              <div className="row">
                <Pill tone={search.status === 'DONE' ? 'good' : search.status === 'FAILED' ? 'bad' : 'warn'}>{search.status === 'DONE' ? 'Finished' : search.status === 'FAILED' ? 'Stopped' : 'Running'}</Pill>
                <span style={{ flex: 1 }} />
                <button className="btn sm" onClick={() => go('leads')}>View leads<Icon name="arrow" className="arrow" /></button>
              </div>
            </>
          )}
        </div>
      </Reveal>
    </>
  );
}
