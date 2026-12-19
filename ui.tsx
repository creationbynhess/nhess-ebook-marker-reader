import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { renderInner } from '../lib/logo-art.mjs';
import type { Book } from '../lib/types';
import { formatLabel } from './../lib/convert';
import { getCoverBlob } from '../lib/library';

const P: Record<string, string> = {
  home: 'M3 11l9-8 9 8M5 10v10h5v-6h4v6h5V10',
  library: 'M4 4h4v16H4zM10 4h4v16h-4zM16.5 5.5l3.8-1 3 15-3.8 1z',
  chart: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
  settings: 'M12 15a3 3 0 100-6 3 3 0 000 6zM19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3H9a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8V9a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z',
    upload: 'M12 16V4M7 9l5-5 5 5M4 20h16',
  download: 'M12 4v12M7 11l5 5 5-5M4 20h16',
  search: 'M11 18a7 7 0 100-14 7 7 0 000 14zM21 21l-4.3-4.3',
  play: 'M7 4l13 8-13 8z',
  pause: 'M7 4h4v16H7zM13 4h4v16h-4z',
  stop: 'M6 6h12v12H6z',
  next: 'M5 5l10 7-10 7zM18 5v14',
  prev: 'M19 5L9 12l10 7zM6 5v14',
  left: 'M15 5l-7 7 7 7',
  right: 'M9 5l7 7-7 7',
  close: 'M6 6l12 12M18 6L6 18',
  bookmark: 'M6 3h12v18l-6-4-6 4z',
  highlight: 'M9 11l-6 6v4h4l6-6M22 5l-5-3-8 9 5 5zM14 2l8 5',
  underline: 'M6 4v7a6 6 0 0012 0V4M4 21h16',
  note: 'M5 4h14a1 1 0 011 1v11l-5 5H5a1 1 0 01-1-1V5a1 1 0 011-1zM15 21v-5h5M8 9h8M8 13h5',
  list: 'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01',
  trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3',
  edit: 'M4 20h4L19 9l-4-4L4 16zM14 6l4 4',
  zoomIn: 'M11 18a7 7 0 100-14 7 7 0 000 14zM21 21l-4.3-4.3M11 8v6M8 11h6',
  zoomOut: 'M11 18a7 7 0 100-14 7 7 0 000 14zM21 21l-4.3-4.3M8 11h6',
  fitW: 'M3 8V5h3M18 5h3v3M21 16v3h-3M6 19H3v-3M7 12h10M10 9l-3 3 3 3M14 9l3 3-3 3',
  fitP: 'M3 8V5h3M18 5h3v3M21 16v3h-3M6 19H3v-3M9 8h6v8H9z',
  full: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
  type: 'M4 7V4h16v3M9 20h6M12 4v16',
  sun: 'M12 16a4 4 0 100-8 4 4 0 000 8zM12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4',
  moon: 'M21 13A9 9 0 1111 3a7 7 0 0010 10z',
  speaker: 'M4 9v6h4l5 4V5L8 9zM16.5 8.5a5 5 0 010 7M19 6a8.5 8.5 0 010 12',
  music: 'M9 18V5l11-2v13M9 18a3 3 0 11-6 0 3 3 0 016 0zM20 16a3 3 0 11-6 0 3 3 0 016 0z',
  musicOff: 'M9 18V5l11-2v13M9 18a3 3 0 11-6 0 3 3 0 016 0zM20 16a3 3 0 11-6 0 3 3 0 016 0zM3 3l18 18',
  grip: 'M9 5h.01M9 12h.01M9 19h.01M15 5h.01M15 12h.01M15 19h.01',
  expand: 'M4 14v6h6M20 10V4h-6M4 20l7-7M20 4l-7 7',
  minimize: 'M10 20v-6H4M14 4v6h6M10 14l-7 7M14 10l7-7',
  scan: 'M4 8V5a1 1 0 011-1h3M16 4h3a1 1 0 011 1v3M20 16v3a1 1 0 01-1 1h-3M8 20H5a1 1 0 01-1-1v-3M7 12h10M7 9h6M7 15h8',
  globe: 'M12 21a9 9 0 100-18 9 9 0 000 18zM3 12h18M12 3c2.5 2.7 3.8 5.7 3.8 9s-1.3 6.3-3.8 9c-2.5-2.7-3.8-5.7-3.8-9S9.5 5.7 12 3z',
  swap: 'M7 4L3 8l4 4M3 8h14M17 20l4-4-4-4M21 16H7',
  copy: 'M9 9h10v11H9zM5 15V4h10',
  check: 'M5 12l5 5 9-10',
  alert: 'M12 3l10 18H2zM12 10v5M12 18h.01',
  wifiOff: 'M2 8.8a15 15 0 0120 0M5 12.5a10 10 0 0114 0M8.5 16a5 5 0 017 0M12 20h.01M3 3l18 18',
  install: 'M12 3v12M7 10l5 5 5-5M5 21h14',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  clock: 'M12 21a9 9 0 100-18 9 9 0 000 18zM12 7v5l3 2',
  book: 'M4 5a2 2 0 012-2h13v17H6a2 2 0 00-2 2zM4 20a2 2 0 012-2h13',
  sparkle: 'M12 3l2.2 5.8L20 11l-5.8 2.2L12 19l-2.2-5.8L4 11l5.8-2.2z',
  database: 'M12 8c4.4 0 8-1.3 8-3s-3.6-3-8-3-8 1.3-8 3 3.6 3 8 3zM4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3',
};

