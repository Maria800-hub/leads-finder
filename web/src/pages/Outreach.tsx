import { useCallback, useEffect, useState } from 'react';
import { api, errorText } from '../api';
import type { Draft, Meta } from '../types';
import { Avatar, Empty, Pill, languageName } from '../components/ui';

export default function Outreach({ meta, reloadMeta, say }: { meta: Meta; reloadMeta: () => void; say: (t: string, bad?: boolean) => void }) {
  const [drafts, setDrafts] = useState<Draft[] | null>(null);
  const [activeId, setActiveId] = useState<number | null>(null);
  const [lang, setLang] = useState<'en' | 'local'>('en');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const r = await api<{ drafts: Draft[] }>('/drafts');
      setDrafts(r.drafts);
      setActiveId((cur) => (cur && r.drafts.some((d) => d.id === cur) ? cur : r.drafts.find((d) => d.status === 'PENDING')?.id ?? r.drafts[0]?.id ?? null));
    } catch (e) { say(errorText(e), true); setDrafts([]); }
  }, [say]);
  useEffect(() => { load(); }, [load]);

  const active = drafts?.find((d) => d.id === activeId) || null;
  useEffect(() => {
    if (!active) return;
    setLang('en');
    setSubject(active.subject_en);
    setBody(active.body_en);
  }, [active?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const switchLang = (next: 'en' | 'local') => {
    if (!active) return;
    // keep unsaved edits of the current version in memory before switching
    if (lang === 'en') { active.subject_en = subject; active.body_en = body; } else { active.subject_local = subject; active.body_local = body; }
    setLang(next);
    setSubject(next === 'en' ? active.subject_en : active.subject_local || '');
    setBody(next === 'en' ? active.body_en : active.body_local || '');
  };

  const save = async () => {
    if (!active) return;
    const payload = lang === 'en' ? { subject_en: subject, body_en: body } : { subject_local: subject, body_local: body };
    await api(`/drafts/${active.id}`, { method: 'PUT', body: payload });
  };

  const send = async () => {
    if (!active) return;
    setBusy(true);
    try {
      await save();
      const r = await api<{ simulated: boolean }>(`/drafts/${active.id}/send`, { method: 'POST', body: { language: lang } });
      say(r.simulated ? 'Simulation: marked as sent, nothing was really emailed.' : 'Email sent from your mailbox.');
      await load(); reloadMeta();
    } catch (e) { say(errorText(e), true); await load(); } finally { setBusy(false); }
  };

  const skip = async () => {
    if (!active) return;
    try { await api(`/drafts/${active.id}/skip`, { method: 'POST' }); await load(); } catch (e) { say(errorText(e), true); }
  };

  const open = drafts?.filter((d) => d.status === 'PENDING').length ?? 0;
  const live = meta.send.mode === 'live';
  const pending = active?.status === 'PENDING';

  return (
    <>
      <div className="page-head"><div><h1>Outreach</h1><p className="muted">{open} draft{open === 1 ? '' : 's'} waiting for your approval. Nothing is sent until you approve it.</p></div></div>
      {!live && <div className="banner soft">Simulation mode: approving only marks the draft as sent, and no real emails are sent.</div>}
      {drafts && drafts.length === 0 ? (
        <div className="card"><Empty title="No drafts yet" icon="outreach">Select leads on the Leads page and press <b>Draft outreach</b>.</Empty></div>
      ) : (
        <div className="split">
          <div className="card flush">
            {(drafts || []).map((d) => (
              <button key={d.id} className={`list-item ${d.id === activeId ? 'active' : ''}`} onClick={() => setActiveId(d.id)}>
                <Avatar name={d.company_name} />
                <span className="grow">
                  <b>{d.company_name}</b>
                  <span className="muted small">{d.country_name || 'Country not stated'}</span>
                </span>
                <span className={`status-dot ${d.status === 'SENT' ? 'sent' : d.status === 'PENDING' ? 'wait' : ''}`} title={d.status === 'SENT' ? (d.simulated ? 'Sent (simulated)' : 'Sent') : d.status === 'PENDING' ? 'Waiting for approval' : d.status.toLowerCase()} />
              </button>
            ))}
          </div>
          {active && (
            <div className="card">
              <div className="mail-head">
                <div><span className="label">From (your own email)</span>{meta.send.from_email ? <span>{meta.send.from_email} <Pill tone="good">Connected</Pill></span> : <span className="muted">Not connected yet</span>}</div>
                <div><span className="label">To</span>{active.to_email}</div>
              </div>
              {pending && active.local_language && active.body_local && (
                <div className="field">
                  <span className="label">Send in</span>
                  <div className="seg" role="group" aria-label="Send language">
                    <button className={lang === 'en' ? 'on' : ''} onClick={() => switchLang('en')}>English (default)</button>
                    <button className={lang === 'local' ? 'on' : ''} onClick={() => switchLang('local')}>Local language: {languageName(active.local_language)}</button>
                  </div>
                  {lang === 'local' && <p className="hint">AI translations can contain mistakes. Check this text, or ask someone who speaks the language, before sending. The English version is below for comparison.</p>}
                </div>
              )}
              <div className="field"><label htmlFor="subj">Subject</label><input id="subj" className="input" value={subject} onChange={(e) => setSubject(e.target.value)} disabled={!pending} /></div>
              <div className="field"><label htmlFor="body">Message</label><textarea id="body" className="input" value={body} onChange={(e) => setBody(e.target.value)} disabled={!pending} dir={lang === 'local' && ['ar', 'he', 'fa', 'ur'].includes(active.local_language || '') ? 'rtl' : 'ltr'} /></div>
              {lang === 'local' && <details className="english" open><summary>English version</summary><pre>{active.body_en}</pre></details>}
              <div className="footer-preview"><b>Added automatically at the bottom</b>To stop receiving emails from us, unsubscribe here: (a personal link for this recipient)<br />{meta.profile.address || 'Your postal address (add it on the Data Sources page)'}</div>
              <div className="pills" style={{ marginBottom: 20 }}>
                <Pill tone="good">Opt-out link included</Pill>
                <Pill tone={active.checks.not_suppressed ? 'good' : 'bad'}>{active.checks.not_suppressed ? 'Not on suppression list' : 'On suppression list'}</Pill>
                <Pill tone={active.checks.region_allowed ? 'good' : 'bad'}>{active.checks.region_allowed ? 'Region allowed' : 'Region skipped'}</Pill>
                <Pill tone={active.checks.quota_left > 0 ? 'soft' : 'bad'}>{active.checks.quota_left} sends left today</Pill>
              </div>
              {active.error && pending && <div className="banner bad">{active.error}</div>}
              {pending ? (
                <div className="row">
                  <button className="btn primary" disabled={busy || !active.checks.not_suppressed || !active.checks.region_allowed || active.checks.quota_left <= 0} onClick={send}>{busy ? 'Sending…' : live ? 'Approve and send from my email' : 'Approve (simulation)'}</button>
                  <button className="btn" disabled={busy} onClick={async () => { try { await save(); say('Draft saved.'); } catch (e) { say(errorText(e), true); } }}>Save edits</button>
                  <button className="btn danger" disabled={busy} onClick={skip}>Skip lead</button>
                </div>
              ) : <p className="muted">This draft is {active.status === 'SENT' ? (active.simulated ? 'marked as sent (simulation)' : 'sent') : active.status.toLowerCase()}.</p>}
            </div>
          )}
        </div>
      )}
    </>
  );
}
