import { useState } from 'react';
import { FieldValueEditor } from '../components/common';
import { db } from '../lib/db';
import { ancestors } from '../lib/derive';
import { detectReferences } from '../lib/references';
import { newId, type Entity, type FieldState } from '../lib/types';
import { href, navigate } from '../router';
import { useCampaign } from '../store';

export function EntityEditor({ id, typeId, parentId }: { id?: string; typeId?: string; parentId?: string }) {
  const c = useCampaign();
  const existing = id ? c.entityById.get(id) : undefined;
  const [draft, setDraft] = useState<Entity>(
    () =>
      existing ?? {
        id: newId(),
        typeId: typeId ?? c.types[0]?.id ?? '',
        name: '',
        aliases: [],
        prose: '',
        parentId,
        values: {},
        refs: [],
        createdAt: Date.now(),
        updatedAt: Date.now(),
      },
  );
  const [aliasText, setAliasText] = useState(draft.aliases.join(', '));
  const [error, setError] = useState('');
  if (id && !existing) return <div className="page"><p>That entry doesn’t exist.</p></div>;
  const type = c.typeById.get(draft.typeId);

  const setValue = (fieldId: string, v: FieldState) =>
    setDraft((d) => ({ ...d, values: { ...d.values, [fieldId]: v } }));

  // Possible parents: same type, not itself and not one of its own descendants.
  const parentOptions = type?.hierarchical
    ? c.entities
        .filter((e) => e.typeId === draft.typeId && e.id !== draft.id)
        .filter((e) => !ancestors(c.entityById, e).some((a) => a.id === draft.id))
        .sort((a, b) => a.name.localeCompare(b.name))
    : [];

  const save = async () => {
    const name = draft.name.trim();
    if (!name) return setError('Give the entry a name.');
    const clash = c.entities.find((e) => e.id !== draft.id && e.name.trim().toLowerCase() === name.toLowerCase());
    if (clash && !confirm(`Another entry is already named “${clash.name}”. Auto-references will only pick one of them. Save anyway?`)) return;
    // References are recomputed only here, when the prose is saved, against the names that exist right now.
    const proseChanged = !existing || existing.prose !== draft.prose;
    const refs = proseChanged ? detectReferences(draft.prose, c.entities, draft.id) : draft.refs;
    const aliases = aliasText
      .split(',')
      .map((a) => a.trim())
      .filter(Boolean);
    await db.entities.put({ ...draft, name, aliases, refs, updatedAt: Date.now() });
    navigate(`/entity/${draft.id}`);
  };

  const remove = async () => {
    if (!existing) return;
    const uses = c.timeline.filter((t) => t.changes.some((ch) => ch.entityId === existing.id)).length;
    const msg = uses
      ? `Delete “${existing.name}”? ${uses} timeline entr${uses === 1 ? 'y has changes' : 'ies have changes'} for it; those changes will be flagged.`
      : `Delete “${existing.name}”?`;
    if (!confirm(msg)) return;
    await db.transaction('rw', db.entities, async () => {
      // Children of a deleted location move up to its parent.
      const kids = c.entities.filter((e) => e.parentId === existing.id);
      for (const k of kids) await db.entities.put({ ...k, parentId: existing.parentId });
      await db.entities.delete(existing.id);
    });
    navigate(`/type/${existing.typeId}`);
  };

  return (
    <div className="page editor">
      <div className="page-head">
        <h1>{existing ? `Edit ${existing.name}` : `New ${type?.name ?? 'entry'}`}</h1>
      </div>
      {error && <p className="error">{error}</p>}
      <div className="form-grid">
        <label>
          Name
          <input autoFocus value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
        </label>
        <label>
          Type
          <select
            value={draft.typeId}
            onChange={(e) => setDraft({ ...draft, typeId: e.target.value, parentId: undefined })}
          >
            {c.types.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </label>
        <label className="span2">
          Aliases <span className="muted small">(comma separated — used by search only, not auto-references)</span>
          <input value={aliasText} onChange={(e) => setAliasText(e.target.value)} />
        </label>
        {type?.hierarchical && (
          <label>
            Inside of
            <select
              value={draft.parentId ?? ''}
              onChange={(e) => setDraft({ ...draft, parentId: e.target.value || undefined })}
            >
              <option value="">(top level)</option>
              {parentOptions.map((p) => (
                <option key={p.id} value={p.id}>
                  {[...ancestors(c.entityById, p).map((a) => a.name), p.name].join(' › ')}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      {type && type.fields.some((f) => !f.tracked) && (
        <fieldset>
          <legend>Details</legend>
          <div className="form-grid">
            {type.fields
              .filter((f) => !f.tracked)
              .map((f) => (
                <label key={f.id}>
                  {f.name}
                  <FieldValueEditor field={f} value={draft.values[f.id] ?? null} onChange={(v) => setValue(f.id, v)} selfId={draft.id} />
                </label>
              ))}
          </div>
        </fieldset>
      )}

      {type && type.fields.some((f) => f.tracked) && (
        <fieldset>
          <legend>Starting state</legend>
          <p className="muted small">
            Values before anything on the timeline. After that, these only change through timeline entries.
          </p>
          <div className="form-grid">
            {type.fields
              .filter((f) => f.tracked)
              .map((f) => (
                <label key={f.id}>
                  {f.name}
                  <FieldValueEditor field={f} value={draft.values[f.id] ?? null} onChange={(v) => setValue(f.id, v)} selfId={draft.id} />
                </label>
              ))}
          </div>
        </fieldset>
      )}

      <label className="block">
        Description
        <textarea
          rows={14}
          value={draft.prose}
          onChange={(e) => setDraft({ ...draft, prose: e.target.value })}
          placeholder="Write freely. Names of other entries typed here are linked when you save."
        />
      </label>

      <div className="actions">
        <button className="btn primary" onClick={save}>
          Save
        </button>
        <a className="btn" href={existing ? href.entity(existing.id) : href.type(draft.typeId)}>
          Cancel
        </a>
        {existing && (
          <button className="btn danger right" onClick={remove}>
            Delete
          </button>
        )}
      </div>
    </div>
  );
}