export function Icon({ name, size = 20, className }: { name: keyof typeof P | string; size?: number; className?: string }) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d={P[name] ?? P.book} />
    </svg>
  );
}

const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/**
 * NHESS'S emblem: open book + bookmark ribbon (Mark), marker stroke (Highlight), sound arcs (Listen).
 * Inline SVG, crisp at any size.
 *  - animate="idle":  the arcs "listen" and the ribbon sways, very subtly
 *  - animate="intro": the full build-in sequence (book rises, marker sweeps, ribbon drops, arcs ripple), then idle
 *  - interactive:     hover or tap replays the marker/arcs/ribbon; a mouse also tilts the tile in 3D with a soft sheen
 * Everything is off when the user prefers reduced motion. `size` is a number (px) or any CSS length.
 */
export function Logo({ size = 40, className = '', animate = 'none', interactive = false }: {
  size?: number | string; className?: string; animate?: 'none' | 'idle' | 'intro'; interactive?: boolean;
}) {
  const uid = useId().replace(/:/g, '');
  const markup = renderInner(uid);
  const wrap = useRef<HTMLSpanElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const last = useRef(0);
  const dim = typeof size === 'number' ? `${size}px` : size;

  const burst = () => {
    const now = performance.now();
    if (reducedMotion() || now - last.current < 700 || !svg.current || !wrap.current) return;
    last.current = now;
    const q = (sel: string) => Array.from(svg.current!.querySelectorAll<SVGElement>(sel));
    q('.nh-marker').forEach((el) => el.animate([{ transform: 'scaleX(0)', opacity: 0.4 }, { transform: 'scaleX(1)', opacity: 1 }], { duration: 650, easing: 'cubic-bezier(.6,.05,.2,1)' }));
    q('.nh-arc').forEach((el, i) => el.animate(
      [{ opacity: 0, transform: 'scale(.35)' }, { opacity: 1, transform: 'scale(1.12)', offset: 0.6 }, { opacity: 1, transform: 'scale(1)' }],
      { duration: 700, delay: 120 + i * 110, easing: 'ease-out', fill: 'backwards' }));
    q('.nh-ribbon').forEach((el) => el.animate(
      [{ transform: 'rotate(0deg)' }, { transform: 'rotate(-5deg)' }, { transform: 'rotate(3.5deg)' }, { transform: 'rotate(-1.5deg)' }, { transform: 'rotate(0deg)' }],
      { duration: 900, easing: 'ease-in-out' }));
    wrap.current.animate([{ scale: '1' }, { scale: '1.07' }, { scale: '1' }], { duration: 480, easing: 'cubic-bezier(.3,1.4,.5,1)' });
  };

  const onMove = (e: React.PointerEvent<HTMLSpanElement>) => {
    if (!interactive || e.pointerType === 'touch' || reducedMotion() || !wrap.current) return;
    const r = wrap.current.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width;
    const y = (e.clientY - r.top) / r.height;
    const st = wrap.current.style;
    st.setProperty('--ry', `${((x - 0.5) * 22).toFixed(1)}deg`);
    st.setProperty('--rx', `${((0.5 - y) * 22).toFixed(1)}deg`);
    st.setProperty('--mx', `${(x * 100).toFixed(0)}%`);
    st.setProperty('--my', `${(y * 100).toFixed(0)}%`);
  };
  const onLeave = () => {
    const st = wrap.current?.style;
    st?.setProperty('--rx', '0deg'); st?.setProperty('--ry', '0deg');
  };

  const cls = ['logo', animate === 'intro' ? 'logo-intro' : animate === 'idle' ? 'logo-idle' : '', interactive ? 'logo-live' : '', className].filter(Boolean).join(' ');
  return (
    <span
      ref={wrap}
      className={cls}
      style={{ '--logo': dim } as React.CSSProperties}
      onPointerEnter={interactive ? (e) => { if (e.pointerType !== 'touch') burst(); } : undefined}
      onPointerDown={interactive ? burst : undefined}
      onPointerMove={interactive ? onMove : undefined}
      onPointerLeave={interactive ? onLeave : undefined}
    >
      <svg ref={svg} className="logo-img" viewBox="0 0 512 512" aria-hidden="true" focusable="false" dangerouslySetInnerHTML={{ __html: markup }} />
      <i className="logo-sheen" aria-hidden="true" />
      {animate === 'intro' && <i className="logo-shine" aria-hidden="true" />}
    </span>
  );
}

