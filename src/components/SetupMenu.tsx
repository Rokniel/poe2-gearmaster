import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check } from 'lucide-react';

export interface SetupMenuOption {
  value: string;
  label: string;
  /** Shown on the closed button in place of `label`. */
  buttonLabel?: string;
  /** A short muted note after the label, e.g. "default". */
  hint?: string;
  /** Muted text under the label; wraps inside the menu. */
  detail?: string;
}

/** A choice, or a divider with a section label. */
export type SetupMenuItem = SetupMenuOption | { heading: string };

interface SetupMenuProps {
  /** Accessible name of the button and its list. */
  label: string;
  title: string;
  value: string;
  items: SetupMenuItem[];
  onChoose: (value: string) => void;
  /** Classes for the button. */
  className: string;
}

const MAX_HEIGHT = 320;
/** Space kept between the menu and its button, and between the menu and the window edge. */
const GAP = 4;

const isOption = (item: SetupMenuItem | undefined): item is SetupMenuOption =>
  item !== undefined && 'value' in item;

/**
 * A select whose open list can say more than its button: hints, wrapped detail text and section
 * labels. The list has a fixed width, is drawn on top of the page and stays inside the window.
 * Keyboard focus stays on the button while the list is open.
 */
export const SetupMenu: React.FC<SetupMenuProps> = ({ label, title, value, items, onChoose, className }) => {
  const [open, setOpen] = useState(false);
  /** Index in `items` of the highlighted option. */
  const [active, setActive] = useState(-1);
  const [place, setPlace] = useState<{ left: number; top: number; maxHeight: number } | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const id = useId();

  const options = items.flatMap((item, i) => (isOption(item) ? [i] : []));
  const selected = items.findIndex((item) => isOption(item) && item.value === value);
  const current = items[selected];

  const openMenu = () => {
    setActive(selected >= 0 ? selected : (options[0] ?? -1));
    setPlace(null);
    setOpen(true);
    buttonRef.current?.focus();
  };
  const closeMenu = () => {
    setOpen(false);
    buttonRef.current?.focus();
  };
  const choose = (index: number) => {
    const item = items[index];
    if (isOption(item)) onChoose(item.value);
    closeMenu();
  };

  // Place the list under the chip, or above it when there is more room there, and inside the window.
  useLayoutEffect(() => {
    const button = buttonRef.current;
    const menu = menuRef.current;
    if (!open || !button || !menu) return;
    const anchor = (button.closest('label') ?? button).getBoundingClientRect();
    const below = window.innerHeight - anchor.bottom - GAP * 2;
    const above = anchor.top - GAP * 2;
    const up = menu.offsetHeight > below && above > below;
    const maxHeight = Math.max(80, Math.min(MAX_HEIGHT, up ? above : below));
    setPlace({
      left: Math.max(GAP, Math.min(anchor.left, window.innerWidth - menu.offsetWidth - GAP)),
      top: up ? anchor.top - GAP - Math.min(menu.offsetHeight, maxHeight) : anchor.bottom + GAP,
      maxHeight,
    });
  }, [open]);

  useEffect(() => {
    if (place) document.getElementById(`${id}-${active}`)?.scrollIntoView({ block: 'nearest' });
  }, [place, active, id]);

  // These listen on the window so they run first: an Escape or a click that belongs to the list
  // stops here and doesn't also close the panel the menu sits in, or hide the overlay.
  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (menuRef.current?.contains(target)) e.stopPropagation();
      // A click on the chip toggles the list through the button's own click.
      else if (!(buttonRef.current?.closest('label') ?? buttonRef.current)?.contains(target)) close();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      closeMenu();
    };
    const onScroll = (e: Event) => {
      if (!menuRef.current?.contains(e.target as Node)) close();
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', close);
    window.addEventListener('blur', close);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', close);
      window.removeEventListener('blur', close);
    };
  }, [open]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    const opens = e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown' || e.key === 'ArrowUp';
    if (!open) {
      if (!opens) return;
      e.preventDefault();
      openMenu();
      return;
    }
    const at = options.indexOf(active);
    if (e.key === 'ArrowDown') setActive(options[Math.min(at + 1, options.length - 1)]);
    else if (e.key === 'ArrowUp') setActive(options[Math.max(at - 1, 0)]);
    else if (e.key === 'Home') setActive(options[0]);
    else if (e.key === 'End') setActive(options[options.length - 1]);
    else if (e.key === 'Enter' || e.key === ' ') choose(active);
    else {
      // Tab closes the list and moves on.
      if (e.key === 'Tab') setOpen(false);
      return;
    }
    e.preventDefault();
  };

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        // A select-only combobox: focus stays here and aria-activedescendant points at the highlighted row.
        role="combobox"
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-activedescendant={open && active >= 0 ? `${id}-${active}` : undefined}
        title={title}
        onClick={() => (open ? closeMenu() : openMenu())}
        onKeyDown={onKeyDown}
        // Space clicks a button on key up; the key down above already handled it.
        onKeyUp={(e) => e.key === ' ' && e.preventDefault()}
        className={className}
      >
        {isOption(current) ? (current.buttonLabel ?? current.label) : ''}
      </button>
      {open &&
        createPortal(
          <div
            ref={menuRef}
            id={id}
            role="listbox"
            aria-label={label}
            // Keeps keyboard focus on the button.
            onMouseDown={(e) => e.preventDefault()}
            style={place ?? { left: 0, top: 0, maxHeight: MAX_HEIGHT, visibility: 'hidden' }}
            className="fixed z-50 w-60 max-w-[calc(100vw-8px)] select-none overflow-y-auto rounded-lg border border-stone-700 bg-stone-900 py-1 text-[11px] leading-snug text-stone-300 shadow-xl shadow-black/60"
          >
            {items.map((item, i) =>
              isOption(item) ? (
                <div
                  key={item.value}
                  id={`${id}-${i}`}
                  role="option"
                  aria-selected={i === selected}
                  onMouseMove={() => setActive(i)}
                  onClick={() => choose(i)}
                  className={`flex cursor-pointer items-start gap-1.5 px-2 py-1 ${
                    i === active ? 'bg-stone-800 text-stone-100' : ''
                  } ${i === selected ? 'font-medium text-amber-200' : ''}`}
                >
                  <Check
                    aria-hidden
                    className={`mt-0.5 h-3 w-3 shrink-0 text-amber-300 ${i === selected ? '' : 'invisible'}`}
                  />
                  <span className="min-w-0">
                    {item.label}
                    {item.hint && <span className="text-[10px] font-normal text-stone-500"> ({item.hint})</span>}
                    {item.detail && (
                      <span className="block text-[10px] font-normal text-stone-500">{item.detail}</span>
                    )}
                  </span>
                </div>
              ) : (
                <div
                  key={item.heading}
                  role="presentation"
                  className="mt-1 border-t border-stone-700/70 px-2 pb-0.5 pt-1.5 text-[10px] text-stone-500"
                >
                  {item.heading}
                </div>
              )
            )}
          </div>,
          document.body
        )}
    </>
  );
};
