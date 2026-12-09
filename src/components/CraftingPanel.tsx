import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Hammer,
  Lock,
  Pin,
  RotateCcw,
  Sparkles,
  TrendingDown,
  TrendingUp,
  X,
  XCircle,
} from 'lucide-react';
import {
  CraftActionSuggestion,
  CraftPlan,
  CraftStatus,
  CraftStepSnapshot,
  CurrencyCostTier,
  StepRollOutcome,
} from '../engine/crafting';
import { ComparisonResult, ItemEvaluation } from '../types/item';

const STATUS_STYLES: Record<
  CraftStatus,
  { box: string; badge: string; icon: React.ReactNode }
> = {
  keep_going: {
    box: 'border-violet-400/50 bg-violet-950/35 text-violet-100',
    badge: 'bg-violet-500/25 text-violet-200 border-violet-400/50',
    icon: <Sparkles className="w-4 h-4 text-violet-300 shrink-0 mt-0.5" />,
  },
  finish_and_equip: {
    box: 'border-emerald-400/50 bg-emerald-950/35 text-emerald-100',
    badge: 'bg-emerald-500/25 text-emerald-200 border-emerald-400/50',
    icon: <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0 mt-0.5" />,
  },
  caution: {
    box: 'border-orange-400/50 bg-orange-950/35 text-orange-100',
    badge: 'bg-orange-500/25 text-orange-200 border-orange-400/50',
    icon: <AlertTriangle className="w-4 h-4 text-orange-300 shrink-0 mt-0.5" />,
  },
  stop_abandon: {
    box: 'border-rose-400/50 bg-rose-950/35 text-rose-100',
    badge: 'bg-rose-500/25 text-rose-200 border-rose-400/50',
    icon: <XCircle className="w-4 h-4 text-rose-300 shrink-0 mt-0.5" />,
  },
  locked: {
    box: 'border-stone-600/60 bg-stone-900/80 text-stone-200',
    badge: 'bg-stone-700/60 text-stone-200 border-stone-500/50',
    icon: <Lock className="w-4 h-4 text-stone-400 shrink-0 mt-0.5" />,
  },
};

