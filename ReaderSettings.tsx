import type { ReaderTheme, Settings } from '../../lib/types';
import { Icon } from '../ui';

export const READER_THEMES: { id: ReaderTheme; label: string; bg: string; fg: string }[] = [
  { id: 'night', label: 'Night', bg: '#0b1b30', fg: '#e5edf7' },
  { id: 'slate', label: 'Slate', bg: '#1b2433', fg: '#d5dde9' },
  { id: 'paper', label: 'Paper', bg: '#f8fafc', fg: '#0f172a' },
  { id: 'sepia', label: 'Soft', bg: '#efe9de', fg: '#2d2a26' },
];

export function ReaderSettings({ epub, settings, update, onClose }: { epub: boolean; settings: Settings; update: (p: Partial<Settings>) => void; onClose: () => void }) {
  return (
    <div className="rs-pop" role="dialog" aria-label="Reading settings">
      <div className="row"><strong>Reading settings</strong><span className="grow" /><button className="icon-btn sm" onClick={onClose} aria-label="Close settings"><Icon name="close" size={16} /></button></div>

      <div className="rs-group">
        <span className="rs-label">Page theme</span>
        <div className="rs-themes">
          {READER_THEMES.map((t) => (
            <button key={t.id} className={`rs-theme ${settings.readerTheme === t.id ? 'on' : ''}`} style={{ background: t.bg, color: t.fg }} onClick={() => update({ readerTheme: t.id })} aria-pressed={settings.readerTheme === t.id}>Aa<small>{t.label}</small></button>
          ))}
        </div>
      </div>

      {epub && (
        <>
          <label className="rs-group">
            <span className="rs-label">Font size <b>{settings.fontSize}%</b></span>
            <input type="range" min={70} max={220} step={5} value={settings.fontSize} onChange={(e) => update({ fontSize: parseInt(e.target.value, 10) })} aria-label="Font size" />
          </label>
          <label className="rs-group">
            <span className="rs-label">Line spacing <b>{settings.lineHeight.toFixed(2)}</b></span>
            <input type="range" min={1.2} max={2.4} step={0.05} value={settings.lineHeight} onChange={(e) => update({ lineHeight: parseFloat(e.target.value) })} aria-label="Line spacing" />
          </label>
          <label className="rs-group">
            <span className="rs-label">Text width <b>{settings.contentWidth}px</b></span>
            <input type="range" min={420} max={1000} step={20} value={settings.contentWidth} onChange={(e) => update({ contentWidth: parseInt(e.target.value, 10) })} aria-label="Text width" />
          </label>
        </>
      )}
      {!epub && <p className="muted sm">PDF pages keep their original layout. Use zoom and fit buttons below the page; the page theme dims the page for night reading.</p>}

      <div className="rs-group">
        <span className="rs-label">Reading mode</span>
        <div className="seg">
          <button className={settings.readingMode === 'standard' ? 'on' : ''} onClick={() => update({ readingMode: 'standard' })}>Standard</button>
          <button className={settings.readingMode === 'focus' ? 'on' : ''} onClick={() => update({ readingMode: 'focus' })}>Focus</button>
        </div>
        <span className="muted sm">Focus hides the toolbars while you read. Move the mouse or tap to show them.</span>
      </div>
    </div>
  );
}
