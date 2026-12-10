import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';

export interface DropdownOption {
  value: string;
  label: string;
  /** Shown on the closed button in place of `label`. */
  buttonLabel?: string;
  /** A short muted note after the label, e.g. "default". */
  hint?: string;
  /** Muted text under the label; wraps inside the menu. */
  detail?: string;
  /** Shown but not choosable; skipped by the keyboard. */
  disabled?: boolean;
}

/** A choice, or a divider with a section label. */
export type DropdownItem = DropdownOption | { heading: string };

interface DropdownProps {
  /** Accessible name of the button and its list. */
  label: string;
  title?: string;
  value: string;
  items: DropdownItem[];
  onChoose: (value: string) => void;
  /** Classes for the button. */
  className: string;
  disabled?: boolean;
  /** Shown on the button when `value` matches no option. */
  placeholder?: string;
  /** Draw the arrow inside the button. Turn off where the surrounding chip draws its own, or wants none. */
  chevron?: boolean;
}

const MAX_HEIGHT = 320;
const MIN_WIDTH = 240;
/** Space kept between the menu and its button, and between the menu and the window edge. */
const GAP = 4;
/** A pause this long starts a new typed search. */
const TYPING_PAUSE_MS = 500;

const isOption = (item: DropdownItem | undefined): item is DropdownOption =>
  item !== undefined && 'value' in item;

/** What typing matches: the label without a leading marker such as a star. */
const searchText = (option: DropdownOption) =>
  option.label.replace(/^[^\p{L}\p{N}]+/u, '').toLowerCase();

/**
 * The app's select. Its open list can say more than its button: hints, wrapped detail text and
 * section labels. The list is at least as wide as the button, is drawn on top of the page and
 * stays inside the window. Keyboard focus stays on the button while the list is open.
 */
export const Dropdown: React.FC<DropdownProps> = ({
  label,
  title,
  value,
  items,
  onChoose,
  className,
  disabled,
  placeholder = '',
  chevron = true,
}) => {
  const [open, setOpen] = useState(false);
  /** Index in `items` of the highlighted option. */
  const [active, setActive] = useState(-1);
  const [place, setPlace] = useState<{
    left: number;
    top: number;
    width: number;
    maxHeight: number;
  } | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const typed = useRef({ text: '', at: 0 });
  const id = useId();

  /** Indexes of the choosable options, which the keyboard moves between. */
  const options = items.flatMap((item, i) => (isOption(item) && !item.disabled ? [i] : []));
  const selected = items.findIndex((item) => isOption(item) && item.value === value);
  const current = items[selected];
  const text = isOption(current) ? (current.buttonLabel ?? current.label) : placeholder;

  const openMenu = () => {
    setActive(options.includes(selected) ? selected : (options[0] ?? -1));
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
    // Like a native select, confirming the current choice changes nothing.
    if (isOption(item) && !item.disabled && item.value !== value) onChoose(item.value);
    closeMenu();
  };

  const isTyping = () => Date.now() - typed.current.at <= TYPING_PAUSE_MS;
  // Typing jumps to the next option that starts with the typed text, like a native select: the
  // highlight when the list is open, the choice itself when it is closed.
  const typeAhead = (key: string) => {
    const typedText = (isTyping() ? typed.current.text : '') + key.toLowerCase();
    typed.current = { text: typedText, at: Date.now() };
    // The same letter again steps through the options that start with it.
    const stepping = [...typedText].every((c) => c === typedText[0]);
    const query = stepping ? typedText[0] : typedText;
    const start = options.indexOf(open ? active : selected) + (stepping ? 1 : 0);
    for (let n = 0; n < options.length; n++) {
      const index = options[Math.max(0, start + n) % options.length];
      const item = items[index];
      if (!isOption(item) || !searchText(item).startsWith(query)) continue;
      if (open) setActive(index);
      else if (index !== selected) onChoose(item.value);
      return;
    }
  };

  // Place the list under the chip, or above it when there is more room there, and inside the window.
  useLayoutEffect(() => {
    const button = buttonRef.current;
    const menu = menuRef.current;
    if (!open || !button || !menu) return;
    const anchor = (button.closest('label') ?? button).getBoundingClientRect();
    // Set before measuring: the list's height depends on how its text wraps.
    const width = Math.max(MIN_WIDTH, anchor.width);
    menu.style.width = `${width}px`;
    const below = window.innerHeight - anchor.bottom - GAP * 2;
    const above = anchor.top - GAP * 2;
    const up = menu.offsetHeight > below && above > below;
    const maxHeight = Math.max(80, Math.min(MAX_HEIGHT, up ? above : below));
    setPlace({
      left: Math.max(GAP, Math.min(anchor.left, window.innerWidth - menu.offsetWidth - GAP)),
      top: up ? anchor.top - GAP - Math.min(menu.offsetHeight, maxHeight) : anchor.bottom + GAP,
      width,
      maxHeight,
    });
  }, [open]);

  useEffect(() => {
    if (place) document.getElementById(`${id}-${active}`)?.scrollIntoView({ block: 'nearest' });
  }, [place, active, id]);

  // These listen on the window so they run first: an Escape or a click that belongs to the list
  // stops here and doesn't also close the panel or dialog the menu sits in, or hide the overlay.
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
    // Shortcuts with Ctrl, Alt or Meta belong to the app, not the menu.
    if (e.ctrlKey || e.metaKey || e.altKey) {
      // Still stop a modified Enter from clicking the button; the event goes on to the app.
      if (e.key === 'Enter') e.preventDefault();
      return;
    }
    const printable = e.key.length === 1;
    // A space is part of the typed text only in the middle of it; otherwise it opens or chooses.
    if (printable && (e.key !== ' ' || isTyping())) {
      e.preventDefault();
      typeAhead(e.key);
      return;
    }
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
        disabled={disabled}
        onClick={() => (open ? closeMenu() : openMenu())}
        onKeyDown={onKeyDown}
        // Space clicks a button on key up; the key down above already handled it.
        onKeyUp={(e) => e.key === ' ' && e.preventDefault()}
        className={chevron ? `inline-flex items-center gap-1 ${className}` : className}
      >
        {chevron ? (
          <>
            <span className="min-w-0 flex-1 truncate text-left">{text}</span>
            <ChevronDown aria-hidden className="h-3 w-3 shrink-0 text-stone-500" />
          </>
        ) : (
          text
        )}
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
            className="fixed z-50 max-w-[calc(100vw-8px)] select-none overflow-y-auto rounded-lg border border-stone-700 bg-stone-900 py-1 text-[11px] leading-snug text-stone-300 shadow-xl shadow-black/60"
          >
            {items.map((item, i) =>
              isOption(item) ? (
                <div
                  key={item.value}
                  id={`${id}-${i}`}
                  role="option"
                  aria-selected={i === selected}
                  aria-disabled={item.disabled || undefined}
                  onMouseMove={item.disabled ? undefined : () => setActive(i)}
                  onClick={item.disabled ? undefined : () => choose(i)}
                  className={`flex items-start gap-1.5 px-2 py-1 ${
                    item.disabled ? 'cursor-default text-stone-600' : 'cursor-pointer'
                  } ${i === active ? 'bg-stone-800 text-stone-100' : ''} ${
                    i === selected ? 'font-medium text-amber-200' : ''
                  }`}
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
                  className="mt-1 border-t border-stone-700/70 px-2 pb-0.5 pt-1.5 text-[10px] text-stone-500 first:mt-0 first:border-t-0"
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