/** Emblem + wordmark lockup for headers. */
export function Wordmark({ size = 40, animate = 'idle', interactive = true }: { size?: number; animate?: 'none' | 'idle' | 'intro'; interactive?: boolean }) {
  return (
    <span className="wordmark">
      <Logo size={size} animate={animate} interactive={interactive} />
      <span className="wm-text"><b>NHESS’S</b><small>EBOOK MARKER &amp; READER</small></span>
    </span>
  );
}

// ---------------------------------------------------------------- formatting
export const fmtBytes = (n: number | null | undefined) => {
  if (n == null) return '—';
  const u = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0, v = n;
  while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
  return `${v >= 100 || i === 0 ? Math.round(v) : v.toFixed(1)} ${u[i]}`;
};
export const fmtDate = (t: number | null | undefined) =>
  t ? new Date(t).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) : 'Never';
export const fmtDateTime = (t: number | null | undefined) =>
  t ? new Date(t).toLocaleString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : 'Never';
export const fmtDuration = (sec: number) => {
  if (sec < 60) return `${Math.round(sec)}s`;
  const m = Math.round(sec / 60);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  return `${h} h ${m % 60} min`;
};
export const statusLabel = (s: Book['status']) => (s === 'completed' ? 'Completed' : s === 'reading' ? 'Reading' : 'Not started');

// ---------------------------------------------------------------- cover
function hue(s: string) { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 360; return 205 + (h % 40); }

export function Cover({ book, className = '' }: { book: Book; className?: string }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let alive = true, u: string | null = null;
    if (book.hasCover) getCoverBlob(book.id).then((b) => { if (alive && b) { u = URL.createObjectURL(b); setUrl(u); } });
    return () => { alive = false; if (u) URL.revokeObjectURL(u); };
  }, [book.id, book.hasCover]);
  if (url) return <div className={`cover ${className}`}><img src={url} alt={`Cover of ${book.title}`} loading="lazy" /></div>;
  const h = hue(book.title);
  return (
    <div className={`cover cover-ph ${className}`} style={{ background: `linear-gradient(155deg, hsl(${h} 70% 28%), hsl(${h + 12} 65% 12%))` }} aria-label={`Cover placeholder for ${book.title}`}>
      <span className="cover-ph-fmt">{formatLabel(book)}</span>
      <span className="cover-ph-title">{book.title}</span>
      <span className="cover-ph-author">{book.author}</span>
    </div>
  );
}

export function ProgressBar({ value, label }: { value: number; label?: string }) {
  return (
    <div className="pbar" role="progressbar" aria-valuenow={Math.round(value)} aria-valuemin={0} aria-valuemax={100} aria-label={label ?? 'Progress'}>
      <div className="pbar-fill" style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
    </div>
  );
}

// ---------------------------------------------------------------- modal
export function Modal({ title, children, onClose, actions, wide }: { title: string; children: ReactNode; onClose: () => void; actions?: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', k);
    return () => { document.removeEventListener('keydown', k); prev?.focus?.(); };
  }, [onClose]);
  return (
    <div className="modal-back" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={`modal ${wide ? 'wide' : ''}`} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={ref}>
        <div className="modal-head"><h2>{title}</h2><button className="icon-btn" onClick={onClose} aria-label="Close"><Icon name="close" /></button></div>
        <div className="modal-body">{children}</div>
        {actions && <div className="modal-actions">{actions}</div>}
      </div>
    </div>
  );
}

export function Confirm({ title, children, confirmLabel, danger, onConfirm, onCancel }: {
  title: string; children: ReactNode; confirmLabel: string; danger?: boolean; onConfirm: () => void; onCancel: () => void;
}) {
  return (
    <Modal title={title} onClose={onCancel} actions={<>
      <button className="btn ghost" onClick={onCancel}>Cancel</button>
      <button className={`btn ${danger ? 'danger' : 'primary'}`} onClick={onConfirm}>{confirmLabel}</button>
    </>}>{children}</Modal>
  );
}

export function EmptyState({ icon, title, children, action }: { icon: string; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty">
      <div className="empty-art"><Icon name={icon} size={34} /></div>
      <h3>{title}</h3>
      {children && <p>{children}</p>}
      {action}
    </div>
  );
}
