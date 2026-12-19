import { useEffect, useMemo, useState } from 'react';
import type { Session } from '../lib/types';
import { listSessions } from '../lib/library';
import { formatLabel } from '../lib/convert';
import { onDataChange } from '../lib/db';
import { BookCard, lastReadLabel } from '../components/BookCard';
import { Cover, EmptyState, Icon, ProgressBar, fmtDate, fmtDuration } from '../components/ui';
import { navigate, useBooks } from '../state';
import { UploadButton, useProgressMap } from './Library';
import { Logo } from '../components/ui';

export function useSessions() {
  const [s, setS] = useState<Session[]>([]);
  useEffect(() => { const load = () => listSessions().then(setS).catch(() => {}); load(); return onDataChange(load); }, []);
  return s;
}

export function lastNDays(sessions: Session[], n: number) {
  const out: { key: string; label: string; seconds: number }[] = [];
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(); d.setDate(d.getDate() - i);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    out.push({ key, label: d.toLocaleDateString(undefined, { weekday: 'short' }), seconds: 0 });
  }
  for (const s of sessions) { const o = out.find((x) => x.key === s.date); if (o) o.seconds += s.seconds; }
  return out;
}

export function Dashboard() {
  const { books, loading } = useBooks();
  const progress = useProgressMap();
  const sessions = useSessions();

  const stats = useMemo(() => ({
    total: books.length,
    reading: books.filter((b) => b.status === 'reading').length,
    done: books.filter((b) => b.status === 'completed').length,
    fresh: books.filter((b) => b.status === 'not-started').length,
  }), [books]);
  const recent = useMemo(() => [...books].filter((b) => b.lastOpenedAt).sort((a, b) => b.lastOpenedAt! - a.lastOpenedAt!), [books]);
  const hero = recent[0];
  const heroProgress = hero ? progress.get(hero.id) : undefined;
  const totalSec = sessions.reduce((a, s) => a + s.seconds, 0);
  const week = useMemo(() => lastNDays(sessions, 7), [sessions]);
  const maxSec = Math.max(1, ...week.map((d) => d.seconds));
  const lastDay = sessions.length ? Math.max(...sessions.map((s) => s.startedAt)) : null;
  // Time-neutral on purpose: readers are in every time zone, so no "good morning/evening".
  const greet = 'Your reading space';

  if (loading) {
    return <section className="page" aria-busy="true"><div className="grid">{[0, 1, 2].map((i) => <div key={i} className="card skeleton" />)}</div></section>;
  }

  if (books.length === 0) {
    return (
      <section className="page">
        <div className="welcome empty-welcome">
          <Logo size="clamp(104px, 26vw, 152px)" animate="intro" interactive className="logo-hero" />
          <h1>Your Personal Digital Reading Space</h1>
          <p className="tagline">Read. Highlight. Listen. Never Lose Your Place.</p>
          <UploadButton label="Upload your first book" className="btn primary lg" />
          <ul className="feature-list">
            <li><Icon name="highlight" size={18} /> Highlight, underline and add notes</li>
            <li><Icon name="speaker" size={18} /> Listen with a natural-sounding voice</li>
            <li><Icon name="bookmark" size={18} /> Automatic last-read marker for every book</li>
            <li><Icon name="database" size={18} /> Private: your books never leave this device</li>
          </ul>
        </div>
      </section>
    );
  }

  return (
    <section className="page" aria-labelledby="dash-h">
      <header className="welcome">
        <div>
          <p className="eyebrow">{greet}</p>
          <h1 id="dash-h">Welcome back to your reading space</h1>
          <p className="muted">Read. Highlight. Listen. Never Lose Your Place.</p>
        </div>
        <UploadButton />
      </header>

      {hero && (
        <div className="hero card glow" aria-label="Continue reading">
          <div className="hero-cover"><Cover book={hero} /></div>
          <div className="hero-body">
            <p className="eyebrow">Continue Reading</p>
            <h2>{hero.title}</h2>
            <p className="muted">{hero.author || (hero.format === 'pdf' ? 'PDF document' : hero.source ? `${formatLabel(hero)} document` : 'EPUB book')}</p>
            <div className="lastread-box">
              <div><span>LAST READ</span><b>{lastReadLabel(hero, heroProgress)}</b></div>
              <div><span>PROGRESS</span><b>{Math.round(hero.percent)}%</b></div>
              <div><span>LAST OPENED</span><b>{fmtDate(hero.lastOpenedAt)}</b></div>
            </div>
            <ProgressBar value={hero.percent} label="Reading progress" />
            <div className="row gap">
              <button className="btn primary lg" onClick={() => navigate(`/read/${hero.id}`)}><Icon name="play" size={18} /> Continue Reading</button>
              <button className="btn ghost lg" onClick={() => navigate(`/read/${hero.id}?audio=1`)}><Icon name="speaker" size={18} /> Listen</button>
            </div>
          </div>
        </div>
      )}

      <div className="tiles">
        <div className="tile"><span>Total Books</span><b>{stats.total}</b></div>
        <div className="tile"><span>Currently Reading</span><b>{stats.reading}</b></div>
        <div className="tile"><span>Completed</span><b>{stats.done}</b></div>
        <div className="tile"><span>Not Started</span><b>{stats.fresh}</b></div>
      </div>

      <div className="two-col">
        <div className="card pad">
          <div className="row"><h2>Reading statistics</h2><span className="grow" /><button className="btn ghost sm" onClick={() => navigate('/stats')}>See all</button></div>
          {sessions.length === 0 ? <p className="muted">No reading activity yet. Open a book and your time will be recorded here.</p> : (
            <>
              <div className="kv"><span>Total reading time</span><b>{fmtDuration(totalSec)}</b></div>
              <div className="kv"><span>Last reading day</span><b>{fmtDate(lastDay)}</b></div>
              <div className="bars" aria-label="Reading time over the last 7 days">
                {week.map((d) => (
                  <div key={d.key} className="bar-col" title={`${d.label}: ${fmtDuration(d.seconds)}`}>
                    <div className="bar" style={{ height: `${Math.max(3, (d.seconds / maxSec) * 100)}%`, opacity: d.seconds ? 1 : 0.25 }} />
                    <span>{d.label}</span>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
        <div className="card pad">
          <div className="row"><h2>Recently opened</h2></div>
          {recent.length === 0 ? <p className="muted">Books you open will appear here.</p> : (
            <ul className="recent">
              {recent.slice(0, 5).map((b) => (
                <li key={b.id}>
                  <button onClick={() => navigate(`/read/${b.id}`)}>
                    <span className="mini-cover"><Cover book={b} /></span>
                    <span className="grow"><b>{b.title}</b><small>{lastReadLabel(b, progress.get(b.id))} · {fmtDate(b.lastOpenedAt)}</small></span>
                    <span className="pct">{Math.round(b.percent)}%</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {books.length > 0 && stats.fresh > 0 && (
        <>
          <h2 className="section-h">Ready to start</h2>
          <div className="grid">{books.filter((b) => b.status === 'not-started').slice(0, 4).map((b) => <BookCard key={b.id} book={b} progress={progress.get(b.id)} onRemove={() => navigate('/library')} />)}</div>
        </>
      )}
    </section>
  );
}
