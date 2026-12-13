import { ReactNode } from 'react';

const ICONS = {
  dashboard: <><rect x="3" y="3" width="7" height="7" rx="1.6" /><rect x="14" y="3" width="7" height="7" rx="1.6" /><rect x="14" y="14" width="7" height="7" rx="1.6" /><rect x="3" y="14" width="7" height="7" rx="1.6" /></>,
  find: <><circle cx="11" cy="11" r="7" /><path d="m21 21-4.3-4.3" /></>,
  leads: <><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M22 21v-2a4 4 0 0 0-3-3.87" /><path d="M16 3.13a4 4 0 0 1 0 7.75" /></>,
  outreach: <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3 7 9 6 9-6" /></>,
  sources: <><ellipse cx="12" cy="5" rx="8" ry="3" /><path d="M4 5v6c0 1.66 3.58 3 8 3s8-1.34 8-3V5" /><path d="M4 11v6c0 1.66 3.58 3 8 3s8-1.34 8-3v-6" /></>,
  suppression: <><circle cx="12" cy="12" r="9" /><path d="m5.6 5.6 12.8 12.8" /></>,
  logout: <><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" /><path d="m16 17 5-5-5-5" /><path d="M21 12H9" /></>,
  bell: <><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" /><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" /></>,
  arrow: <><path d="M5 12h14" /><path d="m12 5 7 7-7 7" /></>,
  info: <><circle cx="12" cy="12" r="9" /><path d="M12 16v-4" /><path d="M12 8h.01" /></>,
  check: <path d="m5 12 5 5L20 7" />
};
export type IconName = keyof typeof ICONS;

export const Icon = ({ name, className }: { name: IconName; className?: string }) => (
  <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{ICONS[name]}</svg>
);

export const Pill = ({ tone = 'neutral', children }: { tone?: 'good' | 'warn' | 'bad' | 'soft' | 'neutral'; children: ReactNode }) => (
  <span className={`pill ${tone === 'neutral' ? '' : tone}`}>{children}</span>
);

export const Avatar = ({ name }: { name: string }) => {
  const letters = (name || '?').trim().split(/\s+/).slice(0, 2).map((w) => Array.from(w)[0] || '').join('').toUpperCase();
  return <span className="avatar" aria-hidden="true">{letters || '?'}</span>;
};

export const ScoreBar = ({ score }: { score: number | null }) => {
  if (score == null) return <span className="muted">-</span>;
  const tone = score >= 75 ? 'good' : score >= 50 ? 'warn' : '';
  return <span className={`score ${tone}`} title={`Fit score ${score} of 100`}><b>{score}</b><i><span style={{ width: `${Math.max(4, Math.min(100, score))}%` }} /></i></span>;
};

export const Empty = ({ title, icon = 'find', children }: { title: string; icon?: IconName; children?: ReactNode }) => (
  <div className="empty"><div className="empty-icon"><Icon name={icon} /></div><b>{title}</b>{children}</div>
);

export const Toast = ({ text, bad }: { text: string; bad?: boolean }) => (
  <div className={`toast ${bad ? 'bad' : ''}`} role={bad ? 'alert' : 'status'}><Icon name={bad ? 'info' : 'check'} /><span>{text}</span></div>
);

const langNames = typeof Intl !== 'undefined' && 'DisplayNames' in Intl ? new Intl.DisplayNames(['en'], { type: 'language' }) : null;
export const languageName = (code: string | null | undefined) => {
  if (!code) return '';
  try { return langNames?.of(code) || code; } catch { return code; }
};
