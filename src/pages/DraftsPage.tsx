import { db } from '../lib/db';
import { entryText } from '../lib/types';
import { href } from '../router';
import { useCampaign } from '../store';

export function DraftsPage() {
  const c = useCampaign();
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
              const label =
                d.kind === 'entity'
                  ? d.data.name.trim() || `Untitled ${c.typeById.get(d.data.typeId)?.name ?? 'entry'}`
                  : d.kind === 'thread'
                    ? d.data.title.trim() || 'Untitled thread'
                    : d.data.sessionName.trim() || entryText(d.data).slice(0, 50) || 'Untitled timeline entry';
              const open = d.kind === 'entity' ? href.editEntity(d.id) : d.kind === 'thread' ? href.editThread(d.id) : href.editEntry(d.id);
              const what =
                d.kind === 'entity' ? (c.typeById.get(d.data.typeId)?.name ?? 'entry').toLowerCase() : d.kind === 'thread' ? 'thread' : d.data.kind;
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