const COST_BADGE: Record<CurrencyCostTier, { label: string; cls: string }> = {
  free: { label: 'Free', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' },
  cheap: { label: 'Cheap', cls: 'bg-sky-500/15 text-sky-300 border-sky-500/30' },
  moderate: { label: 'Moderate', cls: 'bg-amber-500/15 text-amber-300 border-amber-500/30' },
  expensive: { label: 'Expensive', cls: 'bg-orange-500/15 text-orange-300 border-orange-500/35' },
  risky: { label: 'Risky', cls: 'bg-rose-500/15 text-rose-300 border-rose-500/35' },
};

const ROLE_BADGE: Record<CraftActionSuggestion['role'], { label: string; cls: string }> = {
  recommended: { label: 'Best Next', cls: 'bg-violet-500/25 text-violet-200 border-violet-400/40' },
  fallback: { label: 'Fallback', cls: 'bg-stone-800 text-stone-200 border-stone-600/70' },
  optional: { label: 'Optional', cls: 'bg-stone-900 text-stone-400 border-stone-700/70' },
};

const OUTCOME_BADGE: Record<StepRollOutcome, { label: string; cls: string }> = {
  initial: { label: 'Base', cls: 'bg-stone-800 text-stone-300 border-stone-700' },
  jackpot: { label: 'Big Hit', cls: 'bg-emerald-500/20 text-emerald-300 border-emerald-400/40' },
  solid: { label: 'Solid', cls: 'bg-teal-500/20 text-teal-300 border-teal-400/40' },
  meh: { label: 'Modest', cls: 'bg-amber-500/15 text-amber-300 border-amber-500/35' },
  dead_roll: { label: 'Whiff', cls: 'bg-rose-500/20 text-rose-300 border-rose-400/40' },
  regression: { label: 'Dropped', cls: 'bg-rose-600/25 text-rose-200 border-rose-400/50' },
};

interface CraftingPanelProps {
  steps: CraftStepSnapshot[];
  plan: CraftPlan | null;
  comparison?: ComparisonResult | null;
  currentEvaluation?: ItemEvaluation | null;
  onUseCurrentItem?: () => void;
  onResetCraft: () => void;
  onStopCraft: () => void;
  onPinCraftedItem?: () => void;
  compact?: boolean;
}

export const CraftingPanel: React.FC<CraftingPanelProps> = ({
  steps,
  plan,
  comparison,
  currentEvaluation,
  onUseCurrentItem,
  onResetCraft,
  onStopCraft,
  onPinCraftedItem,
  compact = false,
}) => {
  const latest = steps.length > 0 ? steps[steps.length - 1] : null;
  const first = steps.length > 0 ? steps[0] : null;
  const totalGain = latest && first ? latest.evaluation.score - first.evaluation.score : 0;

  return (
    <div className="rounded-lg border border-violet-400/50 bg-violet-950/25 p-2.5 space-y-2.5 shadow-[0_0_20px_rgba(139,92,246,0.12)]">
      {/* Header Bar */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <Hammer className="w-3.5 h-3.5 text-violet-300 shrink-0" />
          <span className="text-xs font-bold text-violet-200 truncate">
            Crafting Mode Active
          </span>
          {latest && (
            <span className="rounded bg-violet-500/20 border border-violet-400/35 px-1.5 py-0 text-[10px] font-semibold text-violet-200 shrink-0">
              Step {latest.stepNumber}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {latest && (
            <button
              type="button"
              onClick={onResetCraft}
              title="Start a new craft base"
              className="inline-flex items-center gap-1 rounded bg-stone-900/90 hover:bg-stone-800 border border-stone-700 px-1.5 py-0.5 text-[10px] font-medium text-stone-300 transition"
            >
              <RotateCcw className="w-2.5 h-2.5" />
              New Base
            </button>
          )}
          <button
            type="button"
            onClick={onStopCraft}
            className="inline-flex items-center gap-1 rounded bg-violet-500/25 hover:bg-violet-500/35 border border-violet-400/40 px-2 py-0.5 text-[11px] font-semibold text-violet-100 transition"
          >
            <X className="w-3 h-3" />
            Done
          </button>
        </div>
      </div>

      {/* Empty State: Waiting for first Ctrl+C */}
      {!latest || !plan ? (
        <div className="space-y-2 py-1">
          <p className="text-[11px] text-violet-100/85 leading-snug">
            Hover over the item you want to craft in PoE 2 and press{' '}
            <kbd className="rounded bg-stone-900 px-1 py-0.5 font-mono text-[10px] text-amber-300">
              Ctrl+C
            </kbd>{' '}
            (or{' '}
            <kbd className="rounded bg-stone-900 px-1 py-0.5 font-mono text-[10px] text-amber-300">
              Ctrl+Alt+C
            </kbd>{' '}
            for exact prefix/suffix slots). After each orb or rune, press{' '}
            <kbd className="rounded bg-stone-900 px-1 py-0.5 font-mono text-[10px] text-amber-300">
              Ctrl+C
            </kbd>{' '}
            again to track progress, and click{' '}
            <span className="font-semibold text-violet-200">Done</span> when finished.
          </p>

          {currentEvaluation && onUseCurrentItem && (
            <button
              type="button"
              onClick={onUseCurrentItem}
              className="inline-flex items-center gap-1.5 rounded-md border border-violet-400/50 bg-violet-500/20 hover:bg-violet-500/30 px-2.5 py-1 text-[11px] font-semibold text-violet-100 transition"
            >
              <Hammer className="w-3 h-3" />
              Start Crafting: {currentEvaluation.item.name}
            </button>
          )}
        </div>
      ) : (
        <>
          {/* Current Craft Decision Box */}
          {(() => {
            const st = STATUS_STYLES[plan.status];
            return (
              <div className={`rounded-md border px-2.5 py-2 space-y-1.5 ${st.box}`}>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2 min-w-0">
                    {st.icon}
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className={`rounded border px-1.5 py-0 text-[10px] font-bold ${st.badge}`}>
                          {plan.statusLabel}
                        </span>
                        <span className="text-[11px] font-semibold text-stone-100 truncate">
                          {latest.item.name}
                        </span>
                      </div>
                      <div className="text-xs font-semibold mt-1 leading-snug">
                        {plan.headline}
                      </div>
                      <p className="text-[11px] opacity-85 leading-snug mt-0.5">
                        {plan.reasoning}
                      </p>
                    </div>
                  </div>
                </div>

                {/* Live summary strip: Grade, Net Gain, Open Affixes, Equipped Check */}
                <div className="flex flex-wrap items-center gap-1.5 pt-0.5 text-[10px]">
                  <span className="rounded bg-stone-950/70 border border-stone-700/80 px-1.5 py-0.5 font-semibold text-stone-100">
                    Grade {latest.evaluation.grade} · {latest.evaluation.score}/100
                  </span>
                  {steps.length > 1 && (
                    <span
                      className={`inline-flex items-center gap-0.5 rounded border px-1.5 py-0.5 font-semibold ${
                        totalGain > 0
                          ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                          : totalGain < 0
                            ? 'bg-rose-500/15 text-rose-300 border-rose-500/35'
                            : 'bg-stone-900 text-stone-400 border-stone-700'
                      }`}
                    >
                      {totalGain >= 0 ? (
                        <TrendingUp className="w-2.5 h-2.5" />
                      ) : (
                        <TrendingDown className="w-2.5 h-2.5" />
                      )}
                      Net {totalGain >= 0 ? `+${totalGain}` : totalGain} pts
                    </span>
                  )}
                  {!latest.item.corrupted &&
                    latest.item.rarity !== 'Unique' &&
                    latest.evaluation.stats.estimatedOpenAffixes > 0 && (
                      <span className="rounded bg-stone-950/70 border border-stone-700/80 px-1.5 py-0.5 text-stone-300">
                        Open:{' '}
                        {latest.evaluation.stats.openPrefixes !== null &&
                        latest.evaluation.stats.openSuffixes !== null
                          ? `${latest.evaluation.stats.openPrefixes}P / ${latest.evaluation.stats.openSuffixes}S`
                          : `~${latest.evaluation.stats.estimatedOpenAffixes}`}
                      </span>
                    )}
                  {comparison && (
                    <span
                      className={`rounded border px-1.5 py-0.5 font-medium ${
                        comparison.verdict === 'Strong Upgrade' || comparison.verdict === 'Upgrade'
                          ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/40'
                          : 'bg-stone-950/70 text-stone-300 border-stone-700/80'
                      }`}
                    >
                      vs Equipped: {comparison.verdict} (
                      {comparison.scoreDelta >= 0
                        ? `+${comparison.scoreDelta}`
                        : comparison.scoreDelta}
                      )
                    </span>
                  )}
                </div>

                {/* Target Stats */}
                {plan.targetStats.length > 0 &&
                  plan.status !== 'stop_abandon' &&
                  plan.status !== 'locked' && (
                    <div className="flex flex-wrap items-center gap-1 pt-0.5 text-[10px]">
                      <span className="text-stone-400">Hoping for:</span>
                      {plan.targetStats.map((t) => (
                        <span
                          key={t}
                          className="rounded bg-stone-950/70 border border-stone-700/70 px-1.5 py-0.5 text-amber-200/90"
                        >
                          {t}
                        </span>
                      ))}
                    </div>
                  )}
              </div>
            );
          })()}

          {/* Suggested Next Steps (Primary + Budget/Fallback Alternatives) */}
          {plan.suggestions.length > 0 && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-violet-300/90">
                <span>Next Step Suggestions</span>
                <span className="text-[10px] font-normal normal-case text-stone-400">
                  Apply in-game, then Ctrl+C again
                </span>
              </div>

              <div className="space-y-1">
                {plan.suggestions.map((s) => {
                  const roleB = ROLE_BADGE[s.role];
                  const costB = COST_BADGE[s.costTier];
                  return (
                    <div
                      key={s.id}
                      className={`rounded-md border px-2 py-1.5 text-xs ${
                        s.role === 'recommended'
                          ? 'border-violet-400/45 bg-stone-950/80'
                          : 'border-stone-800 bg-stone-950/55'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-1">
                        <div className="flex flex-wrap items-center gap-1 min-w-0">
                          <span
                            className={`rounded border px-1 py-0 text-[9px] font-bold uppercase ${roleB.cls}`}
                          >
                            {roleB.label}
                          </span>
                          <span className="font-semibold text-amber-200 text-[11px]">
                            {s.currency}
                          </span>
                        </div>
                        <span
                          className={`rounded border px-1.5 py-0 text-[9px] font-medium ${costB.cls}`}
                        >
                          {costB.label}
                        </span>
                      </div>
                      <div className="text-[11px] font-medium text-stone-200 mt-0.5">
                        {s.label}
                      </div>
                      <p className="text-[10px] text-stone-400 leading-snug mt-0.5">
                        {s.detail}
                      </p>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Craft Progression History */}
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-stone-400">
              <span>Craft Progress ({steps.length} step{steps.length > 1 ? 's' : ''})</span>
              {onPinCraftedItem &&
                (plan.status === 'finish_and_equip' ||
                  (comparison &&
                    (comparison.verdict === 'Strong Upgrade' ||
                      comparison.verdict === 'Upgrade'))) &&
                latest.item.slot !== 'jewel' &&
                latest.item.slot !== 'flask' &&
                latest.item.slot !== 'charm' &&
                latest.item.slot !== 'other' && (
                  <button
                    type="button"
                    onClick={onPinCraftedItem}
                    className="inline-flex items-center gap-1 rounded border border-emerald-500/45 bg-emerald-500/20 hover:bg-emerald-500/30 px-1.5 py-0.5 text-[10px] font-semibold normal-case text-emerald-200 transition"
                  >
                    <Pin className="w-2.5 h-2.5" />
                    Pin Equipped
                  </button>
                )}
            </div>

            <div className="space-y-1 max-h-40 overflow-y-auto pr-0.5">
              {[...steps]
                .reverse()
                .slice(0, compact ? 4 : 10)
                .map((st) => {
                  const ob = OUTCOME_BADGE[st.outcome];
                  return (
                    <div
                      key={st.stepNumber}
                      className="rounded border border-stone-800/90 bg-stone-950/65 px-2 py-1 text-[11px] space-y-0.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="text-[10px] font-bold text-stone-400 shrink-0">
                            #{st.stepNumber}
                          </span>
                          <span
                            className={`rounded border px-1 py-0 text-[9px] font-semibold shrink-0 ${ob.cls}`}
                          >
                            {ob.label}
                          </span>
                          <span className="text-stone-300 truncate">{st.item.rarity}</span>
                        </div>
                        <span className="text-[10px] font-semibold text-stone-200 shrink-0">
                          {st.evaluation.grade} · {st.evaluation.score}
                          {st.stepNumber > 1 && (
                            <span
                              className={
                                st.scoreDelta > 0
                                  ? ' text-emerald-300'
                                  : st.scoreDelta < 0
                                    ? ' text-rose-300'
                                    : ' text-stone-500'
                              }
                            >
                              {' '}
                              ({st.scoreDelta >= 0 ? `+${st.scoreDelta}` : st.scoreDelta})
                            </span>
                          )}
                        </span>
                      </div>

                      {st.stepNumber > 1 && (
                        <div className="text-[10px] text-stone-400 leading-snug">
                          {st.outcomeSummary}
                        </div>
                      )}

                      {st.addedMods.length > 0 && (
                        <div className="space-y-0.5 pt-0.5">
                          {st.addedMods.map((m, idx) => (
                            <div
                              key={idx}
                              className="text-[10px] text-emerald-300/90 truncate"
                              title={m}
                            >
                              + {m}
                            </div>
                          ))}
                        </div>
                      )}

                      {st.removedMods.length > 0 && (
                        <div className="space-y-0.5">
                          {st.removedMods.map((m, idx) => (
                            <div
                              key={idx}
                              className="text-[10px] text-rose-300/85 line-through truncate"
                              title={m}
                            >
                              - {m}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
            </div>
          </div>
        </>
      )}
    </div>
  );
};
