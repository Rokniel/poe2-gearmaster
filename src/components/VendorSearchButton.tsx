import { useEffect, useState } from 'react';
import { Check, Regex } from 'lucide-react';
import { VendorSearch } from '../engine/vendorSearch';

interface Props {
  search: VendorSearch;
  /** The overlay's small icon button; otherwise a labelled "Regex" button. */
  compact?: boolean;
}

/** Copies a search string that highlights items with the build's main stats at vendors and in the stash. */
export function VendorSearchButton({ search, compact = false }: Props) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(t);
  }, [copied]);

  const empty = search.search === '';
  const title = empty
    ? 'This playstyle weighs no stat highly enough for a vendor search.'
    : `Copy a search for this build's main stats. Paste it into a vendor's or the stash's search box (Ctrl+F) to highlight items that have them.\nLooks for: ${search.stats.join(', ')}`;
  const copy = () => {
    navigator.clipboard.writeText(search.search).then(
      () => setCopied(true),
      () => setCopied(false)
    );
  };
  const Icon = copied ? Check : Regex;

  return compact ? (
    <button
      type="button"
      onClick={copy}
      disabled={empty}
      title={title}
      aria-label={copied ? 'Vendor search copied' : 'Copy vendor search'}
      className="rounded border border-stone-800 bg-stone-950/90 hover:border-stone-700 p-1 text-stone-400 hover:text-amber-300 shrink-0 transition disabled:opacity-40 disabled:hover:text-stone-400"
    >
      <Icon className={`w-3 h-3 ${copied ? 'text-emerald-300' : ''}`} />
    </button>
  ) : (
    <button
      type="button"
      onClick={copy}
      disabled={empty}
      title={title}
      className="inline-flex items-center gap-1 rounded-md border border-stone-800 bg-stone-900 hover:bg-stone-800 hover:border-stone-700 px-2 py-1.5 text-[11px] text-stone-300 hover:text-amber-300 transition shrink-0 disabled:opacity-40 disabled:hover:bg-stone-900 disabled:hover:text-stone-300"
    >
      <Icon className={`w-3.5 h-3.5 ${copied ? 'text-emerald-300' : ''}`} />
      <span>Regex</span>
    </button>
  );
}
