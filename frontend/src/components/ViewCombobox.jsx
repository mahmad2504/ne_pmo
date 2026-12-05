import { useEffect, useId, useMemo, useRef, useState } from 'react';

function compareItems(left, right) {
  const byName = left.name.localeCompare(right.name, undefined, { sensitivity: 'base' });
  if (byName !== 0) return byName;
  return left.id - right.id;
}

function itemDetail(item, detail) {
  const value = item?.[detail];
  return value ? String(value) : '';
}

function matchesQuery(item, needle, detail) {
  const name = item.name.toLowerCase();
  const extra = itemDetail(item, detail).toLowerCase();
  return name.includes(needle) || extra.includes(needle);
}

export default function ChoiceCombobox({
  items,
  onPick,
  label = 'Views',
  placeholder = 'Choose a view',
  emptyText = 'No views match',
  detail = 'description',
}) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const rootRef = useRef(null);
  const inputRef = useRef(null);
  const optionRefs = useRef(new Map());
  const listId = useId();

  const sorted = useMemo(() => [...items].sort(compareItems), [items]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return sorted;
    return sorted
      .filter((item) => matchesQuery(item, needle, detail))
      .sort((left, right) => {
        const leftPrefix = left.name.toLowerCase().startsWith(needle) ? 0 : 1;
        const rightPrefix = right.name.toLowerCase().startsWith(needle) ? 0 : 1;
        return leftPrefix - rightPrefix;
      });
  }, [sorted, query, detail]);

  const highlighted = filtered.length === 0 ? -1 : Math.min(activeIndex, filtered.length - 1);
  const activeItem = highlighted >= 0 ? filtered[highlighted] : null;

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    if (!open || !activeItem) return;
    optionRefs.current.get(activeItem.id)?.scrollIntoView({ block: 'nearest' });
  }, [open, activeItem]);

  useEffect(() => {
    if (!open) return undefined;
    function onPointer(event) {
      if (!rootRef.current?.contains(event.target)) setOpen(false);
    }
    document.addEventListener('mousedown', onPointer);
    return () => document.removeEventListener('mousedown', onPointer);
  }, [open]);

  function choose(item) {
    onPick(item.id);
    setQuery('');
    setOpen(false);
    inputRef.current?.focus();
  }

  function moveActive(delta) {
    if (filtered.length === 0) return;
    setActiveIndex((current) => {
      const bounded = Math.min(current, filtered.length - 1);
      const next = bounded + delta;
      if (next < 0) return filtered.length - 1;
      if (next >= filtered.length) return 0;
      return next;
    });
  }

  function onKeyDown(event) {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (!open) setOpen(true);
      else moveActive(1);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (!open) setOpen(true);
      else moveActive(-1);
    } else if (event.key === 'Enter') {
      if (!open) return;
      event.preventDefault();
      if (activeItem) choose(activeItem);
    } else if (event.key === 'Escape') {
      if (!open && !query) return;
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      setQuery('');
    }
  }

  return (
    <div className="choice-combobox" ref={rootRef}>
      <input
        ref={inputRef}
        type="text"
        role="combobox"
        aria-label={label}
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && activeItem ? `${listId}-option-${activeItem.id}` : undefined}
        autoComplete="off"
        placeholder={placeholder}
        value={query}
        onMouseDown={() => setOpen(true)}
        onFocus={() => setOpen(true)}
        onChange={(event) => {
          setQuery(event.target.value);
          setActiveIndex(0);
          setOpen(true);
        }}
        onKeyDown={onKeyDown}
      />
      {open ? (
        <ul id={listId} className="choice-combobox__list" role="listbox" aria-label={label}>
          {filtered.length === 0 ? (
            <li className="choice-combobox__empty">{emptyText}</li>
          ) : filtered.map((item, index) => {
            const active = index === highlighted;
            const meta = itemDetail(item, detail);
            return (
              <li key={item.id} role="presentation">
                <button
                  id={`${listId}-option-${item.id}`}
                  ref={(node) => {
                    if (node) optionRefs.current.set(item.id, node);
                    else optionRefs.current.delete(item.id);
                  }}
                  type="button"
                  role="option"
                  aria-selected={active}
                  className={active ? 'choice-combobox__option choice-combobox__option--active' : 'choice-combobox__option'}
                  onMouseMove={() => setActiveIndex(index)}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => choose(item)}
                >
                  <span className="choice-combobox__name">{item.name}</span>
                  {meta ? <span className="choice-combobox__meta">{meta}</span> : null}
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}
