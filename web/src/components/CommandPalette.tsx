import { useEffect, useMemo, useRef, useState } from 'react';
import { Icon, type IconName } from './ui';

export interface Command { id: string; label: string; icon: IconName; hint?: string; group: string; run: () => void }

export default function CommandPalette({ open, onClose, commands, onSearch }: { open: boolean; onClose: () => void; commands: Command[]; onSearch: (q: string) => void }) {
  const [text, setText] = useState('');
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);

  const items = useMemo(() => {
    const q = text.trim().toLowerCase();
    const list = commands.filter((c) => !q || c.label.toLowerCase().includes(q));
    if (q) list.unshift({ id: 'search', label: `Search leads for “${text.trim()}”`, icon: 'find', group: 'Search', hint: 'Enter', run: () => onSearch(text.trim()) });
    return list;
  }, [text, commands, onSearch]);

  useEffect(() => { if (open) { setText(''); setActive(0); window.setTimeout(() => input.current?.focus(), 20); } }, [open]);
  useEffect(() => { setActive(0); }, [text]);
  if (!open) return null;

  const choose = (i: number) => { const it = items[i]; if (it) { onClose(); it.run(); } };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(items.length - 1, a + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(0, a - 1)); }
    else if (e.key === 'Enter') { e.preventDefault(); choose(active); }
    else if (e.key === 'Escape') { e.preventDefault(); onClose(); }
  };

  let lastGroup = '';
  return (
    <div className="palette-scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="palette" role="dialog" aria-modal="true" aria-label="Command palette" onKeyDown={onKey}>
        <div className="palette-input">
          <Icon name="find" />
          <input ref={input} value={text} onChange={(e) => setText(e.target.value)} placeholder="Go to a page, or type to search your leads…" aria-label="Command" role="combobox" aria-expanded="true" aria-controls="palette-list" />
          <kbd>Esc</kbd>
        </div>
        <div className="palette-list" id="palette-list" role="listbox">
          {items.length === 0 && <p className="muted" style={{ padding: 18 }}>Nothing matches.</p>}
          {items.map((it, i) => {
            const header = it.group !== lastGroup ? <div className="palette-group" key={`g-${it.group}`}>{it.group}</div> : null;
            lastGroup = it.group;
            return (
              <div key={it.id}>
                {header}
                <button className={`palette-item ${i === active ? 'active' : ''}`} role="option" aria-selected={i === active} onMouseEnter={() => setActive(i)} onClick={() => choose(i)}>
                  <Icon name={it.icon} />{it.label}{it.hint && <span className="hint muted">{it.hint}</span>}
                </button>
              </div>
            );
          })}
        </div>
        <div className="palette-foot"><span><kbd>↑</kbd> <kbd>↓</kbd> to move</span><span><kbd>Enter</kbd> to open</span></div>
      </div>
    </div>
  );
}
