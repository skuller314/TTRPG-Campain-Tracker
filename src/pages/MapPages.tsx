// Maps: a location's uploaded image with pins. Place pins open that location's page; keyed rooms
// (A, B, 1, 2…) keep their notes inside the map and open in the side panel.
import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { DraftBanner, EditorActions, EntityLink, Picker } from '../components/common';
import { MapViewer, type Spot } from '../components/MapViewer';
import { db } from '../lib/db';
import { ancestors } from '../lib/derive';
import { detectReferences, findMentions } from '../lib/references';
import { byLabel, nextLabel, type KeyPin } from '../lib/maps';
import { newId, type Entity, type MapDoc, type Pin } from '../lib/types';
import { href, navigate } from '../router';
import { useCampaign } from '../store';
import { useAutosaveDraft } from '../useDraft';


/** The map's image as a URL for <img>; null when the map has no image. */
function useMapImage(mapId: string | undefined) {
  const img = useLiveQuery(() => (mapId ? db.images.get(mapId).then((x) => x ?? null) : null), [mapId]);
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    if (!img) return setUrl(undefined);
    const u = URL.createObjectURL(img.blob);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [img]);
  return { img, url };
}

async function imageSize(file: Blob): Promise<{ width: number; height: number }> {
  const url = URL.createObjectURL(file);
  try {
    const el = new Image();
    el.src = url;
    await el.decode();
    // Some SVGs have no size of their own.
    return { width: el.naturalWidth || 1000, height: el.naturalHeight || 1000 };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Stores the file exactly as given. Creates the map on first upload; replacing keeps the pins. */
async function saveMapImage(locationId: string, existing: MapDoc | undefined, file: File): Promise<boolean> {
  const { width, height } = await imageSize(file);
  const id = existing?.id ?? newId();
  await db.transaction('rw', db.maps, db.images, async () => {
    if (!existing) await db.maps.put({ id, locationId, pins: [], createdAt: Date.now(), updatedAt: Date.now() });
    await db.images.put({ id, blob: file, name: file.name, type: file.type, width, height });
  });
  // Ask the browser not to clear the site's storage when space runs low.
  return (await navigator.storage?.persist?.()) ?? false;
}

/** Removes a location's map, its image and any draft of it. */
export async function deleteMap(map: MapDoc): Promise<void> {
  await Promise.all([db.maps.delete(map.id), db.images.delete(map.id), db.drafts.delete(map.id)]);
}

/** Text with the entries it named (when committed) as links. */
function LinkedText({ text, refs }: { text: string; refs: string[] }) {
  const c = useCampaign();
  const named = refs.map((id) => c.entityById.get(id)).filter((e): e is Entity => !!e);
  const parts: ReactNode[] = [];
  let at = 0;
  for (const m of findMentions(text, named)) {
    if (m.start > at) parts.push(text.slice(at, m.start));
    parts.push(<EntityLink key={m.start} id={m.id} />);
    at = m.end;
  }
  parts.push(text.slice(at));
  return <div className="prose">{parts}</div>;
}

/** Breadcrumb of the places containing this one; each opens its map if it has one. */
function MapCrumbs({ location }: { location: Entity }) {
  const c = useCampaign();
  return (
    <div className="breadcrumb">
      {ancestors(c.entityById, location).map((a) => (
        <span key={a.id}>
          <a href={c.mapByLocation.has(a.id) ? href.map(a.id) : href.entity(a.id)}>{a.name}</a> ›{' '}
        </span>
      ))}
      <a href={href.entity(location.id)}>{location.name}</a>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------

/** On a location's page: its map, or a button to add one. */
export function MapCard({ location }: { location: Entity }) {
  const c = useCampaign();
  const map = c.mapByLocation.get(location.id);
  const { url } = useMapImage(map?.id);
  const fileRef = useRef<HTMLInputElement>(null);
  const [msg, setMsg] = useState('');

  const upload = async (file: File) => {
    try {
      const kept = await saveMapImage(location.id, map, file);
      setMsg(kept ? '' : 'Your browser may clear stored data if the disk runs low on space. Export backups regularly.');
    } catch {
      setMsg('That file could not be read as an image.');
    }
  };
  const remove = async () => {
    if (map && confirm(`Remove the map of ${location.name}, with all its pins and room notes?`)) await deleteMap(map);
  };
  if (!map && c.readOnly) return null;

  return (
    <section className="card map-card">
      <h3>Map</h3>
      {map && url && (
        <a href={href.map(location.id)}>
          <img className="map-thumb" src={url} alt={`Map of ${location.name}`} />
        </a>
      )}
      {map && (
        <p className="muted small">
          {map.pins.filter((p) => p.kind === 'place').length} places ·{' '}
          {map.pins.filter((p) => p.kind === 'key').length} keyed rooms
        </p>
      )}
      <div className="row">
        {map && (
          <a className="btn small primary" href={href.map(location.id)}>
            Open map
          </a>
        )}
        {!c.readOnly && (
          <>
            {map && (
              <a className="btn small" href={href.editMap(location.id)}>
                Edit pins
              </a>
            )}
            <button className="btn small" onClick={() => fileRef.current?.click()}>
              {map ? 'Replace image…' : '+ Add a map'}
            </button>
            {map && (
              <button className="btn small ghost" onClick={remove}>
                Remove map
              </button>
            )}
          </>
        )}
      </div>
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) upload(f);
          e.target.value = '';
        }}
      />
      {msg && <p className="muted small">{msg}</p>}
    </section>
  );
}

// ---------------------------------------------------------------------------------------------

function KeyList({ pins, selectedId, onSelect }: { pins: Pin[]; selectedId?: string; onSelect: (p: Pin) => void }) {
  const keys = pins.filter((p): p is KeyPin => p.kind === 'key').sort(byLabel);
  if (!keys.length) return null;
  return (
    <ul className="key-list">
      {keys.map((k) => (
        <li key={k.id} className={k.id === selectedId ? 'selected' : ''}>
          <button type="button" onClick={() => onSelect(k)}>
            <span className="pin-key">{k.label || '?'}</span> {k.title || <span className="muted">Untitled</span>}
          </button>
        </li>
      ))}
    </ul>
  );
}

export function MapPage({ locationId }: { locationId: string }) {
  const c = useCampaign();
  const location = c.entityById.get(locationId);
  const map = c.mapByLocation.get(locationId);
  const { img, url } = useMapImage(map?.id);
  const [selected, setSelected] = useState<string>();
  const [focus, setFocus] = useState<{ id: string; n: number }>();

  if (!location) return <div className="page"><p>That place doesn’t exist.</p></div>;
  if (!map) {
    return (
      <div className="page">
        <p>
          <EntityLink entity={location} /> has no map yet. Add one from its page.
        </p>
      </div>
    );
  }
  const pick = (p: Pin) => {
    setSelected(p.id);
    setFocus({ id: p.id, n: (focus?.n ?? 0) + 1 });
  };
  const room = map.pins.find((p): p is KeyPin => p.id === selected && p.kind === 'key');
  const places = map.pins.filter((p) => p.kind === 'place');

  return (
    <div className="page map-page">
      <MapCrumbs location={location} />
      <div className="page-head">
        <h1>Map of {location.name}</h1>
        {!c.readOnly && (
          <a className="btn" href={href.editMap(locationId)}>
            Edit pins
          </a>
        )}
      </div>
      <DraftBanner id={map.id} kind="map" />
      <div className="map-layout">
        {img && url ? (
          <MapViewer
            url={url}
            width={img.width}
            height={img.height}
            pins={map.pins}
            selectedId={selected}
            focus={focus}
            onPinClick={(p) => (p.kind === 'place' ? navigate(`/entity/${p.entityId}`) : setSelected(p.id))}
          />
        ) : (
          <div className="map-viewer muted">{img === null ? 'This map’s image is missing.' : 'Loading…'}</div>
        )}
        <aside className="map-side">
          {room ? (
            <section className="card room">
              <h3>
                <span className="pin-key">{room.label || '?'}</span> {room.title}
              </h3>
              {room.text ? <LinkedText text={room.text} refs={room.refs} /> : <p className="muted small">No notes.</p>}
            </section>
          ) : (
            <p className="muted small">
              {[
                map.pins.some((p) => p.kind === 'key') && 'Click a key on the map or below to read its notes.',
                places.length > 0 && 'Click a place to open its page.',
                !map.pins.length && 'No pins yet. Use “Edit pins” to add places and keyed rooms.',
              ]
                .filter(Boolean)
                .join(' ')}
            </p>
          )}
          <KeyList pins={map.pins} selectedId={selected} onSelect={pick} />
          {places.length > 0 && (
            <>
              <h3>Places</h3>
              <ul className="plain">
                {places.map((p) => (
                  <li key={p.id}>
                    <EntityLink id={p.entityId} />
                  </li>
                ))}
              </ul>
            </>
          )}
        </aside>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------

/** Changing what a pin is attached to, or a room's notes. */
function PinForm({ pin, onChange, onDelete, placeTypes, selfId }: {
  pin: Pin;
  onChange: (p: Pin) => void;
  onDelete: () => void;
  placeTypes: string[];
  selfId: string;
}) {
  return (
    <section className="card pin-form">
      {pin.kind === 'key' ? (
        <>
          <div className="row">
            <label className="pin-label-input">
              Key
              <input value={pin.label} onChange={(e) => onChange({ ...pin, label: e.target.value })} />
            </label>
            <label className="grow">
              Title
              <input value={pin.title} placeholder="e.g. Flooded crypt" onChange={(e) => onChange({ ...pin, title: e.target.value })} />
            </label>
          </div>
          <label className="block">
            Notes
            <textarea
              rows={10}
              value={pin.text}
              placeholder="What’s here. Names of wiki entries are linked when you commit."
              onChange={(e) => onChange({ ...pin, text: e.target.value })}
            />
          </label>
        </>
      ) : (
        <div className="field">
          <span className="field-label">Place</span>
          <span>
            <EntityLink id={pin.entityId} />
          </span>
          <Picker
            placeholder="Change to another place…"
            typeIds={placeTypes}
            exclude={new Set([selfId, pin.entityId])}
            onPick={(v) => v.t === 'ref' && onChange({ ...pin, entityId: v.id })}
          />
        </div>
      )}
      <button className="btn small danger" onClick={onDelete}>
        Delete pin
      </button>
    </section>
  );
}

export function MapEditor({ locationId }: { locationId: string }) {
  const c = useCampaign();
  const location = c.entityById.get(locationId);
  const existing = c.mapByLocation.get(locationId);
  if (!location || !existing) {
    return <div className="page"><p>There is no map to edit here. Add one from the place’s page.</p></div>;
  }
  return <MapEditorForm location={location} existing={existing} />;
}

function MapEditorForm({ location, existing }: { location: Entity; existing: MapDoc }) {
  const c = useCampaign();
  const locationId = location.id;
  const saved = c.draftById.get(existing.id);
  const [draft, setDraft] = useState<MapDoc>(() => structuredClone(saved?.kind === 'map' ? saved.data : existing));
  const { img, url } = useMapImage(existing.id);
  const [selected, setSelected] = useState<string>();
  const [pending, setPending] = useState<Spot | null>(null);
  const placeTypes = useMemo(() => c.types.filter((t) => t.hierarchical).map((t) => t.id), [c.types]);
  // A map is created by uploading its image, so a map draft always has a committed version.
  const { close } = useAutosaveDraft('map', draft, existing, () => true);

  const setPins = (fn: (pins: Pin[]) => Pin[]) => setDraft((d) => ({ ...d, pins: fn(d.pins) }));
  const updatePin = (p: Pin) => setPins((pins) => pins.map((x) => (x.id === p.id ? p : x)));
  const addPin = (p: Pin) => {
    setPins((pins) => [...pins, p]);
    setSelected(p.id);
    setPending(null);
  };
  const deletePin = (id: string) => {
    setPins((pins) => pins.filter((x) => x.id !== id));
    if (selected === id) setSelected(undefined);
  };
  const pin = draft.pins.find((p) => p.id === selected);

  const commit = async () => {
    // Room notes get their references recomputed only when edited (never retroactively).
    const before = new Map(existing.pins.map((p) => [p.id, p]));
    const pins = draft.pins.map((p): Pin => {
      if (p.kind !== 'key') return p;
      const old = before.get(p.id);
      const label = p.label.trim();
      const title = p.title.trim();
      const text = p.text.trim();
      const same = old?.kind === 'key' && old.title === title && old.text === text;
      return { ...p, label, title, text, refs: same ? p.refs : detectReferences(`${title}\n${text}`, c.entities, locationId) };
    });
    await close(`/map/${locationId}`, () => db.maps.put({ ...draft, pins, updatedAt: Date.now() }));
  };
  const discard = async () => {
    if (confirm('Discard your unsaved changes to this map?')) await close(`/map/${locationId}`);
  };

  return (
    <div className="page editor map-page">
      <MapCrumbs location={location} />
      <div className="page-head">
        <h1>Edit map of {location.name}</h1>
        <span className="draft-tag">Draft</span>
      </div>
      <p className="muted small">
        Click the map to add a pin; drag a pin to move it. Kept as a draft automatically until you commit.
      </p>
      <div className="map-layout">
        {img && url ? (
          <MapViewer
            url={url}
            width={img.width}
            height={img.height}
            pins={draft.pins}
            selectedId={selected}
            pending={pending}
            onPinClick={(p) => {
              setSelected(p.id);
              setPending(null);
            }}
            onMapClick={(spot) => {
              setPending(spot);
              setSelected(undefined);
            }}
            onPinMove={(p, spot) => updatePin({ ...p, ...spot })}
          />
        ) : (
          <div className="map-viewer muted">Loading…</div>
        )}
        <aside className="map-side">
          {pending && (
            <section className="card pin-form">
              <h3>New pin here</h3>
              <div className="row">
                <button
                  className="btn small primary"
                  onClick={() =>
                    addPin({ id: newId(), kind: 'key', ...pending, label: nextLabel(draft.pins), title: '', text: '', refs: [] })
                  }
                >
                  A keyed room ({nextLabel(draft.pins)})
                </button>
                <button className="btn small ghost" onClick={() => setPending(null)}>
                  Cancel
                </button>
              </div>
              <p className="muted small">or a place:</p>
              <Picker
                placeholder="Search locations…"
                typeIds={placeTypes}
                exclude={new Set([locationId])}
                onPick={(v) => v.t === 'ref' && addPin({ id: newId(), kind: 'place', ...pending, entityId: v.id })}
              />
            </section>
          )}
          {pin && (
            <PinForm key={pin.id} pin={pin} onChange={updatePin} onDelete={() => deletePin(pin.id)} placeTypes={placeTypes} selfId={locationId} />
          )}
          <KeyList pins={draft.pins} selectedId={selected} onSelect={(p) => setSelected(p.id)} />
          {draft.pins.some((p) => p.kind === 'place') && (
            <ul className="plain">
              {draft.pins.map(
                (p) =>
                  p.kind === 'place' && (
                    <li key={p.id} className={p.id === selected ? 'selected' : ''}>
                      <button type="button" className="link-btn" onClick={() => setSelected(p.id)}>
                        {c.entityById.get(p.entityId)?.name ?? '(deleted place)'}
                      </button>
                    </li>
                  ),
              )}
            </ul>
          )}
        </aside>
      </div>
      <EditorActions onCommit={commit} closeHref={href.map(locationId)} onDiscard={discard} />
    </div>
  );
}
