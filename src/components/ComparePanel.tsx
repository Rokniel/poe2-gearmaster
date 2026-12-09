import React from 'react';
import { AlertTriangle, ArrowDownRight, ArrowUpRight, Sparkles } from 'lucide-react';
import { ComparisonResult, EquippedSlotKey, UpgradeVerdict } from '../types/item';
import { getSlotShortLabel } from '../engine/slots';

const VERDICT_BADGE: Record<UpgradeVerdict, string> = {
  'Strong Upgrade': 'bg-emerald-500/20 text-emerald-300 border-emerald-400/50',
  Upgrade: 'bg-teal-500/20 text-teal-300 border-teal-400/50',
  'Craft Potential': 'bg-violet-500/20 text-violet-300 border-violet-400/50',
  'Sidegrade / Situational': 'bg-amber-500/20 text-amber-300 border-amber-400/50',
  'Trade-off': 'bg-orange-500/20 text-orange-300 border-orange-400/50',
  Downgrade: 'bg-rose-500/15 text-rose-300 border-rose-400/40',
  Incompatible: 'bg-rose-500/25 text-rose-200 border-rose-400/60',
};

const LEAN_SWAP_BADGE = 'bg-teal-500/15 text-teal-200 border-teal-400/40';

interface ComparePanelProps {
  comparison: ComparisonResult;
  comparedSlotKey: EquippedSlotKey;
  availableSlotKeys?: EquippedSlotKey[];
  onSelectCompareSlot?: (key: EquippedSlotKey) => void;
  compact?: boolean;
}

export const ComparePanel: React.FC<ComparePanelProps> = ({
  comparison,
  comparedSlotKey,
  availableSlotKeys = [],
  onSelectCompareSlot,
  compact = false,
}) => {
  const { equipped, verdict, headline, deltas, warnings, highlights, scoreDelta, lean } = comparison;
  const signedDelta = scoreDelta >= 0 ? `+${scoreDelta}` : `${scoreDelta}`;
  const badgeText =
    verdict === 'Incompatible'
      ? 'Incompatible'
      : lean
        ? `Close call · lean ${lean} (${signedDelta})`
        : `${verdict} (${signedDelta})`;
  const badgeClass = lean === 'swap' ? LEAN_SWAP_BADGE : VERDICT_BADGE[verdict];

  return (
    <div className="rounded-lg border border-stone-800 bg-stone-900/85 p-2.5 space-y-2">
      {/* Header */}
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5 text-[10px] uppercase tracking-wider text-stone-400">
            <span>
              vs. {getSlotShortLabel(comparedSlotKey)} ({equipped.item.name})
            </span>
            {availableSlotKeys.length > 1 && onSelectCompareSlot && (
              <span className="inline-flex items-center gap-0.5 ml-0.5">
                {availableSlotKeys.map((k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => onSelectCompareSlot(k)}
                    className={`rounded px-1 py-0 text-[9px] font-semibold border transition ${
                      k === comparedSlotKey
                        ? 'border-amber-400/60 bg-amber-500/20 text-amber-200'
                        : 'border-stone-700 bg-stone-950 text-stone-400 hover:text-stone-200'
                    }`}
                  >
                    {getSlotShortLabel(k)}
                  </button>
                ))}
              </span>
            )}
          </div>
          <div className="text-xs font-medium text-stone-200 leading-snug mt-0.5">{headline}</div>
        </div>
        <span className={`shrink-0 rounded-md border px-2 py-0.5 text-[11px] font-semibold ${badgeClass}`}>
          {badgeText}
        </span>
      </div>

      {/* Stat Deltas */}
      {deltas.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {(compact ? deltas.slice(0, 6) : deltas).map((d) => {
            const isUp = d.sentiment === 'upgrade';
            return (
              <span
                key={d.key}
                className={`inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[11px] font-medium border ${
                  isUp
                    ? 'bg-emerald-500/12 text-emerald-300 border-emerald-500/30'
                    : 'bg-rose-500/12 text-rose-300 border-rose-500/30'
                }`}
              >
                {isUp ? (
                  <ArrowUpRight className="w-3 h-3" />
                ) : (
                  <ArrowDownRight className="w-3 h-3" />
                )}
                {d.delta > 0 ? '+' : ''}
                {d.delta}
                {d.unit ?? ''} {d.label}
                {d.deltaPct !== undefined && ` (${d.deltaPct > 0 ? '+' : ''}${d.deltaPct}%)`}
                {d.core && (
                  <span
                    className="ml-1 rounded-sm bg-amber-400/15 px-1 text-[9px] font-semibold uppercase tracking-wide text-amber-200/90"
                    title={`A large part of what this slot gives ${comparison.candidate.profileName}`}
                  >
                    core
                  </span>
                )}
              </span>
            );
          })}
        </div>
      )}

      {/* Highlights */}
      {!compact && highlights.length > 0 && (
        <div className="space-y-0.5">
          {highlights.map((h, i) => (
            <div key={i} className="flex items-center gap-1.5 text-[11px] text-emerald-300/90">
              <Sparkles className="w-3 h-3 shrink-0" />
              <span>{h}</span>
            </div>
          ))}
        </div>
      )}

      {/* Warnings */}
      {warnings.length > 0 && (
        <div className="space-y-1 pt-0.5">
          {warnings.map((w, i) => (
            <div
              key={i}
              className="flex items-start gap-1.5 rounded bg-orange-500/10 border border-orange-500/30 px-2 py-1 text-[11px] text-orange-200"
            >
              <AlertTriangle className="w-3.5 h-3.5 text-orange-400 shrink-0 mt-0.5" />
              <span>{w}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
