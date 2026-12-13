import { useEffect, useMemo, useState } from 'react';
import { api, errorText } from '../api';
import type { Lead, Meta, Search } from '../types';
import { Avatar, Empty, Pill, ScoreBar } from '../components/ui';

type Scope = 'latest' | 'all' | string; // a search id as text, "latest" or "all"

const when = (iso?: string) => (iso ? new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) : '');

export default function Leads({ meta, query, onClearQuery, onDrafted, say }: { meta: Meta; query: string; onClearQuery: () => void; onDrafted: () => void; say: (t: string, bad?: boolean) => void }) {
  const [searches, setSearches] = useState<Search[] | null>(null);
  const [scope, setScope] = useState<Scope>('latest');
  const [allLeads, setLeads] = useState<Lead[] | null>(null);
  const [source, setSource] = useState('');
  const [selected, setSelected] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  const [seen, setSeen] = useState<string[]>([]);
  const [tick, setTick] = useState(0);
  const [sort, setSort] = useState<'fit' | 'name' | 'country'>('fit');
  const [onlyEmail, setOnlyEmail] = useState(false);
  const missingProfile = !meta.profile.business_name || !meta.profile.offer;

  const latest = searches && searches.length ? searches[0] : null;
  const current: Search | null = scope === 'all' ? null : scope === 'latest' ? latest : searches?.find((s) => String(s.id) === scope) ?? null;
  const running = current?.status === 'RUNNING';

  const q = query.trim().toLowerCase();
  const filtered = useMemo(() => (allLeads && q ? allLeads.filter((l) => [l.company_name, l.domain, l.email, l.country_name, l.description_en].some((v) => (v || '').toLowerCase().includes(q))) : allLeads), [allLeads, q]);
  const leads = useMemo(() => {
    if (!filtered) return filtered;
    const rows = onlyEmail ? filtered.filter((l) => l.email) : [...filtered];
    if (sort === 'name') rows.sort((a, b) => (a.company_name || '').localeCompare(b.company_name || ''));
    if (sort === 'country') rows.sort((a, b) => (a.country_name || '~').localeCompare(b.country_name || '~'));
    return rows;
  }, [filtered, sort, onlyEmail]);

  useEffect(() => {
    api<{ searches: Search[] }>('/searches').then((r) => setSearches(r.searches)).catch(() => setSearches([]));
  }, [tick]);

  useEffect(() => {
    if (searches === null) return;
    const params = new URLSearchParams();
    if (scope !== 'all') {
      if (!current) { setLeads([]); return; }
      params.set('search_id', String(current.id));
    }
    if (source) params.set('source', source);
    api<{ leads: Lead[] }>('/leads' + (params.toString() ? `?${params}` : ''))
      .then((r) => setLeads(r.leads)).catch((e) => { say(errorText(e), true); setLeads([]); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope, source, searches, tick, say]);

  // while the shown search is still running, keep refreshing so new leads appear
  useEffect(() => {
    if (!running) return;
    const t = window.setInterval(() => setTick((n) => n + 1), 3000);
    return () => window.clearInterval(t);
  }, [running]);

  useEffect(() => {
    if (allLeads && source === '') setSeen([...new Set(allLeads.flatMap((l) => l.found_via))]);
  }, [allLeads, source]);

  const changeScope = (s: Scope) => { setScope(s); setSource(''); setSelected([]); setLeads(null); };

  const sourceLabels = useMemo(() => [...new Set([...meta.sources.filter((s) => s.available && !s.enrichment).map((s) => s.label), ...seen])], [meta.sources, seen]);
  const canDraft = (l: Lead) => Boolean(l.email) && !l.region_blocked && l.status !== 'CONTACTED';
  const toggle = (id: number) => setSelected((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const selectable = (leads || []).filter(canDraft);

  const draft = async () => {
    setBusy(true);
    try {
      const r = await api<{ created: number; skipped: { company: string; reason: string }[] }>('/drafts', { method: 'POST', body: { lead_ids: selected, search_id: current?.id } });
      const extra = r.skipped.length ? ` ${r.skipped.length} skipped (${r.skipped[0].reason}).` : '';
      say(`${r.created} draft${r.created === 1 ? '' : 's'} created.${extra}`, r.created === 0);
      if (r.created > 0) { setSelected([]); onDrafted(); }
    } catch (e) { say(errorText(e), true); } finally { setBusy(false); }
  };

  const csvParams = new URLSearchParams();
  if (current) csvParams.set('search_id', String(current.id));
  if (source) csvParams.set('source', source);

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Leads</h1>
          <p className="muted">
            {leads ? `${leads.length} compan${leads.length === 1 ? 'y' : 'ies'}` : 'Loading…'}
            {current ? ` from “${current.category}” · ${current.region_label}` : ' from every search'} · best fit first
            {running && ' · search still running'}
          </p>
        </div>
        <div className="row">
          <select className="input scope" aria-label="Which leads to show" value={scope} onChange={(e) => changeScope(e.target.value)}>
            {latest && <option value="latest">Latest search: {latest.category} · {latest.region_label}</option>}
            {(searches || []).slice(1).map((s) => <option key={s.id} value={String(s.id)}>{s.category} · {s.region_label} · {when(s.created_at)}</option>)}
            <option value="all">All leads (every search)</option>
          </select>
          <a className="btn" href={'/api/leads.csv' + (csvParams.toString() ? `?${csvParams}` : '')}>Export CSV</a>
        </div>
      </div>
      {scope !== 'all' && (
        <p className="muted small" style={{ margin: '-10px 6px 16px' }}>
          Showing only this search. Older searches are saved in the background. <button className="link-btn" onClick={() => changeScope('all')}>See all leads</button>
        </p>
      )}
      {q && <div className="row" style={{ marginBottom: 14 }}><Pill tone="soft">Search: {query}</Pill><button className="link-btn" onClick={onClearQuery}>Clear search</button></div>}
      {missingProfile && <div className="banner">Before drafting emails, fill in <b>Your business</b> on the Data sources page, so the drafts know who is writing and what you sell.</div>}
      <div className="row" style={{ marginBottom: 16 }}>
        <button className={`chip-btn ${source === '' ? 'on' : ''}`} onClick={() => setSource('')}>All sources</button>
        {sourceLabels.map((l) => <button key={l} className={`chip-btn ${source === l ? 'on' : ''}`} onClick={() => setSource(l)}>{l}</button>)}
        <span style={{ flex: 1 }} />
        <label className="switch"><input type="checkbox" checked={onlyEmail} onChange={(e) => setOnlyEmail(e.target.checked)} />Only with email</label>
        <select className="input sort" aria-label="Sort leads" value={sort} onChange={(e) => setSort(e.target.value as 'fit' | 'name' | 'country')}>
          <option value="fit">Best fit first</option><option value="name">Company A–Z</option><option value="country">Country</option>
        </select>
        {selectable.length > 0 && <button className="link-btn" onClick={() => setSelected(selected.length === selectable.length ? [] : selectable.map((l) => l.id))}>{selected.length === selectable.length ? 'Clear selection' : `Select all with email (${selectable.length})`}</button>}
      </div>
      <div className="card flush">
        {leads && leads.length === 0 ? (
          scope !== 'all' && !current
            ? <Empty title="No search yet" icon="find">Run a search on the Find Buyers page and its leads will appear here.</Empty>
            : <Empty title={running ? 'Looking for companies…' : 'No leads here'} icon="leads">{running ? 'New leads appear on this page as they are found.' : scope !== 'all' ? 'This search found no usable companies. Try another wording or region, or look at All leads.' : 'Run a search on the Find Buyers page and the results will appear here.'}</Empty>
        ) : (
          <div className="table-wrap">
            <table>
              <thead><tr><th style={{ width: 44 }} /><th>Company</th><th>Country</th><th>Contact</th><th>Found via</th><th>Fit</th><th>Why</th></tr></thead>
              <tbody>
                {leads === null
                  ? Array.from({ length: 5 }, (_, i) => <tr key={i}><td colSpan={7}><div className="skeleton" style={{ width: `${60 + ((i * 13) % 35)}%` }} /></td></tr>)
                  : leads.map((l) => (
                    <tr key={l.id} className={selected.includes(l.id) ? 'picked' : ''}>
                      <td><input type="checkbox" aria-label={`Select ${l.company_name}`} disabled={!canDraft(l)} checked={selected.includes(l.id)} onChange={() => toggle(l.id)} /></td>
                      <td style={{ minWidth: 270, maxWidth: 330 }}>
                        <div className="who">
                          <Avatar name={l.company_name || l.domain} />
                          <div>
                            <div className="company-name">{l.company_name}</div>
                            <div className="company-sub"><a href={l.website_url} target="_blank" rel="noreferrer noopener">{l.domain}</a></div>
                            {l.description_en && <div className="company-sub">{l.description_en}</div>}
                          </div>
                        </div>
                      </td>
                      <td>{l.country_name || <span className="muted">Not stated</span>}{l.region_blocked && <div style={{ marginTop: 5 }}><Pill tone="warn">Outreach skipped</Pill></div>}</td>
                      <td>
                        {l.email ? <div>{l.email}{l.email_source && l.email_source !== 'Website' && <div className="company-sub">via {l.email_source}</div>}</div> : <span className="muted">No email found</span>}
                        {l.phone && <div className="company-sub">{l.phone}</div>}
                      </td>
                      <td><div className="pills">{l.found_via.map((v) => <Pill tone="soft" key={v}>{v}</Pill>)}</div></td>
                      <td><ScoreBar score={l.score} />{l.status === 'CONTACTED' && <div style={{ marginTop: 6 }}><Pill tone="good">Contacted</Pill></div>}</td>
                      <td className="muted" style={{ maxWidth: 240 }}>{l.score_reason}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {selected.length > 0 && (
        <div className="action-bar" role="region" aria-label="Selected leads">
          <span><b>{selected.length}</b> selected</span>
          <button className="btn sm" onClick={() => setSelected([])}>Clear</button>
          <button className="btn primary sm" disabled={busy || missingProfile} onClick={draft} title={missingProfile ? 'Fill in "Your business" on the Data sources page first' : ''}>{busy ? 'Writing drafts…' : 'Draft outreach'}</button>
        </div>
      )}
    </>
  );
}
