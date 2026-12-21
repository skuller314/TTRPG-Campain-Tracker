import { db } from '../lib/db';
import { entryText, type Draft } from '../lib/types';
import { href } from '../router';
import { useCampaign, type Campaign } from '../store';

export function DraftsPage() {
  const c = useCampaign();
  const describe = (d: Draft) => describeDraft(c, d);
  return (
    <div className="page">
      <div className="page-head">
        <h1>Drafts</h1>
      </div>
      <p className="muted small">
        Work in progress. Drafts aren’t searchable, aren’t linked from other pages, and don’t affect the timeline
        until you commit them. Each entry has at most one draft.
      </p>
      {c.drafts.length === 0 ? (
        <p className="muted">No drafts.</p>
      ) : (
        <table className="list">
          <thead>
            <tr>
              <th>Draft</th>
              <th>Kind</th>
              <th>Last edited</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {c.drafts.map((d) => {
              const { label, open, what } = describe(d);
              return (
                <tr key={d.id}>
                  <td>
                    {c.readOnly ? label : <a href={open}>{label}</a>}
                  </td>
                  <td>
                    {d.isNew ? 'New ' : 'Edits to '}
                    {what}
                  </td>
                  <td className="muted small">{new Date(d.updatedAt).toLocaleString()}</td>
                  <td className="nowrap">
                    {!c.readOnly && (
                      <a className="btn small" href={open}>
                        Resume
                      </a>
                    )}{' '}
                    <button className="btn small ghost" onClick={() => confirm(`Discard the draft “${label}”?`) && db.drafts.delete(d.id)}>
                      Discard
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
}

function describeDraft(c: Campaign, d: Draft): { label: string; open: string; what: string } {
  switch (d.kind) {
    case 'entity': {
      const type = c.typeById.get(d.data.typeId)?.name ?? 'entry';
      return { label: d.data.name.trim() || `Untitled ${type}`, open: href.editEntity(d.id), what: type.toLowerCase() };
    }
    case 'thread':
      return { label: d.data.title.trim() || 'Untitled thread', open: href.editThread(d.id), what: 'thread' };
    case 'timeline':
      return {
        label: d.data.sessionName.trim() || entryText(d.data).slice(0, 50) || 'Untitled timeline entry',
        open: href.editEntry(d.id),
        what: d.data.kind,
      };
    case 'map':
      return {
        label: `Map of ${c.entityById.get(d.data.locationId)?.name ?? '(deleted place)'}`,
        open: href.editMap(d.data.locationId),
        what: 'map',
      };
  }
}
