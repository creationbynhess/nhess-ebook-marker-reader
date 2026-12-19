import { useState } from 'react';
import type { Annotation, AnnotationKind } from '../../lib/types';
import { HIGHLIGHT_COLORS } from '../../lib/types';
import type { TocItem } from '../../lib/epub';
import { Icon, fmtDate } from '../ui';
import type { ReaderHandle } from './types';

type Tab = 'contents' | AnnotationKind;

export function ColorDots({ value, onPick, size = 22 }: { value?: string; onPick: (c: string) => void; size?: number }) {
  return (
    <div className="dots" role="group" aria-label="Color">
      {Object.entries(HIGHLIGHT_COLORS).map(([k, c]) => (
        <button key={k} className={`dot ${value === k ? 'on' : ''}`} style={{ background: `rgb(${c.css})`, width: size, height: size }}
          aria-label={`${c.label} color`} aria-pressed={value === k} onMouseDown={(e) => e.preventDefault()} onClick={() => onPick(k)} />
      ))}
    </div>
  );
}

export function SidePanel({ epub, toc, currentUnit, annotations, handle, onGo, onUpdate, onDelete, onClose, initialTab }: {
  epub: boolean; toc: TocItem[]; currentUnit: number; annotations: Annotation[];
  handle: React.RefObject<ReaderHandle | null>;
  onGo: (a: Annotation) => void; onUpdate: (id: string, p: Partial<Annotation>) => void; onDelete: (id: string) => void;
  onClose: () => void; initialTab?: Tab;
}) {
  const [tab, setTab] = useState<Tab>(initialTab ?? (epub ? 'contents' : 'highlight'));
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [confirmDel, setConfirmDel] = useState<string | null>(null);

  const tabs: { id: Tab; label: string; icon: string }[] = [
    ...(epub ? [{ id: 'contents' as Tab, label: 'Contents', icon: 'list' }] : []),
    { id: 'highlight', label: 'Highlights', icon: 'highlight' },
    { id: 'underline', label: 'Underlines', icon: 'underline' },
    { id: 'note', label: 'Notes', icon: 'note' },
    { id: 'bookmark', label: 'Bookmarks', icon: 'bookmark' },
  ];
  const items = annotations.filter((a) => a.kind === tab).sort((a, b) => a.unit - b.unit || (a.start ?? 0) - (b.start ?? 0) || a.createdAt - b.createdAt);
  const label = (u: number) => handle.current?.unitLabel(u) ?? `Section ${u + 1}`;

  return (
    <aside className="panel" aria-label="Contents and annotations">
      <div className="panel-head">
        <h2>Marks &amp; contents</h2>
        <button className="icon-btn" onClick={onClose} aria-label="Close panel"><Icon name="close" /></button>
      </div>
      <div className="tabs" role="tablist">
        {tabs.map((t) => {
          const n = t.id === 'contents' ? toc.length : annotations.filter((a) => a.kind === t.id).length;
          return (
            <button key={t.id} role="tab" aria-label={t.label} title={t.label} aria-selected={tab === t.id} className={`tab ${tab === t.id ? 'on' : ''}`} onClick={() => setTab(t.id)}>
              <Icon name={t.icon} size={16} /><span>{t.label}</span>{t.id !== 'contents' && <em>{n}</em>}
            </button>
          );
        })}
      </div>

      <div className="panel-body">
        {tab === 'contents' && (
          <ol className="toc">
            {toc.map((t, i) => (
              <li key={i} style={{ paddingLeft: t.depth * 14 }}>
                <button className={`toc-item ${t.spine === currentUnit ? 'on' : ''}`} onClick={() => handle.current?.goTo({ unit: t.spine, frag: t.frag || undefined })}>{t.title}</button>
              </li>
            ))}
          </ol>
        )}

        {tab !== 'contents' && items.length === 0 && (
          <div className="panel-empty">
            <Icon name={tab === 'bookmark' ? 'bookmark' : tab === 'note' ? 'note' : tab === 'underline' ? 'underline' : 'highlight'} size={26} />
            <p>{tab === 'bookmark' ? 'No bookmarks yet. Tap the bookmark button in the top bar to save a spot.' : `No ${tab}s yet. Select some text in the book to add one.`}</p>
          </div>
        )}

        {tab !== 'contents' && items.map((a) => (
          <div key={a.id} className="ann" style={{ ['--c' as string]: (HIGHLIGHT_COLORS[a.color] ?? HIGHLIGHT_COLORS.blue).css }}>
            <button className="ann-main" onClick={() => onGo(a)} aria-label={`Go to ${a.kind} in ${label(a.unit)}`}>
              <span className="ann-bar" />
              <span className="ann-body">
                {a.kind === 'bookmark'
                  ? <span className="ann-quote strong">{a.text || label(a.unit)}</span>
                  : <span className="ann-quote">“{a.quote.length > 220 ? a.quote.slice(0, 220) + '…' : a.quote}”</span>}
                {a.kind === 'note' && a.text && editing !== a.id && <span className="ann-note">{a.text}</span>}
                <span className="ann-meta">{label(a.unit)} · {fmtDate(a.createdAt)}</span>
              </span>
            </button>

            {editing === a.id && (
              <div className="ann-edit">
                <textarea autoFocus rows={a.kind === 'bookmark' ? 1 : 3} value={draft} onChange={(e) => setDraft(e.target.value)}
                  placeholder={a.kind === 'bookmark' ? 'Bookmark title (optional)' : 'Write your note…'} aria-label={a.kind === 'bookmark' ? 'Bookmark title' : 'Note text'} />
                <div className="row end">
                  <button className="btn ghost sm" onClick={() => setEditing(null)}>Cancel</button>
                  <button className="btn primary sm" onClick={() => { onUpdate(a.id, { text: draft.trim() }); setEditing(null); }}>Save</button>
                </div>
              </div>
            )}

            <div className="ann-tools">
              {a.kind !== 'bookmark' && <ColorDots value={a.color} size={16} onPick={(c) => onUpdate(a.id, { color: c })} />}
              <span className="grow" />
              {(a.kind === 'note' || a.kind === 'bookmark') && (
                <button className="icon-btn sm" aria-label={a.kind === 'note' ? 'Edit note' : 'Edit bookmark title'} onClick={() => { setEditing(a.id); setDraft(a.text); }}><Icon name="edit" size={16} /></button>
              )}
              {confirmDel === a.id
                ? <button className="btn danger sm" onClick={() => { onDelete(a.id); setConfirmDel(null); }} aria-label="Confirm delete">Delete?</button>
                : <button className="icon-btn sm" aria-label={`Delete ${a.kind}`} onClick={() => { setConfirmDel(a.id); window.setTimeout(() => setConfirmDel((c) => (c === a.id ? null : c)), 3000); }}><Icon name="trash" size={16} /></button>}
            </div>
          </div>
        ))}
      </div>
    </aside>
  );
}
