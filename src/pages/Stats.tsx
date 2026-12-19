import { useMemo } from 'react';
import { EmptyState, ProgressBar, fmtDate, fmtDateTime, fmtDuration } from '../components/ui';
import { lastReadLabel } from '../components/BookCard';
import { navigate, useBooks } from '../state';
import { lastNDays, useSessions } from './Dashboard';
import { useProgressMap } from './Library';

/** Every number here is computed from recorded activity. Nothing is invented. */
export function Stats() {
  const { books } = useBooks();
  const sessions = useSessions();
  const progress = useProgressMap();

  const totalSec = sessions.reduce((a, s) => a + s.seconds, 0);
  const days14 = useMemo(() => lastNDays(sessions, 14), [sessions]);
  const maxSec = Math.max(1, ...days14.map((d) => d.seconds));
  const pdfIds = new Set(books.filter((b) => b.format === 'pdf').map((b) => b.id));
  const epubIds = new Set(books.filter((b) => b.format === 'epub').map((b) => b.id));
  const pdfPages = useMemo(() => {
    const per = new Map<string, Set<number>>();
    for (const s of sessions) if (pdfIds.has(s.bookId)) { const set = per.get(s.bookId) ?? new Set(); s.units.forEach((u) => set.add(u)); per.set(s.bookId, set); }
    return [...per.values()].reduce((a, s) => a + s.size, 0);
  }, [sessions, books]);
  const chapters = useMemo(() => {
    const per = new Map<string, Set<number>>();
    for (const s of sessions) if (epubIds.has(s.bookId)) { const set = per.get(s.bookId) ?? new Set(); s.units.forEach((u) => set.add(u)); per.set(s.bookId, set); }
    return [...per.values()].reduce((a, s) => a + s.size, 0);
  }, [sessions, books]);
  const secPerBook = useMemo(() => { const m = new Map<string, number>(); sessions.forEach((s) => m.set(s.bookId, (m.get(s.bookId) ?? 0) + s.seconds)); return m; }, [sessions]);
  const lastTime = sessions.length ? Math.max(...sessions.map((s) => s.startedAt)) : null;
  const activeDays = new Set(sessions.filter((s) => s.seconds > 0).map((s) => s.date)).size;
  const recent = [...books].filter((b) => b.lastOpenedAt).sort((a, b) => b.lastOpenedAt! - a.lastOpenedAt!).slice(0, 6);

  if (books.length === 0) {
    return <section className="page"><header className="page-head"><h1>Statistics</h1></header>
      <EmptyState icon="chart" title="Nothing to show yet" action={<button className="btn primary" onClick={() => navigate('/library')}>Go to library</button>}>Add a book and start reading. Your statistics are calculated from your real activity and stored only on this device.</EmptyState></section>;
  }

  return (
    <section className="page" aria-labelledby="st-h">
      <header className="page-head"><div><h1 id="st-h">Statistics</h1><p className="muted">Calculated from your real reading activity, stored on this device.</p></div></header>

      <div className="tiles">
        <div className="tile"><span>Total books</span><b>{books.length}</b></div>
        <div className="tile"><span>Completed</span><b>{books.filter((b) => b.status === 'completed').length}</b></div>
        <div className="tile"><span>Currently reading</span><b>{books.filter((b) => b.status === 'reading').length}</b></div>
        <div className="tile"><span>Total reading time</span><b>{totalSec ? fmtDuration(totalSec) : '—'}</b></div>
      </div>
      <div className="tiles">
        <div className="tile"><span>PDF pages visited</span><b>{pdfPages || '—'}</b></div>
        <div className="tile"><span>EPUB chapters visited</span><b>{chapters || '—'}</b></div>
        <div className="tile"><span>Days with reading</span><b>{activeDays || '—'}</b></div>
        <div className="tile"><span>Last reading</span><b className="sm-b">{lastTime ? fmtDateTime(lastTime) : '—'}</b></div>
      </div>

      <div className="card pad">
        <h2>Reading time, last 14 days</h2>
        {sessions.length === 0 ? <p className="muted">No activity recorded yet. Time is counted while a book is open and visible.</p> : (
          <div className="bars tall" aria-label="Reading time per day">
            {days14.map((d) => (
              <div key={d.key} className="bar-col" title={`${d.key}: ${fmtDuration(d.seconds)}`}>
                <div className="bar" style={{ height: `${Math.max(3, (d.seconds / maxSec) * 100)}%`, opacity: d.seconds ? 1 : 0.22 }} />
                <span>{d.label.slice(0, 2)}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="two-col">
        <div className="card pad">
          <h2>Progress per book</h2>
          <ul className="plist">
            {[...books].sort((a, b) => b.percent - a.percent).map((b) => (
              <li key={b.id}>
                <div className="row"><b className="ellip">{b.title}</b><span className="grow" /><span>{Math.round(b.percent)}%</span></div>
                <ProgressBar value={b.percent} label={`${b.title} progress`} />
                <small className="muted">{lastReadLabel(b, progress.get(b.id))}{secPerBook.get(b.id) ? ` · ${fmtDuration(secPerBook.get(b.id)!)} read` : ''}</small>
              </li>
            ))}
          </ul>
        </div>
        <div className="card pad">
          <h2>Recently opened</h2>
          {recent.length === 0 ? <p className="muted">No books opened yet.</p> : (
            <ul className="plist">{recent.map((b) => <li key={b.id}><div className="row"><b className="ellip">{b.title}</b><span className="grow" /><small className="muted">{fmtDate(b.lastOpenedAt)}</small></div></li>)}</ul>
          )}
        </div>
      </div>
    </section>
  );
}
