import React from 'react';
import {
  AlertTriangle,
  Coins,
  ExternalLink,
  Flame,
  Hammer,
  Shield,
  Sparkles,
  Swords,
  Users,
  CheckCircle2,
  XCircle,
} from 'lucide-react';
import { CalloutSeverity, Grade, ItemEvaluation, ItemRarity } from '../types/item';
import { openReferenceUrl } from '../lib/bridge';

const GRADE_STYLES: Record<Grade, string> = {
  S: 'bg-amber-500/20 text-amber-300 border-amber-400/60 shadow-[0_0_16px_rgba(245,158,11,0.25)]',
  A: 'bg-emerald-500/20 text-emerald-300 border-emerald-400/50',
  B: 'bg-sky-500/20 text-sky-300 border-sky-400/50',
  C: 'bg-stone-700/60 text-stone-300 border-stone-500/50',
  D: 'bg-rose-950/60 text-rose-300 border-rose-500/40',
  '—': 'bg-stone-800/60 text-stone-400 border-stone-600/50',
};

const RARITY_TEXT: Record<ItemRarity, string> = {
  Normal: 'text-stone-200',
  Magic: 'text-sky-400',
  Rare: 'text-amber-300',
  Unique: 'text-orange-400',
  Currency: 'text-yellow-200',
  Gem: 'text-teal-300',
  Unknown: 'text-stone-300',
};

const CALLOUT_STYLE: Record<CalloutSeverity, { box: string; icon: React.ReactNode }> = {
  gem: {
    box: 'bg-amber-500/12 border-amber-400/40 text-amber-200',
    icon: <Sparkles className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />,
  },
  good: {
    box: 'bg-emerald-500/10 border-emerald-500/35 text-emerald-200',
    icon: <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />,
  },
  craft: {
    box: 'bg-violet-500/12 border-violet-400/40 text-violet-200',
    icon: <Hammer className="w-3.5 h-3.5 text-violet-400 shrink-0 mt-0.5" />,
  },
  warning: {
    box: 'bg-orange-500/12 border-orange-400/35 text-orange-200',
    icon: <AlertTriangle className="w-3.5 h-3.5 text-orange-400 shrink-0 mt-0.5" />,
  },
  trap: {
    box: 'bg-rose-500/12 border-rose-400/40 text-rose-200',
    icon: <XCircle className="w-3.5 h-3.5 text-rose-400 shrink-0 mt-0.5" />,
  },
};

interface EvalCardProps {
  evaluation: ItemEvaluation;
  compact?: boolean;
}

