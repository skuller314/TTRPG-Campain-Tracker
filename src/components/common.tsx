import { useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { clampDate, formatDate, weekdayOf } from '../lib/calendar';
import { db } from '../lib/db';
import type { Whereabouts } from '../lib/derive';
import { searchEntities } from '../lib/search';
import { asList, entryText, type Change, type Draft, type Entity, type FieldDef, type FieldState, type GameDate, type TimelineEntry, type Value } from '../lib/types';
import { href } from '../router';
import { useCampaign } from '../store';

export function EntityLink({ id, entity }: { id?: string; entity?: Entity }) {
  const c = useCampaign();
  const e = entity ?? (id ? c.entityById.get(id) : undefined);
  if (!e) return <span className="muted">(deleted entry)</span>;
  const type = c.typeById.get(e.typeId);
  return (
    <a className="elink" href={href.entity(e.id)} title={type?.name}>
      {e.name}
    </a>
  );
}

export function TypeTag({ typeId }: { typeId: string }) {
  const c = useCampaign();
  return <span className={`tag tag-${typeId}`}>{c.typeById.get(typeId)?.name ?? '?'}</span>;
}

export function ValueView({ value }: { value: Value | null | undefined }) {
  if (!value) return <span className="muted">—</span>;
  if (value.t === 'ref') return <EntityLink id={value.id} />;
  return <span className="text-value">{value.v}</span>;
}

export function StateView({ state }: { state: FieldState | undefined }) {
  const list = asList(state);
  if (!list.length) return <span className="muted">—</span>;
  return (
    <span className="state-list">
      {list.map((v, i) => (
        <span key={i}>
          {i > 0 && ', '}
          <ValueView value={v} />
        </span>
      ))}
    </span>
  );
}

export function DateText({ date }: { date: GameDate }) {
  const c = useCampaign();
  const wd = weekdayOf(c.settings.calendar, date);
  return (
    <span className="date" title={wd ?? undefined}>
      {formatDate(c.settings.calendar, date)}
    </span>
  );
}

export function EntryTitle({ entry }: { entry: TimelineEntry }) {
  return (
    <a className="tlink" href={href.entry(entry.id)}>
      <span className={`kind kind-${entry.kind}`}>{entry.kind === 'session' ? 'Session' : 'Event'}</span>{' '}
      {entryLabel(entry)}
    </a>
  );
}

/** Title for a timeline entry: its name, or the start of its summary for untitled events. */
export function entryLabel(entry: TimelineEntry): string {
  if (entry.sessionName.trim()) return entry.sessionName;
  const first = entryText(entry).split(/\n/)[0];
  return first.length > 60 ? first.slice(0, 57).trimEnd() + '…' : first || 'Untitled';
}

export function ConflictBadge({ count, title }: { count: number; title?: string }) {
  if (!count) return null;
  return (
    <span className="conflict-badge" title={title ?? 'Conflicts with earlier timeline entries'}>
      ⚠ {count}
    </span>
  );
}

export function DatePicker({ value, onChange }: { value: GameDate; onChange: (d: GameDate) => void }) {
  const c = useCampaign();
  const cal = c.settings.calendar;
  const set = (d: GameDate) => onChange(clampDate(cal, d));
  const month = cal.months[value.month];
  const days = Math.max(1, month?.days ?? 1);
  return (
    <span className="date-picker">
      <select
        aria-label="Day"
        value={value.day}
        disabled={days <= 1}
        onChange={(e) => set({ ...value, day: Number(e.target.value) })}
      >
        {Array.from({ length: days }, (_, i) => (
          <option key={i} value={i + 1}>
            {i + 1}
          </option>
        ))}
      </select>
      <select aria-label="Month" value={value.month} onChange={(e) => set({ ...value, month: Number(e.target.value) })}>
        {cal.months.map((m, i) => (
          <option key={i} value={i}>
            {m.name}
          </option>
        ))}
      </select>
      <input
        aria-label="Year"
        type="number"
        className="year"
        value={value.year}
        onChange={(e) => set({ ...value, year: Number(e.target.value) || 0 })}
      />
      <span className="muted">{cal.eraLabel}</span>
    </span>
  );
}

interface PickerOption {
  key: string;
  label: string;
  sub?: string;
  value: Value | Entity;
}

/**
 * Search-as-you-type picker. Lists matching entries (optionally restricted to a type),
 * choice options, and a "write in" option for free text.
 */
export function Picker({
  placeholder,
  typeIds,
  choices,
  allowEntities = true,
  allowWriteIn = false,
  onPick,
  autoFocus,
  exclude,
}: {
  placeholder: string;
  /** restrict entry results to these types (undefined or empty = any type) */
  typeIds?: string[];
  choices?: string[];
  allowEntities?: boolean;
  allowWriteIn?: boolean;
  onPick: (v: Value) => void;
  autoFocus?: boolean;
  exclude?: Set<string>;
}) {
  const c = useCampaign();
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const options = useMemo<PickerOption[]>(() => {
    const out: PickerOption[] = [];
    const ql = q.trim().toLowerCase();
    for (const ch of choices ?? []) {
      if (!ql || ch.toLowerCase().includes(ql)) out.push({ key: 'c:' + ch, label: ch, value: { t: 'text', v: ch } });
    }
    if (allowEntities) {
      const pool = c.entities.filter((e) => (!typeIds?.length || typeIds.includes(e.typeId)) && !exclude?.has(e.id));
      const hits = ql
        ? searchEntities(pool, q, 12).map((h) => ({ e: h.entity, alias: h.viaAlias }))
        : [...pool].sort((a, b) => a.name.localeCompare(b.name)).slice(0, 12).map((e) => ({ e, alias: undefined }));
      for (const { e, alias } of hits) {
        out.push({
          key: 'e:' + e.id,
          label: e.name,
          sub: [c.typeById.get(e.typeId)?.name, alias && `aka ${alias}`].filter(Boolean).join(' · '),
          value: e,
        });
      }
    }
    if (allowWriteIn && q.trim() && !out.some((o) => o.label.toLowerCase() === ql)) {
      out.push({ key: 'w', label: `Use “${q.trim()}” as written`, sub: 'one-off text', value: { t: 'text', v: q.trim() } });
    }
    return out;
  }, [q, choices, allowEntities, allowWriteIn, c.entities, c.typeById, typeIds, exclude]);

  const pick = (o: PickerOption) => {
    const v: Value = 'typeId' in o.value ? { t: 'ref', id: o.value.id } : o.value;
    onPick(v);
    setQ('');
    setOpen(false);
  };

  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setOpen(true);
      setActive((a) => Math.min(a + 1, options.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => Math.max(a - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (options[active]) pick(options[active]);
    } else if (e.key === 'Escape') {
      setOpen(false);
    }
  };

  return (
    <div className="picker">
      <input
        ref={inputRef}
        value={q}
        placeholder={placeholder}
        autoFocus={autoFocus}
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
          setActive(0);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={onKey}
      />
      {open && options.length > 0 && (
        <ul className="picker-list">
          {options.map((o, i) => (
            <li
              key={o.key}
              className={i === active ? 'active' : ''}
              onMouseDown={(e) => {
                e.preventDefault();
                pick(o);
              }}
              onMouseEnter={() => setActive(i)}
            >
              <span>{o.label}</span>
              {o.sub && <span className="muted small"> {o.sub}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Editor for a field's value on the wiki page (static values and starting values of tracked fields). */
export function FieldValueEditor({
  field,
  value,
  onChange,
  selfId,
}: {
  field: FieldDef;
  value: FieldState;
  onChange: (v: FieldState) => void;
  selfId?: string;
}) {
  const list = asList(value);
  if (field.kind === 'text' && !field.multi) {
    const v = list[0];
    return (
      <input
        value={v && v.t === 'text' ? v.v : ''}
        onChange={(e) => onChange(e.target.value ? { t: 'text', v: e.target.value } : null)}
      />
    );
  }
  const remove = (i: number) => {
    const next = list.filter((_, j) => j !== i);
    onChange(field.multi ? next : null);
  };
  const add = (v: Value) => onChange(field.multi ? [...list, v] : v);
  const exclude = new Set(list.filter((v) => v.t === 'ref').map((v) => (v as { id: string }).id));
  if (selfId) exclude.add(selfId);
  return (
    <div className="value-editor">
      {list.map((v, i) => (
        <Chip key={i} onRemove={() => remove(i)}>
          <ValueView value={v} />
        </Chip>
      ))}
      {(field.multi || list.length === 0) && (
        <Picker
          placeholder={field.kind === 'ref' ? 'Search entries…' : 'Choose or type…'}
          typeIds={field.kind === 'ref' ? field.refTypeIds : undefined}
          allowEntities={field.kind === 'ref'}
          choices={field.kind === 'choice' ? field.options : undefined}
          allowWriteIn
          exclude={exclude}
          onPick={add}
        />
      )}
    </div>
  );
}

/** Where something is: the resolved place, plus who/what it is with. */
export function WhereView({ where }: { where: Whereabouts | undefined }) {
  if (!where) return <span className="muted">—</span>;
  const place = where.place ? (
    <EntityLink id={where.place} />
  ) : where.text ? (
    <span className="text-value">{where.text}</span>
  ) : (
    <span className="muted">{where.cycle ? 'unknown (loop)' : 'unknown'}</span>
  );
  if (!where.via.length) return place;
  return (
    <span className="where">
      {place}{' '}
      <span className="muted small">
        with{' '}
        {where.via.map((id, i) => (
          <span key={id}>
            {i > 0 && ' › '}
            <EntityLink id={id} />
          </span>
        ))}
      </span>
    </span>
  );
}

/** Small list of text chips with an input; only the × on a chip removes it. */
export function ChipInput({
  values,
  onChange,
  placeholder,
}: {
  values: string[];
  onChange: (v: string[]) => void;
  placeholder?: string;
}) {
  const [text, setText] = useState('');
  const commit = () => {
    const parts = text.split(',').map((x) => x.trim()).filter(Boolean);
    if (parts.length) onChange([...values, ...parts.filter((p) => !values.includes(p))]);
    setText('');
  };
  return (
    <div className="value-editor">
      {values.map((v, i) => (
        <Chip key={v + i} onRemove={() => onChange(values.filter((_, j) => j !== i))} label={`Remove ${v}`}>
          {v}
        </Chip>
      ))}
      <input
        value={text}
        placeholder={placeholder}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ',') {
            e.preventDefault();
            commit();
          }
        }}
        onBlur={commit}
      />
    </div>
  );
}

/** Banner shown on read-only screens while viewing the past. */
export function ReadOnlyNotice() {
  const c = useCampaign();
  if (!c.asOf) return null;
  return (
    <div className="page">
      <p className="card notice">
        You are viewing the story as of <DateText date={c.asOf} />, which is read-only.{' '}
        <button className="btn small" onClick={() => c.setAsOf(null)}>
          Return to now
        </button>{' '}
        to edit. Your drafts are kept.
      </p>
    </div>
  );
}

/** Link to a thread (optionally positioned at one of its beats). */
export function ThreadLink({ id, beatId }: { id: string; beatId?: string }) {
  const c = useCampaign();
  const t = c.threadById.get(id);
  if (!t) return <span className="muted">(deleted thread)</span>;
  return (
    <a className="thread-link" href={href.thread(id, beatId)}>
      {t.title || 'Untitled thread'}
    </a>
  );
}

export function StatusBadge({ status }: { status: string }) {
  return <span className={`status status-${status.toLowerCase().replace(/\W+/g, '-')}`}>{status || '—'}</span>;
}

/** Full check = the players know this beat; half check = they don't. */
export function KnownMark({ known, onToggle }: { known: boolean; onToggle?: () => void }) {
  const label = known ? 'Known to the players' : 'Unknown to the players';
  const body = (
    <>
      <span className="known-icon" aria-hidden>
        ✔
      </span>{' '}
      {known ? 'Known' : 'Unknown'}
    </>
  );
  return onToggle ? (
    <button type="button" className={'known-mark ' + (known ? 'known' : 'unknown')} title={`${label} (click to change)`} onClick={onToggle}>
      {body}
    </button>
  ) : (
    <span className={'known-mark ' + (known ? 'known' : 'unknown')} title={label}>
      {body}
    </span>
  );
}

/** Chips for every thread a beat is tagged with; each links to that thread at this beat. */
export function BeatThreadChips({ threadIds, beatId, exclude }: { threadIds: string[]; beatId: string; exclude?: string }) {
  const c = useCampaign();
  const ids = threadIds.filter((t) => t !== exclude && c.threadById.has(t));
  if (!ids.length) return null;
  return (
    <span className="beat-threads">
      {exclude && <span className="muted small">also in </span>}
      {ids.map((t) => (
        <a key={t} className="thread-chip" href={href.thread(t, beatId)}>
          {c.threadById.get(t)!.title || 'Untitled thread'}
        </a>
      ))}
    </span>
  );
}

/** A value in a chip; only its × removes it (clicks anywhere else do nothing). */
export function Chip({
  children,
  onRemove,
  label = 'Remove',
  className = '',
}: {
  children: ReactNode;
  onRemove?: () => void;
  label?: string;
  className?: string;
}) {
  return (
    <span className={`chip ${className}`.trim()}>
      {children}
      {onRemove && (
        <button type="button" className="chip-x" onClick={onRemove} aria-label={label}>
          ×
        </button>
      )}
    </span>
  );
}

/** One timeline change, e.g. "Alive → Dead" or "+ joins Iron Circle". */
export function ChangeText({ change }: { change: Change }) {
  if (change.op === 'add') return <><span className="op">+ joins</span> <ValueView value={change.to} /></>;
  if (change.op === 'remove') return <><span className="op">− leaves</span> <ValueView value={change.to} /></>;
  return (
    <>
      <ValueView value={change.from} /> <span className="op">→</span> <ValueView value={change.to} />
    </>
  );
}

/** Shown on a page whose entry, timeline entry or thread has unsaved draft edits. */
export function DraftBanner({ id, kind }: { id: string; kind: Draft['kind'] }) {
  const c = useCampaign();
  const draft = c.draftById.get(id);
  if (!draft) return null;
  const label = { entity: 'entry', timeline: 'timeline entry', thread: 'thread', map: 'map' }[kind];
  const resume =
    draft.kind === 'map' ? href.editMap(draft.data.locationId) : { entity: href.editEntity, timeline: href.editEntry, thread: href.editThread }[draft.kind](id);
  return (
    <div className="card notice row">
      <span>You have unsaved draft edits to this {label}.</span>
      {!c.readOnly && (
        <a className="btn small" href={resume}>
          Resume draft
        </a>
      )}
      <button className="btn small ghost" onClick={() => confirm('Discard the draft edits?') && db.drafts.delete(id)}>
        Discard
      </button>
    </div>
  );
}

/** The buttons at the bottom of every editor. */
export function EditorActions({
  onCommit,
  closeHref,
  onDiscard,
  onDelete,
  deleteLabel,
}: {
  onCommit: () => void;
  /** where "Keep as draft & close" goes */
  closeHref: string;
  onDiscard: () => void;
  /** only for something already committed */
  onDelete?: () => void;
  deleteLabel?: string;
}) {
  return (
    <div className="actions">
      <button className="btn primary" onClick={onCommit}>
        Commit
      </button>
      <a className="btn" href={closeHref}>
        Keep as draft &amp; close
      </a>
      <button className="btn" onClick={onDiscard}>
        Discard draft
      </button>
      {onDelete && (
        <button className="btn danger right" onClick={onDelete}>
          {deleteLabel}
        </button>
      )}
    </div>
  );
}
