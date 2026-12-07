// The timeline summary as paragraph blocks. Reads like one document:
//   - Enter twice (Enter on an empty line) starts a new paragraph block
//   - Backspace at the very start of a paragraph merges it into the one above
//   - Pasting text with blank lines splits it into paragraphs
// Each paragraph's margin holds its thread tags (making it a beat), the known/unknown
// mark (once tagged), and move/delete buttons.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ClipboardEvent, type KeyboardEvent } from 'react';
import { db } from '../lib/db';
import { newId, type Block, type Thread } from '../lib/types';
import { useCampaign } from '../store';
import { KnownMark } from './common';

function newBlock(text = ''): Block {
  return { id: newId(), text, threadIds: [], known: true };
}

function AutoTextarea({
  value,
  onChange,
  onKeyDown,
  onPaste,
  placeholder,
  textareaRef,
  onFocus,
}: {
  value: string;
  onChange: (v: string) => void;
  onKeyDown: (e: KeyboardEvent<HTMLTextAreaElement>) => void;
  onPaste: (e: ClipboardEvent<HTMLTextAreaElement>) => void;
  placeholder?: string;
  textareaRef: (el: HTMLTextAreaElement | null) => void;
  onFocus?: () => void;
}) {
  const ref = useRef<HTMLTextAreaElement | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight + 2}px`;
  }, [value]);
  return (
    <textarea
      ref={(el) => {
        ref.current = el;
        textareaRef(el);
      }}
      className="block-text"
      rows={2}
      value={value}
      placeholder={placeholder}
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={onKeyDown}
      onPaste={onPaste}
      onFocus={onFocus}
    />
  );
}

/** Adds a thread tag: pick an existing thread by title, or create one from just a title. */
function ThreadTagPicker({ exclude, onPick, onClose }: { exclude: string[]; onPick: (id: string) => void; onClose: () => void }) {
  const c = useCampaign();
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const ql = q.trim().toLowerCase();
  const options = useMemo(() => {
    const list: { key: string; label: string; thread?: Thread }[] = c.threads
      .filter((t) => !exclude.includes(t.id) && (!ql || t.title.toLowerCase().includes(ql)))
      .sort((a, b) => a.title.localeCompare(b.title))
      .slice(0, 12)
      .map((t) => ({ key: t.id, label: t.title || 'Untitled thread', thread: t }));
    if (ql && !c.threads.some((t) => t.title.trim().toLowerCase() === ql)) {
      list.push({ key: 'new', label: `+ New thread “${q.trim()}”` });
    }
    return list;
  }, [c.threads, exclude, q, ql]);

  const pick = async (i: number) => {
    const o = options[i];
    if (!o) return;
    if (o.thread) return onPick(o.thread.id);
    const t: Thread = { id: newId(), title: q.trim(), premise: '', status: 'Seeded', sides: [], createdAt: Date.now(), updatedAt: Date.now() };
    await db.threads.put(t);
    onPick(t.id);
  };

  return (
    <div className="picker thread-picker">
      <input
        autoFocus
        value={q}
        placeholder="Thread…"
        onChange={(e) => {
          setQ(e.target.value);
          setActive(0);
        }}
        onBlur={() => setTimeout(onClose, 150)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setActive((a) => Math.min(a + 1, options.length - 1));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setActive((a) => Math.max(a - 1, 0));
          } else if (e.key === 'Enter') {
            e.preventDefault();
            void pick(active);
          } else if (e.key === 'Escape') onClose();
        }}
      />
      {options.length > 0 && (
        <ul className="picker-list">
          {options.map((o, i) => (
            <li
              key={o.key}
              className={i === active ? 'active' : ''}
              onMouseEnter={() => setActive(i)}
              onMouseDown={(e) => {
                e.preventDefault();
                void pick(i);
              }}
            >
              {o.label}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function BlockEditor({
  blocks,
  onChange,
  entryKind,
}: {
  blocks: Block[];
  onChange: (b: Block[]) => void;
  entryKind: 'session' | 'event';
}) {
  const c = useCampaign();
  const refs = useRef(new Map<string, HTMLTextAreaElement>());
  const focusNext = useRef<{ id: string; caret: number } | null>(null);
  const [tagging, setTagging] = useState<string | null>(null);

  useEffect(() => {
    const f = focusNext.current;
    if (!f) return;
    const el = refs.current.get(f.id);
    if (el) {
      el.focus();
      el.setSelectionRange(f.caret, f.caret);
      focusNext.current = null;
    }
  });

  const set = (i: number, patch: Partial<Block>) => onChange(blocks.map((b, j) => (j === i ? { ...b, ...patch } : b)));
  const defaultKnown = entryKind === 'session';

  const onKeyDown = (i: number) => (e: KeyboardEvent<HTMLTextAreaElement>) => {
    const el = e.currentTarget;
    const b = blocks[i];
    const caret = el.selectionStart;
    const collapsed = el.selectionStart === el.selectionEnd;
    if (e.key === 'Enter' && !e.shiftKey && collapsed && caret > 0 && b.text[caret - 1] === '\n') {
      // Second Enter in a row: split into a new paragraph block here.
      e.preventDefault();
      const before = b.text.slice(0, caret - 1).replace(/\s+$/, '');
      const after = b.text.slice(caret).replace(/^\s+/, '');
      const nb = { ...newBlock(after), known: defaultKnown };
      const next = [...blocks];
      next.splice(i, 1, { ...b, text: before }, nb);
      focusNext.current = { id: nb.id, caret: 0 };
      onChange(next);
    } else if (e.key === 'Backspace' && collapsed && caret === 0 && i > 0) {
      // Backspace at the start: merge into the paragraph above.
      e.preventDefault();
      const prev = blocks[i - 1];
      const sep = prev.text && b.text ? '\n' : '';
      const merged: Block = {
        ...prev,
        text: prev.text + sep + b.text,
        threadIds: [...new Set([...prev.threadIds, ...b.threadIds])],
        known: prev.threadIds.length ? prev.known : b.known,
      };
      const next = [...blocks];
      next.splice(i - 1, 2, merged);
      focusNext.current = { id: prev.id, caret: prev.text.length + sep.length };
      onChange(next);
    }
  };

  const onPaste = (i: number) => (e: ClipboardEvent<HTMLTextAreaElement>) => {
    const pasted = e.clipboardData.getData('text');
    if (!/\n\s*\n/.test(pasted)) return; // single paragraph: normal paste
    e.preventDefault();
    const el = e.currentTarget;
    const b = blocks[i];
    const full = b.text.slice(0, el.selectionStart) + pasted + b.text.slice(el.selectionEnd);
    const parts = full.split(/\n\s*\n/).map((p) => p.trim());
    const extra = parts.slice(1).map((t) => ({ ...newBlock(t), known: defaultKnown }));
    const next = [...blocks];
    next.splice(i, 1, { ...b, text: parts[0] }, ...extra);
    const last = extra[extra.length - 1];
    if (last) focusNext.current = { id: last.id, caret: last.text.length };
    onChange(next);
  };

  const move = (i: number, d: number) => {
    const j = i + d;
    if (j < 0 || j >= blocks.length) return;
    const next = [...blocks];
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next);
  };

  const addTag = (i: number, threadId: string) => {
    const b = blocks[i];
    if (b.threadIds.includes(threadId)) return;
    // The first tag sets the default mark: sessions are known, events unknown.
    set(i, { threadIds: [...b.threadIds, threadId], known: b.threadIds.length ? b.known : defaultKnown });
  };

  return (
    <div className="block-editor">
      {blocks.map((b, i) => (
        <div key={b.id} className={'block-row' + (b.threadIds.length ? ' is-beat' : '')}>
          <AutoTextarea
            value={b.text}
            placeholder={i === 0 ? 'What happened. Enter twice for a new paragraph; tag paragraphs with threads on the right.' : ''}
            onChange={(text) => set(i, { text })}
            onKeyDown={onKeyDown(i)}
            onPaste={onPaste(i)}
            textareaRef={(el) => (el ? refs.current.set(b.id, el) : refs.current.delete(b.id))}
          />
          <div className="block-margin">
            <div className="block-tags">
              {b.threadIds.map((t) => (
                <span key={t} className="chip thread-tag">
                  {c.threadById.get(t)?.title || '(deleted thread)'}
                  <button
                    type="button"
                    className="chip-x"
                    aria-label="Remove thread tag"
                    onClick={() => set(i, { threadIds: b.threadIds.filter((x) => x !== t) })}
                  >
                    ×
                  </button>
                </span>
              ))}
              {tagging === b.id ? (
                <ThreadTagPicker exclude={b.threadIds} onPick={(id) => { addTag(i, id); setTagging(null); }} onClose={() => setTagging(null)} />
              ) : (
                <button type="button" className="btn small ghost add-tag" onClick={() => setTagging(b.id)}>
                  + thread
                </button>
              )}
            </div>
            <div className="block-tools">
              {b.threadIds.length > 0 && <KnownMark known={b.known} onToggle={() => set(i, { known: !b.known })} />}
              <span className="spacer" />
              <button type="button" className="btn small ghost" onClick={() => move(i, -1)} disabled={i === 0} aria-label="Move paragraph up">
                ↑
              </button>
              <button type="button" className="btn small ghost" onClick={() => move(i, 1)} disabled={i === blocks.length - 1} aria-label="Move paragraph down">
                ↓
              </button>
              <button
                type="button"
                className="btn small ghost"
                disabled={blocks.length === 1}
                aria-label="Delete paragraph"
                onClick={() => (b.text.trim() === '' || confirm('Delete this paragraph?')) && onChange(blocks.filter((_, j) => j !== i))}
              >
                ✕
              </button>
            </div>
          </div>
        </div>
      ))}
      <button type="button" className="btn small" onClick={() => {
        const nb = { ...newBlock(), known: defaultKnown };
        focusNext.current = { id: nb.id, caret: 0 };
        onChange([...blocks, nb]);
      }}>
        + Paragraph
      </button>
    </div>
  );
}
