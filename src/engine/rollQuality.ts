import rollRanges from '../data/rollRanges.json';
import { ParsedMod } from '../types/item';

/**
 * Roll quality: where a mod's value sits in its legal range (0 = minimum roll, 1 = maximum).
 * Ranges come from a Ctrl+Alt+C line itself or the offline poe2db table in data/rollRanges.json
 * (provisional for 1.0). A value no range explains counts as mid-roll.
 */

export interface RollRange {
  min: number;
  max: number;
}

export interface RollQuality {
  q: number;
  value?: number;
  /** The range q was measured against; absent when the range is unknown (q = 0.5). */
  range?: RollRange;
}

const NUMBER = String.raw`[-+]?\d+(?:\.\d+)?`;
const RANGE_IN_TEXT = new RegExp(String.raw`\(\s*(${NUMBER})\s*[-—–]\s*(${NUMBER})\s*\)`);

/** The mod's wording with every number or range replaced by `#`: "#% increased melee damage". */
function template(text: string): string {
  return text
    .toLowerCase()
    .replace(new RegExp(RANGE_IN_TEXT.source, 'g'), '#')
    .replace(new RegExp(NUMBER, 'g'), '#')
    .replace(/[-+]#/g, '#')
    .replace(/\s+/g, ' ')
    .trim();
}

function rangeOf(entry: string): RollRange {
  const m = entry.match(RANGE_IN_TEXT);
  if (m) return { min: parseFloat(m[1]), max: parseFloat(m[2]) };
  const n = parseFloat(entry.match(new RegExp(NUMBER))![0]);
  return { min: n, max: n };
}

/** Wording → span over every tier with that wording (charm tiers join into one 16–40% span). */
export type RangeTable = Map<string, RollRange>;

function buildTable(entries: string[]): RangeTable {
  const table: RangeTable = new Map();
  for (const entry of entries) {
    const key = template(entry);
    const r = rangeOf(entry);
    const prev = table.get(key);
    table.set(key, prev ? { min: Math.min(prev.min, r.min), max: Math.max(prev.max, r.max) } : r);
  }
  return table;
}

export const JEWEL_RANGES = buildTable(rollRanges.jewel.affixes);
export const CHARM_RANGES = buildTable(rollRanges.charm.affixes);

/** Two-line jewel affixes (desecrated "Lightless" prefixes), each line with its own range. */
const JEWEL_HYBRIDS = rollRanges.jewel.hybrids.map((pair) =>
  pair.map((line) => ({ key: template(line), range: rangeOf(line) }))
);

/** The range shown on a Ctrl+Alt+C line, e.g. `12(10-15)%`. */
function shownRange(raw: string): RollRange | undefined {
  const m = raw.match(new RegExp(String.raw`\d\s*\(\s*(${NUMBER})\s*[-—–]\s*(${NUMBER})\s*\)`));
  return m ? { min: parseFloat(m[1]), max: parseFloat(m[2]) } : undefined;
}

const fits = (v: number, r: RollRange) => v >= r.min && v <= r.max;

/**
 * Jewel mods have one tier, so a range the copy shows is the mod's own and wins over the table
 * (`known` is a hybrid line's range). Charm ranges span every tier (`useShown: false`): the range
 * a copy shows is one tier's, and a wording the table doesn't know is not a roll.
 */
export function rollQuality(
  mod: ParsedMod,
  table: RangeTable,
  { known, useShown = true }: { known?: RollRange; useShown?: boolean } = {}
): RollQuality {
  const value = mod.values[0];
  if (value === undefined) return { q: 0.5 };
  const candidates = [useShown ? shownRange(mod.raw) : undefined, known ?? table.get(template(mod.text))];
  const range = candidates.find((r) => r && fits(value, r));
  if (!range) return { q: 0.5, value };
  return { q: range.max === range.min ? 1 : (value - range.min) / (range.max - range.min), value, range };
}

/** Points multiplier for a build-relevant line: 0.65 at a minimum roll, 1.0 at a maximum. */
export function rollFactor(q: number): number {
  return 0.65 + 0.35 * q;
}

export function describeRoll(r: RollQuality): string {
  if (!r.range) return ' · roll range unknown, counted as mid-roll';
  if (r.range.min === r.range.max) return '';
  return ` · rolled ${r.value} of ${r.range.min}–${r.range.max}`;
}

export interface JewelAffix {
  lines: { mod: ParsedMod; range?: RollRange }[];
}

function matchHybrid(a: ParsedMod, b: ParsedMod): [RollRange, RollRange] | undefined {
  const [ka, kb] = [template(a.text), template(b.text)];
  for (const [x, y] of JEWEL_HYBRIDS) {
    if (ka === x.key && kb === y.key) return [x.range, y.range];
    if (ka === y.key && kb === x.key) return [y.range, x.range];
  }
  return undefined;
}

/**
 * Groups jewel lines into affixes so a two-line hybrid counts once. A Ctrl+Alt+C copy groups
 * lines by their headers. A plain Ctrl+C has none, so two lines are joined when they are the two
 * halves of a known hybrid, their values fit its ranges, and either both are marked desecrated
 * or one of them fits no single-line range (a 6% Armour line can only be a hybrid half).
 */
export function groupJewelAffixes(mods: ParsedMod[], advanced: boolean): JewelAffix[] {
  if (advanced) {
    const byGroup = new Map<number, ParsedMod[]>();
    mods.forEach((m, i) => {
      const key = m.groupId ?? -1 - i;
      byGroup.set(key, [...(byGroup.get(key) ?? []), m]);
    });
    return [...byGroup.values()].map((g) => {
      const hybrid = g.length === 2 ? matchHybrid(g[0], g[1]) : undefined;
      return { lines: g.map((mod, i) => ({ mod, range: hybrid?.[i] })) };
    });
  }

  const single = (m: ParsedMod) => JEWEL_RANGES.get(template(m.text));
  const onlyHybrid = (m: ParsedMod) => !single(m) || !fits(m.values[0], single(m)!);
  const partnerOf = new Map<ParsedMod, ParsedMod>();
  for (const a of mods) {
    if (partnerOf.has(a)) continue;
    const b = mods.find((b) => {
      if (b === a || partnerOf.has(b)) return false;
      const hybrid = matchHybrid(a, b);
      if (!hybrid || !fits(a.values[0], hybrid[0]) || !fits(b.values[0], hybrid[1])) return false;
      return (a.kind === 'desecrated' && b.kind === 'desecrated') || onlyHybrid(a) || onlyHybrid(b);
    });
    if (b) partnerOf.set(a, b).set(b, a);
  }

  const affixes: JewelAffix[] = [];
  const done = new Set<ParsedMod>();
  for (const a of mods) {
    if (done.has(a)) continue;
    const b = partnerOf.get(a);
    if (b) {
      const [ra, rb] = matchHybrid(a, b)!;
      affixes.push({ lines: [{ mod: a, range: ra }, { mod: b, range: rb }] });
      done.add(b);
    } else {
      affixes.push({ lines: [{ mod: a }] });
    }
    done.add(a);
  }
  return affixes;
}
