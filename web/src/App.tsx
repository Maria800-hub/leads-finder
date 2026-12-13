import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { api, errorText } from './api';
import type { Meta } from './types';
import { Icon, Toast, type IconName } from './components/ui';
import Dashboard from './pages/Dashboard';
import FindBuyers from './pages/FindBuyers';
import Leads from './pages/Leads';
import Outreach from './pages/Outreach';
import DataSources from './pages/DataSources';
import Suppression from './pages/Suppression';
import Login, { type AuthUser } from './pages/Login';
import CommandPalette, { type Command } from './components/CommandPalette';

export type TabId = 'dashboard' | 'find' | 'leads' | 'outreach' | 'sources' | 'suppression';
const TABS: { id: TabId; label: string; icon: IconName }[] = [
  { id: 'dashboard', label: 'Dashboard', icon: 'dashboard' },
  { id: 'find', label: 'Find Buyers', icon: 'find' },
  { id: 'leads', label: 'Leads', icon: 'leads' },
  { id: 'outreach', label: 'Outreach', icon: 'outreach' },
  { id: 'sources', label: 'Data Sources', icon: 'sources' },
  { id: 'suppression', label: 'Suppression List', icon: 'suppression' }
];

const readHash = (): TabId => {
  const h = window.location.hash.replace('#', '');
  return TABS.find((t) => t.id === h)?.id ?? 'dashboard';
};

const LogoMark = () => (
  <svg viewBox="0 0 40 40" aria-hidden="true">
    <path d="M3 33 17 5l6 12-8 16z" fill="#7cf0b8" />
    <path d="M17 5 37 33H21l-4-8z" fill="#fff" />
    <path d="M3 33h14l4-8-6-4z" fill="#2fd08c" />
  </svg>
);

function Bell({ meta, go }: { meta: Meta; go: (id: TabId) => void }) {
  const [open, setOpen] = useState(false);
  const [waiting, setWaiting] = useState<number | null>(null);
  const todo: string[] = [];
  if (!meta.profile.business_name || !meta.profile.offer) todo.push('Fill in "Your business" before drafting emails');
  const count = (waiting ?? 0) + todo.length;

  useEffect(() => {
    api<{ drafts: { status: string }[] }>('/drafts').then((r) => setWaiting(r.drafts.filter((d) => d.status === 'PENDING').length)).catch(() => setWaiting(0));
  }, [open]);

  return (
    <>
      <button className="icon-btn" aria-label="Notifications" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <Icon name="bell" />{count > 0 && <span className="badge">{count}</span>}
      </button>
      {open && (
        <>
          <div className="scrim" onClick={() => setOpen(false)} />
          <div className="popover" role="dialog" aria-label="Notifications">
            <h3>Notifications</h3>
            <div className="item">
              <span>{waiting ? `${waiting} draft${waiting === 1 ? '' : 's'} waiting for approval` : 'No drafts waiting'}</span>
              {waiting ? <button className="link-btn" onClick={() => { setOpen(false); go('outreach'); }}>Review</button> : null}
            </div>
            {todo.map((t) => (
              <div className="item" key={t}><span>{t}</span><button className="link-btn" onClick={() => { setOpen(false); go('sources'); }}>Open</button></div>
            ))}
            {!todo.length && !waiting && <p className="muted small" style={{ marginTop: 8 }}>You are all caught up.</p>}
          </div>
        </>
      )}
    </>
  );
}

