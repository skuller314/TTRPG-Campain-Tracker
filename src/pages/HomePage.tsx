import { ConflictBadge, DateText, EntityLink, EntryTitle, TypeTag } from '../components/common';
import { href } from '../router';
import { useCampaign } from '../store';

export function HomePage() {
  const c = useCampaign();
  const recent = [...c.derived.sorted].reverse().slice(0, 6);
  const edited = [...c.entities].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 10);
  const conflicted = c.derived.sorted.filter((t) => c.derived.conflictCount.get(t.id));
  const latest = c.derived.sorted[c.derived.sorted.length - 1];
  return (
    <div className="page">
      <div className="page-head">
        <h1>{c.settings.campaignName}</h1>
      </div>
      <p className="muted">
        {latest ? (
          <>
            Latest in-world date: <DateText date={latest.date} />
          </>
        ) : (
          'No timeline entries yet.'
        )}{' '}
        · Press <kbd>Ctrl</kbd>+<kbd>K</kbd> or <kbd>/</kbd> to search.
      </p>
      {conflicted.length > 0 && (
        <section className="card notice">
          <h3>⚠ Entries with conflicts</h3>
          <ul className="plain">
            {conflicted.map((t) => (
              <li key={t.id}>
                <EntryTitle entry={t} /> <ConflictBadge count={c.derived.conflictCount.get(t.id)!} />
              </li>
            ))}
          </ul>
        </section>
      )}
      <div className="two-col">
        <section className="card">
          <h3>Recent timeline</h3>
          {recent.length ? (
            <ul className="plain">
              {recent.map((t) => (
                <li key={t.id}>
                  <span className="muted small">
                    <DateText date={t.date} />
                  </span>{' '}
                  <EntryTitle entry={t} />
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted small">
              <a href={href.newEntry()}>Add your first session or event</a>
            </p>
          )}
        </section>
        <section className="card">
          <h3>Recently edited</h3>
          {edited.length ? (
            <ul className="plain">
              {edited.map((e) => (
                <li key={e.id}>
                  <EntityLink entity={e} /> <TypeTag typeId={e.typeId} />
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted small">No entries yet. Pick a type in the sidebar to start your wiki.</p>
          )}
        </section>
      </div>
    </div>
  );
}
