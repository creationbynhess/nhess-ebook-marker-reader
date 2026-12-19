import { useState } from 'react';
import type { Book, Progress } from '../lib/types';
import { formatLabel } from '../lib/convert';
import { Cover, Icon, ProgressBar, fmtDate, statusLabel } from './ui';
import { navigate } from '../state';

export function lastReadLabel(book: Book, p?: Progress): string {
  if (!p) return book.format === 'pdf' ? 'Not started' : 'Not started';
  return p.locator.kind === 'pdf' ? `Page ${p.locator.page} of ${book.units}` : (p.locator.title || `Chapter ${p.locator.spine + 1}`);
}

export function BookCard({ book, progress, onRemove }: { book: Book; progress?: Progress; onRemove: (b: Book) => void }) {
  const [menu, setMenu] = useState(false);
  const started = !!progress;
  return (
    <article className="card book" data-status={book.status} aria-label={book.title}>
      <button className="book-cover" onClick={() => navigate(`/read/${book.id}`)} aria-label={`Open ${book.title}`} tabIndex={-1}>
        <Cover book={book} />
        <span className={`status-chip ${book.status}`}>{statusLabel(book.status)}</span>
      </button>
      <div className="book-info">
        <h3 title={book.title}>{book.title}</h3>
        <p className="author">{book.author || (book.format === 'pdf' ? 'PDF document' : book.source ? `${formatLabel(book)} document` : 'EPUB book')}</p>
        <div className="book-prog">
          <ProgressBar value={book.percent} label={`${book.title} progress`} />
          <span>{Math.round(book.percent)}%</span>
        </div>
        <p className="meta"><Icon name="clock" size={14} /> {book.lastOpenedAt ? `Opened ${fmtDate(book.lastOpenedAt)}` : 'Not opened yet'}</p>
        {started && <p className="meta lastread"><b>LAST READ</b> {lastReadLabel(book, progress)}</p>}
        <div className="book-actions">
          {started
            ? <button className="btn primary sm" onClick={() => navigate(`/read/${book.id}`)}><Icon name="play" size={14} /> Continue Reading</button>
            : <button className="btn primary sm" onClick={() => navigate(`/read/${book.id}`)}>Open Book</button>}
          <div className="menu-wrap">
            <button className="icon-btn sm" aria-label={`More options for ${book.title}`} aria-expanded={menu} onClick={() => setMenu((m) => !m)} onBlur={() => window.setTimeout(() => setMenu(false), 150)}><Icon name="more" size={18} /></button>
            {menu && (
              <div className="menu" role="menu">
                <button role="menuitem" onClick={() => navigate(`/read/${book.id}?audio=1`)}><Icon name="speaker" size={16} /> Listen</button>
                <button role="menuitem" className="danger-text" onClick={() => onRemove(book)}><Icon name="trash" size={16} /> Remove Book</button>
              </div>
            )}
          </div>
        </div>
      </div>
    </article>
  );
}