export const EvalCard: React.FC<EvalCardProps> = ({ evaluation, compact = false }) => {
  const {
    item,
    stats,
    score,
    grade,
    verdict,
    levelBenchmarkLabel,
    callouts,
    modContributions,
    craftingAdvice,
    keepForOthers,
  } = evaluation;
  const unreadLines = modContributions.filter((m) => m.unread).map((m) => m.text);

  const lookupTerm = item.rarity === 'Unique' ? item.name : item.baseType;
  const wikiUrl = `https://www.poe2wiki.net/wiki/${encodeURIComponent(lookupTerm.replace(/\s+/g, '_'))}`;
  const poe2dbUrl = `https://poe2db.tw/us/search?q=${encodeURIComponent(lookupTerm)}`;

  return (
    <div className="space-y-3">
      {/* Item Header + Grade Badge */}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-[11px] uppercase tracking-wider text-stone-400">
            <span>{item.itemClass}</span>
            <span>•</span>
            <span>iLvl {item.itemLevel}</span>
            {item.requirements.level > 1 && (
              <>
                <span>•</span>
                <span>Req Lv.{item.requirements.level}</span>
              </>
            )}
            {item.sockets > 0 && (
              <>
                <span>•</span>
                <span className="text-amber-300/90">{item.sockets} Socket{item.sockets > 1 ? 's' : ''}</span>
              </>
            )}
          </div>
          <h2 className={`font-semibold truncate ${compact ? 'text-sm' : 'text-base'} ${RARITY_TEXT[item.rarity]}`}>
            {item.name}
          </h2>
          {item.baseType !== item.name && (
            <div className="text-xs text-stone-400 truncate">{item.baseType}</div>
          )}
        </div>

        <div
          className={`flex flex-col items-center justify-center rounded-lg border px-2.5 py-1 shrink-0 ${GRADE_STYLES[grade]}`}
        >
          <span className="text-lg font-bold leading-none">{grade}</span>
          <span className="text-[10px] font-medium opacity-85">{score}/100</span>
        </div>
      </div>

      {/* Verdict bar */}
      <div className="rounded-lg bg-stone-900/90 border border-stone-800 px-3 py-2 flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="text-xs font-semibold text-stone-100">{verdict}</div>
          <div className="text-[11px] text-stone-400 mt-0.5">{levelBenchmarkLabel}</div>
        </div>
        {(item.rarity === 'Unique' || !compact) && (
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => openReferenceUrl(wikiUrl).catch(() => {})}
              title={`Open ${lookupTerm} on PoE2 Wiki`}
              className="inline-flex items-center gap-0.5 rounded border border-stone-700 bg-stone-950 hover:border-amber-400/50 hover:text-amber-200 px-1.5 py-0.5 text-[10px] text-stone-300 transition"
            >
              Wiki
              <ExternalLink className="w-2.5 h-2.5" />
            </button>
            <button
              type="button"
              onClick={() => openReferenceUrl(poe2dbUrl).catch(() => {})}
              title={`Search ${lookupTerm} on PoE2DB`}
              className="inline-flex items-center gap-0.5 rounded border border-stone-700 bg-stone-950 hover:border-sky-400/50 hover:text-sky-200 px-1.5 py-0.5 text-[10px] text-stone-300 transition"
            >
              DB
              <ExternalLink className="w-2.5 h-2.5" />
            </button>
          </div>
        )}
      </div>

      {/* Keep for Trade / Alts Highlight Banner */}
      {keepForOthers && (
        <div className="rounded-lg border border-cyan-400/50 bg-cyan-950/35 px-3 py-2 space-y-1.5 shadow-[0_0_18px_rgba(34,211,238,0.12)]">
          <div className="flex items-start gap-2">
            {keepForOthers.kind === 'alt_upgrade' ? (
              <Users className="w-4 h-4 text-cyan-300 shrink-0 mt-0.5" />
            ) : (
              <Coins className="w-4 h-4 text-cyan-300 shrink-0 mt-0.5" />
            )}
            <div className="min-w-0 flex-1">
              <div className="text-xs font-bold text-cyan-200 leading-snug">
                {keepForOthers.headline}
              </div>
              <p className="text-[11px] text-cyan-100/85 leading-snug mt-0.5">
                {keepForOthers.detail}
              </p>
            </div>
          </div>

          {(keepForOthers.altMatches.length > 0 || keepForOthers.archetypeMatches.length > 0) && (
            <div className="flex flex-wrap gap-1 pl-6">
              {keepForOthers.altMatches.map((alt) => (
                <span
                  key={alt.characterId}
                  className="rounded border border-cyan-400/40 bg-cyan-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-cyan-100"
                >
                  Alt: {alt.characterName} ({alt.grade} · {alt.score})
                  {alt.upgradeDelta !== undefined && alt.upgradeDelta > 0
                    ? ` +${alt.upgradeDelta}`
                    : ''}
                </span>
              ))}
              {keepForOthers.archetypeMatches.map((m) => (
                <span
                  key={m.profileId}
                  className="rounded border border-stone-700 bg-stone-900/85 px-1.5 py-0.5 text-[10px] font-medium text-cyan-200/90"
                >
                  {m.grade} · {m.score} {m.profileName}
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Key Derived Metrics Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
        {item.isWeapon && !item.isCasterWeapon && stats.totalDps > 0 && (
          <MetricChip
            icon={<Swords className="w-3.5 h-3.5 text-amber-400" />}
            label="Weapon DPS"
            value={`${stats.totalDps}`}
            sub={`${stats.pDps}p / ${stats.eDps}e`}
          />
        )}
        {stats.flatAddedAttackDmg > 0 && !item.isWeapon && (
          <MetricChip
            icon={<Swords className="w-3.5 h-3.5 text-amber-400" />}
            label="Flat Attack Dmg"
            value={`+${stats.flatAddedAttackDmg}`}
            sub="avg dmg/hit"
          />
        )}
        {stats.bowAndProjDamagePct > 0 && (
          <MetricChip label="Bow / Proj %" value={`+${Math.round(stats.bowAndProjDamagePct)}%`} />
        )}
        {stats.blockChance > 0 && (
          <MetricChip label="Block Chance" value={`${Math.round(stats.blockChance)}%`} />
        )}
        {(evaluation.relevantSkillLevels ?? stats.plusSkillLevels) > 0 && (
          <MetricChip
            icon={<Sparkles className="w-3.5 h-3.5 text-amber-300" />}
            label="+Skill Levels"
            value={`+${evaluation.relevantSkillLevels ?? stats.plusSkillLevels}`}
          />
        )}
        {stats.totalLife > 0 && (
          <MetricChip
            icon={<Flame className="w-3.5 h-3.5 text-rose-400" />}
            label="Effective Life"
            value={`+${stats.totalLife}`}
            sub={stats.strength > 0 ? `${stats.flatLife} + ${stats.strength} Str` : undefined}
          />
        )}
        {stats.totalElementalRes > 0 && (
          <MetricChip
            icon={<Shield className="w-3.5 h-3.5 text-sky-400" />}
            label="Ele Res"
            value={`${stats.totalElementalRes}%`}
            sub={`F:${stats.fireRes} C:${stats.coldRes} L:${stats.lightningRes}`}
          />
        )}
        {stats.movementSpeed > 0 && (
          <MetricChip label="Move Speed" value={`+${stats.movementSpeed}%`} />
        )}
        {stats.flatSpirit > 0 && (
          <MetricChip label="Spirit" value={`+${stats.flatSpirit}`} />
        )}
        {stats.totalDefense > 0 && item.isArmour && (
          <MetricChip
            label="Base Def"
            value={`${stats.totalDefense}`}
            sub={[
              item.properties.armour ? `AR ${item.properties.armour}` : '',
              item.properties.evasion ? `EV ${item.properties.evasion}` : '',
              item.properties.energyShield ? `ES ${item.properties.energyShield}` : '',
            ]
              .filter(Boolean)
              .join(' / ')}
          />
        )}
        {stats.castSpeedPct > 0 && (
          <MetricChip label="Cast Speed" value={`+${stats.castSpeedPct}%`} />
        )}
        {stats.spellDamagePct > 0 && (
          <MetricChip label="Spell Dmg" value={`+${Math.round(stats.spellDamagePct)}%`} />
        )}
        {stats.minionDamagePct > 0 && (
          <MetricChip label="Minion Dmg" value={`+${stats.minionDamagePct}%`} />
        )}
        {item.properties.recoveryAmount && item.properties.recoveryAmount > 0 && (
          <MetricChip
            label={`Recovers ${item.properties.recoveryResource ?? 'Life'}`}
            value={`${item.properties.recoveryAmount}`}
            sub={
              item.properties.recoveryDuration
                ? `over ${item.properties.recoveryDuration}s`
                : undefined
            }
          />
        )}
        {item.properties.chargesConsumed && item.properties.chargesMax && (
          <MetricChip
            label="Charges"
            value={`${item.properties.chargesConsumed} / ${item.properties.chargesMax}`}
            sub={`${Math.floor(item.properties.chargesMax / item.properties.chargesConsumed)} uses`}
          />
        )}
        {item.properties.durationSeconds && item.properties.durationSeconds > 0 && (
          <MetricChip label="Duration" value={`${item.properties.durationSeconds}s`} />
        )}
        {stats.estimatedOpenAffixes > 0 && !item.corrupted && item.rarity !== 'Unique' && (
          <MetricChip
            label="Open Affixes"
            value={
              stats.openPrefixes !== null && stats.openSuffixes !== null
                ? `${stats.openPrefixes}P / ${stats.openSuffixes}S`
                : `~${stats.estimatedOpenAffixes}`
            }
          />
        )}
      </div>

      {/* Smart Callouts (Gems / Crafts / Traps) */}
      {callouts.length > 0 && (
        <div className="space-y-1.5">
          {(compact ? callouts.slice(0, 3) : callouts).map((c, idx) => {
            const st = CALLOUT_STYLE[c.severity];
            return (
              <div
                key={idx}
                className={`flex items-start gap-2 rounded-md border px-2.5 py-1.5 text-xs ${st.box}`}
              >
                {st.icon}
                <div>
                  <span className="font-semibold">{c.title}</span>
                  <p className="text-[11px] opacity-85 leading-snug mt-0.5">{c.detail}</p>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Lines no scoring rule reads: after a game patch, usually a wording the app doesn't know yet. */}
      {unreadLines.length > 0 && (
        <p
          className="rounded border border-stone-700/70 bg-stone-900/60 px-2 py-1 text-[10px] leading-snug text-stone-400"
          title={unreadLines.join('\n')}
        >
          {unreadLines.length === 1 ? '1 line' : `${unreadLines.length} lines`} not recognised, so not counted in the
          score{compact ? '' : ': marked below'}. If it's a real stat, please report the item.
        </p>
      )}

      {/* Detailed Mod Impact Breakdown (shown in Companion Mode or full view) */}
      {!compact && modContributions.length > 0 && (
        <div className="rounded-lg border border-stone-800 bg-stone-950/60 p-2.5 space-y-1.5">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-stone-400">
            Modifier Breakdown
          </div>
          <div className="space-y-1">
            {modContributions.map((m, i) => (
              <div
                key={i}
                className="flex items-start justify-between gap-2 text-xs py-0.5 border-b border-stone-800/60 last:border-0"
              >
                <span
                  className={
                    m.unread
                      ? 'text-stone-400 italic'
                      : m.impact === 'high'
                        ? 'text-amber-200 font-medium'
                        : m.impact === 'medium'
                          ? 'text-stone-200'
                          : 'text-stone-500'
                  }
                >
                  {m.text}
                </span>
                <span className="text-[10px] text-stone-400 text-right shrink-0 max-w-[45%]">
                  {m.reason}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Crafting Tips */}
      {!compact && craftingAdvice.length > 0 && (
        <div className="rounded-lg border border-violet-500/30 bg-violet-950/20 p-2.5 space-y-1">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-violet-300">
            <Hammer className="w-3.5 h-3.5" />
            Crafting Potential
          </div>
          {craftingAdvice.map((tip, i) => (
            <p key={i} className="text-xs text-violet-100/90 leading-snug">
              • {tip}
            </p>
          ))}
        </div>
      )}
    </div>
  );
};

const MetricChip: React.FC<{
  icon?: React.ReactNode;
  label: string;
  value: string;
  sub?: string;
}> = ({ icon, label, value, sub }) => (
  <div className="rounded-md bg-stone-900/80 border border-stone-800/90 px-2 py-1.5">
    <div className="flex items-center gap-1 text-[10px] text-stone-400">
      {icon}
      <span className="truncate">{label}</span>
    </div>
    <div className="text-xs font-semibold text-stone-100 mt-0.5">{value}</div>
    {sub && <div className="text-[10px] text-stone-500 truncate">{sub}</div>}
  </div>
);
