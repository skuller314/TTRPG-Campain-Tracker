import { useEffect, useState } from 'react';
import { ConflictBadge } from './components/common';
import { SearchPalette } from './components/SearchPalette';
import { EntityEditor } from './pages/EntityEditor';
import { EntityPage } from './pages/EntityPage';
import { SetupPage } from './pages/SetupPage';
import { TimelineEditor } from './pages/TimelineEditor';
import { HomePage, TimelineEntryPage, TimelinePage } from './pages/TimelinePages';
import { TypeListPage } from './pages/TypeListPage';
import { href, useRoute, type Route } from './router';
import { useCampaign } from './store';

function Page({ route }: { route: Route }) {
  const [a, b, c] = route.parts;
  if (a === 'type' && b) return <TypeListPage key={b} typeId={b} />;
  if (a === 'new' && b) return <EntityEditor key={'new' + b} typeId={b} parentId={route.query.get('parent') ?? undefined} />;
  if (a === 'entity' && b && c === 'edit') return <EntityEditor key={'edit' + b} id={b} />;
  if (a === 'entity' && b) return <EntityPage key={b} id={b} />;
  if (a === 'timeline' && b === 'new') return <TimelineEditor key="new-entry" />;
  if (a === 'timeline' && b && c === 'edit') return <TimelineEditor key={'edit' + b} id={b} />;
  if (a === 'timeline' && b) return <TimelineEntryPage key={b} id={b} />;
  if (a === 'timeline') return <TimelinePage />;
  if (a === 'setup') return <SetupPage />;
  return <HomePage />;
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
        <a href={href.timeline()} className={a === 'timeline' ? 'active' : ''}>
          Timeline <ConflictBadge count={totalConflicts} />
        </a>
        <a href={href.newEntry()} className="small-link">
          + New timeline entry
        </a>
        <div className="nav-spacer" />
        <a href={href.setup()} className={a === 'setup' ? 'active' : ''}>
          Setup
        </a>
      </nav>
      <main>
        <Page route={route} />
      </main>
      {searching && <SearchPalette onClose={() => setSearching(false)} />}
    </div>
  );
}
