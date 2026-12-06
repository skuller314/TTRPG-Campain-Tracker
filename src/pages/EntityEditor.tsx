import { useCallback, useState } from 'react';
import { ChipInput, FieldValueEditor } from '../components/common';
import { db } from '../lib/db';
import { ancestors } from '../lib/derive';
import { detectReferences } from '../lib/references';
import { newId, type Entity, type FieldState } from '../lib/types';
import { href, navigate } from '../router';
import { useCampaign } from '../store';
import { useAutosaveDraft } from '../useDraft';

function isBlankEntity(e: Entity): boolean {
  return !e.name.trim() && !e.prose.trim() && !e.aliases.length && Object.values(e.values).every((v) => v == null || (Array.isArray(v) && !v.length));
}

export function EntityEditor({ id, typeId, parentId }: { id?: string; typeId?: string; parentId?: string }) {
  const c = useCampaign();
  const existing = id ? c.entityById.get(id) : undefined;
  const saved = id ? c.draftById.get(id) : undefined;
  const [draft, setDraft] = useState<Entity>(
    () =>
      (saved?.kind === 'entity' ? saved.data : undefined) ??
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
  const [error, setError] = useState('');
  // Once a new entry's draft exists, give it a stable address so it can be resumed.
  const onFirstSave = useCallback(() => {
    if (!existing) history.replaceState(null, '', `#/entity/${draft.id}/edit`);
  }, [existing, draft.id]);
  const { finish } = useAutosaveDraft('entity', draft, existing, isBlankEntity, onFirstSave);

  if (id && !existing && !saved) return <div className="page"><p>That entry or draft doesn’t exist.</p></div>;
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

  const commit = async () => {
    const name = draft.name.trim();
    if (!name) return setError('Give the entry a name.');
    const clash = c.entities.find((e) => e.id !== draft.id && e.name.trim().toLowerCase() === name.toLowerCase());
    if (clash && !confirm(`Another entry is already named “${clash.name}”. Auto-references will only pick one of them. Commit anyway?`)) return;
    // References are recomputed only here, when edited prose is committed, against the names that exist right now.
    const proseChanged = !existing || existing.prose !== draft.prose;
    const refs = proseChanged ? detectReferences(draft.prose, c.entities, draft.id) : draft.refs;
    finish();
    await db.transaction('rw', db.entities, db.drafts, async () => {
      await db.entities.put({ ...draft, name, refs, updatedAt: Date.now() });
      await db.drafts.delete(draft.id);
    });
    navigate(`/entity/${draft.id}`);
  };

  const discard = async () => {
    if (!confirm(existing ? 'Discard your unsaved edits?' : 'Discard this new entry?')) return;
    finish();
    await db.drafts.delete(draft.id);
    navigate(existing ? `/entity/${existing.id}` : `/type/${draft.typeId}`);
  };

  const remove = async () => {
    if (!existing) return;
    const uses = c.timeline.filter((t) => t.changes.some((ch) => ch.entityId === existing.id)).length;
    const msg = uses
      ? `Delete “${existing.name}”? ${uses} timeline entr${uses === 1 ? 'y has changes' : 'ies have changes'} for it; those changes will be flagged.`
      : `Delete “${existing.name}”?`;
    if (!confirm(msg)) return;
    finish();
    await db.transaction('rw', db.entities, db.drafts, async () => {
      // Children of a deleted location move up to its parent.
      const kids = c.entities.filter((e) => e.parentId === existing.id);
      for (const k of kids) await db.entities.put({ ...k, parentId: existing.parentId });
      await db.entities.delete(existing.id);
      await db.drafts.delete(existing.id);
    });
    navigate(`/type/${existing.typeId}`);
  };

  // Note: fields are wrapped in <div>, not <label>. A label forwards clicks anywhere inside
  // it to its first button, which was a chip's ×, so stray clicks removed values.
  const fieldBlock = (f: NonNullable<typeof type>['fields'][number]) => (
    <div className="field" key={f.id}>
      <span className="field-label">{f.name}</span>
      <FieldValueEditor field={f} value={draft.values[f.id] ?? null} onChange={(v) => setValue(f.id, v)} selfId={draft.id} />
    </div>
  );

  return (
    <div className="page editor">
      <div className="page-head">
        <h1>{existing ? `Edit ${existing.name}` : `New ${type?.name ?? 'entry'}`}</h1>
        <span className="draft-tag">Draft</span>
      </div>
      <p className="muted small">
        Your work is kept as a draft automatically, even if you click away. It isn’t searchable or linkable until you
        commit it.
      </p>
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
        <div className="field span2">
          <span className="field-label">
            Aliases <span className="muted small">(Enter or comma to add — used by search only, not auto-references)</span>
          </span>
          <ChipInput values={draft.aliases} onChange={(aliases) => setDraft((d) => ({ ...d, aliases }))} placeholder="Add an alias…" />
        </div>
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
          <div className="form-grid">{type.fields.filter((f) => !f.tracked).map(fieldBlock)}</div>
        </fieldset>
      )}

      {type && type.fields.some((f) => f.tracked) && (
        <fieldset>
          <legend>Starting state</legend>
          <p className="muted small">
            Values before anything on the timeline. After that, these only change through timeline entries. A
            location can be a place, or a group or character to travel with.
          </p>
          <div className="form-grid">{type.fields.filter((f) => f.tracked).map(fieldBlock)}</div>
        </fieldset>
      )}

      <label className="block">
        Description
        <textarea
          rows={14}
          value={draft.prose}
          onChange={(e) => setDraft({ ...draft, prose: e.target.value })}
          placeholder="Write freely. Names of other entries typed here are linked when you commit."
        />
      </label>

      <div className="actions">
        <button className="btn primary" onClick={commit}>
          Commit
        </button>
        <a className="btn" href={existing ? href.entity(existing.id) : href.drafts()}>
          Keep as draft &amp; close
        </a>
        <button className="btn" onClick={discard}>
          Discard draft
        </button>
        {existing && (
          <button className="btn danger right" onClick={remove}>
            Delete entry
          </button>
        )}
      </div>
    </div>
  );
}
