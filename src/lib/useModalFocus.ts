import { useEffect, useRef, useState } from 'react';

const FOCUSABLE = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

function focusableIn(dialog: HTMLElement): HTMLElement[] {
  return Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
    (el) => el.getClientRects().length > 0
  );
}

/** Later dialogs render on top, so the last open one in the document is the one in front. */
function isTopmostDialog(dialog: HTMLElement): boolean {
  const open = document.querySelectorAll('[aria-modal="true"]');
  return open[open.length - 1] === dialog;
}

/**
 * Focus handling for a modal dialog (attach the returned ref to the element with
 * `aria-modal="true"`): moves focus into it on open, to an element marked `data-autofocus` or
 * else the first focusable one; keeps Tab and Shift+Tab inside the dialog in front; and puts
 * focus back where it was when the dialog closes.
 */
export function useModalFocus<T extends HTMLElement>() {
  const dialogRef = useRef<T>(null);
  const [openedFrom] = useState(() => document.activeElement);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    // Opened from a dialog that has just closed: that dialog has already put focus back.
    const returnTo = openedFrom?.isConnected ? openedFrom : document.activeElement;
    const initial =
      dialog.querySelector<HTMLElement>('[data-autofocus]') ?? focusableIn(dialog)[0] ?? dialog;
    initial.focus();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Tab' || !isTopmostDialog(dialog)) return;
      const items = focusableIn(dialog);
      const first = items[0] ?? dialog;
      const last = items[items.length - 1] ?? dialog;
      const active = document.activeElement;
      if (!dialog.contains(active)) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      } else if (e.shiftKey && (active === first || active === dialog)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      if (returnTo instanceof HTMLElement) returnTo.focus();
    };
  }, [openedFrom]);

  return dialogRef;
}