export default function App() {
  const [tab, setTab] = useState<TabId>(readHash());
  const [session, setSession] = useState<{ auth_required: boolean; authenticated: boolean; user?: AuthUser | null } | null>(null);
  const [meta, setMeta] = useState<Meta | null>(null);
  const [toast, setToast] = useState<{ text: string; bad?: boolean } | null>(null);
  const [fatal, setFatal] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [draftQuery, setDraftQuery] = useState('');
  const [paletteOpen, setPaletteOpen] = useState(false);
  const navRef = useRef<HTMLElement>(null);
  const [ind, setInd] = useState({ y: 0, h: 0, on: false });

  const say = useCallback((text: string, bad = false) => {
    setToast({ text, bad });
    window.setTimeout(() => setToast(null), bad ? 6000 : 3500);
  }, []);

  const go = useCallback((id: TabId) => { window.location.hash = id; setTab(id); }, []);

  useEffect(() => {
    const onHash = () => setTab(readHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const loadMeta = useCallback(async () => {
    try { setMeta(await api<Meta>('/meta')); setFatal(null); }
    catch (e) { setFatal(errorText(e)); }
  }, []);

  useEffect(() => {
    api<{ auth_required: boolean; authenticated: boolean; user?: AuthUser | null }>('/session')
      .then((s) => { setSession(s); if (s.authenticated) loadMeta(); })
      .catch((e) => setFatal(errorText(e)));
  }, [loadMeta]);

  // Ctrl/Cmd + K opens the command palette
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setPaletteOpen((o) => !o); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // soft light that follows the cursor on cards marked .spot
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const el = (e.target as HTMLElement | null)?.closest?.('.spot') as HTMLElement | null;
      if (!el) return;
      const r = el.getBoundingClientRect();
      el.style.setProperty('--mx', `${e.clientX - r.left}px`);
      el.style.setProperty('--my', `${e.clientY - r.top}px`);
    };
    document.addEventListener('pointermove', onMove, { passive: true });
    return () => document.removeEventListener('pointermove', onMove);
  }, []);

  // sliding highlight behind the active menu item
  const hasMeta = meta !== null;
  useLayoutEffect(() => {
    const place = () => {
      const el = navRef.current?.querySelector('.nav-item.active') as HTMLElement | null;
      if (el) setInd({ y: el.offsetTop, h: el.offsetHeight, on: true });
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [tab, hasMeta]);

  if (fatal && !meta) return <div className="content"><div className="banner bad">Could not reach the server: {fatal}</div></div>;
  if (!session) return null;
  if (session.auth_required && !session.authenticated) {
    return <Login onDone={(user) => { setSession({ ...session, authenticated: true, user }); loadMeta(); }} />;
  }
  if (!meta) return null;

  const live = meta.send.mode === 'live';
  const commands: Command[] = [
    ...TABS.map((t) => ({ id: `go-${t.id}`, label: t.label, icon: t.icon, group: 'Go to', run: () => go(t.id) })),
    { id: 'new', label: 'Start a new buyer search', icon: 'find' as IconName, group: 'Actions', run: () => go('find') }
  ];
  const initial = (session.user?.name || meta.profile.sender_name || meta.profile.business_name || 'U').trim().charAt(0).toUpperCase();

  return (
    <div className="shell">
      <aside className="side">
        <div className="brand"><span className="brand-mark"><LogoMark /></span>Leads_Gen</div>
        <nav className="nav" aria-label="Main" ref={navRef}>
          <span className="nav-ind" aria-hidden="true" style={{ transform: `translateY(${ind.y}px)`, height: ind.h, opacity: ind.on ? 1 : 0 }} />
          {TABS.map((t) => (
            <button key={t.id} className={`nav-item ${tab === t.id ? 'active' : ''}`} aria-current={tab === t.id ? 'page' : undefined} onClick={() => go(t.id)}>
              <Icon name={t.icon} />{t.label}
            </button>
          ))}
        </nav>
        <div className="spacer" />
        <div className="side-foot">
          <div className="mode-card">
            <span className="mode-title"><span className={`mode-dot ${live ? '' : 'sim'}`} />{live ? 'Live Sending' : 'Simulation Mode'}</span>
            <p>{live ? '' : 'Nothing is really sent. '}Sent today: {meta.send.sent_today} of {meta.send.daily_limit}</p>
          </div>
          {session.auth_required && (
            <button className="logout" onClick={async () => { await api('/logout', { method: 'POST' }); window.location.reload(); }}><Icon name="logout" />Log out</button>
          )}
        </div>
      </aside>
      <div className="content">
        <div className="topbar">
          <form className="search-box" role="search" onSubmit={(e) => { e.preventDefault(); setQuery(draftQuery.trim()); go('leads'); }}>
            <Icon name="find" />
            <input aria-label="Search leads" placeholder="Search leads by company, country or email…" value={draftQuery} onChange={(e) => { setDraftQuery(e.target.value); if (!e.target.value) setQuery(''); }} />
            <kbd role="button" tabIndex={0} title="Open the command menu" onClick={() => setPaletteOpen(true)} onKeyDown={(e) => { if (e.key === 'Enter') setPaletteOpen(true); }}>Ctrl K</kbd>
          </form>
          <div className="spacer" />
          <Bell meta={meta} go={go} />
          <span className="me" title={session.user ? `${session.user.name} (${session.user.email})` : (meta.profile.sender_name || meta.profile.business_name || '')}>{initial}</span>
        </div>
        <main className="main" key={tab}>
          {tab === 'dashboard' && <Dashboard meta={meta} go={go} />}
          {tab === 'find' && <FindBuyers meta={meta} onViewLeads={() => go('leads')} say={say} />}
          {tab === 'leads' && <Leads meta={meta} query={query} onClearQuery={() => { setQuery(''); setDraftQuery(''); }} onDrafted={() => go('outreach')} say={say} />}
          {tab === 'outreach' && <Outreach meta={meta} reloadMeta={loadMeta} say={say} />}
          {tab === 'sources' && <DataSources meta={meta} reloadMeta={loadMeta} say={say} />}
          {tab === 'suppression' && <Suppression say={say} />}
        </main>
      </div>
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} commands={commands} onSearch={(q) => { setDraftQuery(q); setQuery(q); go('leads'); }} />
      {toast && <Toast text={toast.text} bad={toast.bad} />}
    </div>
  );
}
