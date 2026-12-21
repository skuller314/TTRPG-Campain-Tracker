import { useEffect, useState } from 'react';
import { ConflictBadge, DatePicker, DateText, ReadOnlyNotice } from './components/common';
import { sortTimeline } from './lib/derive';
import type { GameDate } from './lib/types';
import { SearchPalette } from './components/SearchPalette';
import { EntityEditor } from './pages/EntityEditor';
import { EntityPage } from './pages/EntityPage';
import { SetupPage } from './pages/SetupPage';
import { TimelineEditor } from './pages/TimelineEditor';
import { ThreadEditor, ThreadPage, ThreadsPage } from './pages/ThreadPages';
import { DraftsPage } from './pages/DraftsPage';
import { HomePage } from './pages/HomePage';
import { MapEditor, MapPage } from './pages/MapPages';
import { TimelineEntryPage, TimelinePage } from './pages/TimelinePages';
import { TypeListPage } from './pages/TypeListPage';
import { href, useRoute, type Route } from './router';
import { useCampaign } from './store';

function Page({ route, readOnly }: { route: Route; readOnly: boolean }) {
  const [a, b, c] = route.parts;
  const editing = a === 'new' || c === 'edit' || (a === 'timeline' && b === 'new') || (a === 'threads' && b === 'new');
  if (editing && readOnly) return <ReadOnlyNotice />;
  if (a === 'drafts') return <DraftsPage />;
  if (a === 'threads' && b === 'new') return <ThreadEditor key={`new-thread-${route.nonce}`} />;
  if (a === 'threads') return <ThreadsPage />;
  if (a === 'thread' && b && c === 'edit') return <ThreadEditor key={'edit' + b} id={b} />;
  if (a === 'thread' && b) return <ThreadPage key={b} id={b} beatId={route.query.get('beat') ?? undefined} />;
  if (a === 'type' && b) return <TypeListPage key={b} typeId={b} />;
  if (a === 'new' && b) return <EntityEditor key={`new-${b}-${route.nonce}`} typeId={b} parentId={route.query.get('parent') ?? undefined} />;
  if (a === 'entity' && b && c === 'edit') return <EntityEditor key={'edit' + b} id={b} />;
  if (a === 'entity' && b) return <EntityPage key={b} id={b} />;
  if (a === 'timeline' && b === 'new') return <TimelineEditor key={`new-entry-${route.nonce}`} />;
  if (a === 'timeline' && b && c === 'edit') return <TimelineEditor key={'edit' + b} id={b} />;
  if (a === 'timeline' && b) return <TimelineEntryPage key={b} id={b} />;
  if (a === 'timeline') return <TimelinePage />;
  if (a === 'map' && b && c === 'edit') return <MapEditor key={'edit-map' + b} locationId={b} />;
  if (a === 'map' && b) return <MapPage key={'map' + b} locationId={b} />;
  if (a === 'setup') return <SetupPage />;
  return <HomePage />;
}

/** "Viewing: now / as of <date>" control. While a date is set, everything is read-only. */
function TimeBar() {
  const c = useCampaign();
  const [picking, setPicking] = useState(false);
  const latest = sortTimeline(c.settings.calendar, c.timeline).at(-1)?.date;
  const [date, setDate] = useState<GameDate>(() => c.asOf ?? latest ?? { year: 1492, month: 0, day: 1 });
  if (c.asOf) {
    return (
      <div className="timebar past">
        <span>
          Viewing the story as of <strong><DateText date={c.asOf} /></strong> · read-only
        </span>
        <DatePicker value={c.asOf} onChange={(d) => c.setAsOf(d)} />
        <button className="btn small" onClick={() => c.setAsOf(null)}>
          Return to now
        </button>
      </div>
    );
  }
  return (
    <div className="timebar">
      {picking ? (
        <>
          <span className="muted">View the story as of</span>
          <DatePicker value={date} onChange={setDate} />
          <button
            className="btn small primary"
            onClick={() => {
              c.setAsOf(date);
              setPicking(false);
            }}
          >
            View
          </button>
          <button className="btn small ghost" onClick={() => setPicking(false)}>
            Cancel
          </button>
        </>
      ) : (
        <button className="btn small ghost" onClick={() => setPicking(true)} title="See every entry as it was on a given date">
          Viewing: now ▾
        </button>
      )}
    </div>
  );
}

export function App() {
  const c = useCampaign();
  const route = useRoute();
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      const typing = target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearching(true);
      } else if (e.key === '/' && !typing) {
        e.preventDefault();
        setSearching(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const totalConflicts = [...c.derived.conflictCount.values()].reduce((x, y) => x + y, 0);
  const openThreads = [...c.derived.threads.values()].filter((t) => !['Resolved', 'Abandoned'].includes(t.status)).length;
  const [a, b] = route.parts;
  const counts = new Map<string, number>();
  for (const e of c.entities) counts.set(e.typeId, (counts.get(e.typeId) ?? 0) + 1);

  return (
    <div className="app">
      <nav className="sidebar">
        <a className="brand" href={href.home()}>
          {c.settings.campaignName}
        </a>
        <button className="search-btn" onClick={() => setSearching(true)}>
          Search… <kbd>Ctrl K</kbd>
        </button>
        <div className="nav-section">Wiki</div>
        {c.types.map((t) => (
          <a key={t.id} href={href.type(t.id)} className={a === 'type' && b === t.id ? 'active' : ''}>
            {t.plural} <span className="count">{counts.get(t.id) ?? 0}</span>
          </a>
        ))}
        <div className="nav-section">Story</div>
        <a href={href.threads()} className={a === 'threads' || a === 'thread' ? 'active' : ''}>
          Threads <span className="count">{openThreads}</span>
        </a>
        <a href={href.timeline()} className={a === 'timeline' ? 'active' : ''}>
          Timeline <ConflictBadge count={totalConflicts} />
        </a>
        {!c.readOnly && (
          <a href={href.newEntry()} className="small-link">
            + New timeline entry
          </a>
        )}
        <a href={href.drafts()} className={a === 'drafts' ? 'active' : ''}>
          Drafts <span className="count">{c.drafts.length}</span>
        </a>
        <div className="nav-spacer" />
        <a href={href.setup()} className={a === 'setup' ? 'active' : ''}>
          Setup
        </a>
      </nav>
      <main>
        <TimeBar key={c.asOf ? 'past' : 'now'} />
        <Page route={route} readOnly={c.readOnly} />
      </main>
      {searching && <SearchPalette onClose={() => setSearching(false)} />}
    </div>
  );
}
