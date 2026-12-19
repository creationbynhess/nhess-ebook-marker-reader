import { useEffect, useMemo, useRef, useState } from 'react';
import type { Book, Progress } from '../lib/types';
import { listProgress, removeBook } from '../lib/library';
import { ACCEPT_ATTR } from '../lib/convert';
import { onDataChange } from '../lib/db';
import { BookCard } from '../components/BookCard';
import { Confirm, EmptyState, Icon } from '../components/ui';
import { useBooks, useToast, useUploader } from '../state';

type Filter = 'all' | 'reading' | 'completed' | 'not-started';
type Sort = 'recent' | 'title' | 'progress' | 'added';

export function useProgressMap() {
  const [map, setMap] = useState<Map<string, Progress>>(new Map());
  useEffect(() => {
    const load = () => listProgress().then((l) => setMap(new Map(l.map((p) => [p.bookId, p])))).catch(() => {});
    load();
    return onDataChange(load);
  }, []);
  return map;
}

export function UploadButton({ label = 'Add books', className = 'btn primary' }: { label?: string; className?: string }) {
  const { addFiles } = useUploader();
  const ref = useRef<HTMLInputElement>(null);
  return (
    <>
      <input ref={ref} type="file" multiple hidden accept={ACCEPT_ATTR} aria-label="Choose book or document files"
        onChange={(e) => { if (e.target.files) addFiles(e.target.files); e.target.value = ''; }} />
      <button className={className} onClick={() => ref.current?.click()}><Icon name="upload" size={18} /> {label}</button>
    </>
  );
}

export function Library() {
  const { books, loading, error } = useBooks();
  const progress = useProgressMap();
  const { toast } = useToast();
  const [filter, setFilter] = useState<Filter>('all');
  const [sort, setSort] = useState<Sort>('recent');
  const [q, setQ] = useState('');
  const [removing, setRemoving] = useState<Book | null>(null);

  const counts = useMemo(() => ({
    all: books.length,
    reading: books.filter((b) => b.status === 'reading').length,
    completed: books.filter((b) => b.status === 'completed').length,
    'not-started': books.filter((b) => b.status === 'not-started').length,
  }), [books]);

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    let l = books.filter((b) => (filter === 'all' || b.status === filter) && (!needle || `${b.title} ${b.author} ${b.fileName}`.toLowerCase().includes(needle)));
    l = [...l].sort((a, b) => {
      if (sort === 'title') return a.title.localeCompare(b.title, undefined, { sensitivity: 'base' });
      if (sort === 'progress') return b.percent - a.percent;
      if (sort === 'added') return b.addedAt - a.addedAt;
      return (b.lastOpenedAt ?? 0) - (a.lastOpenedAt ?? 0) || b.addedAt - a.addedAt;
    });
    return l;
  }, [books, filter, sort, q]);

  const filters: { id: Filter; label: string }[] = [
    { id: 'all', label: 'All Books' }, { id: 'reading', label: 'Currently Reading' },
    { id: 'completed', label: 'Completed' }, { id: 'not-started', label: 'Not Started' },
  ];

  return (
    <section className="page" aria-labelledby="lib-h">
      <header className="page-head">
        <div><h1 id="lib-h">Library</h1><p className="muted">{books.length} {books.length === 1 ? 'book' : 'books'} stored on this device</p></div>
        <UploadButton />
      </header>

      {error && <div className="banner error" role="alert"><Icon name="alert" size={18} /><span>{error}</span></div>}

      <div className="toolbar">
        <label className="search"><Icon name="search" size={18} /><input type="search" placeholder="Search title or author" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search books" /></label>
        <label className="select-wrap">Sort
          <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Sort books">
            <option value="recent">Recently opened</option><option value="title">Title</option><option value="progress">Progress</option><option value="added">Date added</option>
          </select>
        </label>
      </div>
      <div className="chips" role="tablist" aria-label="Filter books">
        {filters.map((f) => (
          <button key={f.id} role="tab" aria-selected={filter === f.id} className={`chip-btn ${filter === f.id ? 'on' : ''}`} onClick={() => setFilter(f.id)}>{f.label} <em>{counts[f.id]}</em></button>
        ))}
      </div>

      {loading ? <div className="grid">{[0, 1, 2, 3].map((i) => <div key={i} className="card skeleton" />)}</div>
        : books.length === 0 ? (
          <EmptyState icon="library" title="Your library is empty" action={<UploadButton label="Upload your first book" />}>
            Add PDF, EPUB, Word (DOCX), TXT, RTF, HTML, Markdown or image (JPG, PNG, WEBP) files. They stay on this device only, and you can add as many as you like. You can also drag and drop files anywhere on this page.
          </EmptyState>
        ) : shown.length === 0 ? (
          <EmptyState icon="search" title="No books match">Try a different search or filter.</EmptyState>
        ) : (
          <div className="grid">{shown.map((b) => <BookCard key={b.id} book={b} progress={progress.get(b.id)} onRemove={setRemoving} />)}</div>
        )}

      {removing && (
        <Confirm title={`Remove “${removing.title}”?`} confirmLabel="Remove book" danger onCancel={() => setRemoving(null)}
          onConfirm={async () => { const b = removing; setRemoving(null); await removeBook(b.id); toast({ text: `“${b.title}” removed` }); }}>
          <p>This deletes the book file <b>and</b> its reading progress, listening position, highlights, underlines, notes, bookmarks and reading history from this device.</p>
          <p className="muted">Other books are not affected. If you want to keep this data, export a backup first (Settings → Backup &amp; Restore).</p>
        </Confirm>
      )}
    </section>
  );
}
