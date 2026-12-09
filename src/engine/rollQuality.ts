import rollRanges from '../data/rollRanges.json';
import { ParsedMod } from '../types/item';

/**
 * Roll quality: where a mod's value sits in its legal range (0 = minimum roll, 1 = maximum).
 *
 * Jewels: 1.0 narrowed most jewel ranges and no 1.0 table is published yet, so the only trusted
 * range is the one a Ctrl+Alt+C copy shows on the line; without it a line counts as mid-roll.
 * Charms: ranges come from the offline poe2db tier table in data/rollRanges.json (provisional
 * for 1.0), measured across every tier of a wording.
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

/** The mod's wording with every number or range replaced by `#`: "#% increased duration". */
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

/** Wording → span over every tier with that wording (charm Duration tiers join into 16–40%). */
const CHARM_RANGES = new Map<string, RollRange>();
for (const entry of rollRanges.charm.affixes) {
  const key = template(entry);
  const r = rangeOf(entry);
  const prev = CHARM_RANGES.get(key);
  CHARM_RANGES.set(key, prev ? { min: Math.min(prev.min, r.min), max: Math.max(prev.max, r.max) } : r);
}

/** Wordings of two-line jewel affixes (desecrated "Lightless" prefixes). */
const JEWEL_HYBRIDS = rollRanges.jewel.hybrids.map((pair) => pair.map(template));

function measure(value: number | undefined, range: RollRange | undefined): RollQuality {
  if (value === undefined) return { q: 0.5 };
  if (!range || value < range.min || value > range.max) return { q: 0.5, value };
  return { q: range.max === range.min ? 1 : (value - range.min) / (range.max - range.min), value, range };
}

/** A jewel line's roll, against the range a Ctrl+Alt+C copy shows on it (`12(10-15)%`). */
export function jewelRoll(mod: ParsedMod): RollQuality {
  const m = mod.raw.match(new RegExp(String.raw`(${NUMBER})\s*\(\s*(${NUMBER})\s*[-—–]\s*(${NUMBER})\s*\)`));
  if (!m) return { q: 0.5 };
  return measure(parseFloat(m[1]), { min: parseFloat(m[2]), max: parseFloat(m[3]) });
}

/**
 * A charm line's roll across all tiers of its wording. A range the copy shows is one tier's,
 * so it is not used; a wording the table doesn't know has no range.
 */
export function charmRoll(mod: ParsedMod): RollQuality {
  return measure(mod.values[0], CHARM_RANGES.get(template(mod.text)));
}

/** Points multiplier for a build-relevant line: 0.65 at a minimum roll, 1.0 at a maximum. */
export function rollFactor(q: number): number {
  return 0.65 + 0.35 * q;
}

export function describeRoll(r: RollQuality): string {
  if (!r.range) return ' · roll range not shown (copy with Ctrl+Alt+C), counted as mid-roll';
  if (r.range.min === r.range.max) return '';
  return ` · rolled ${r.value} of ${r.range.min}–${r.range.max}`;
}

export interface JewelAffix {
  lines: ParsedMod[];
}

function isHybrid(a: ParsedMod, b: ParsedMod): boolean {
  const [ka, kb] = [template(a.text), template(b.text)];
  return JEWEL_HYBRIDS.some(([x, y]) => (ka === x && kb === y) || (ka === y && kb === x));
}

/**
 * Groups jewel lines into affixes so a two-line hybrid counts once. A Ctrl+Alt+C copy groups
 * lines by their headers. A plain Ctrl+C has none, so two lines are joined only when both are
 * marked desecrated and their wordings are the two halves of a known hybrid.
 */
export function groupJewelAffixes(mods: ParsedMod[], advanced: boolean): JewelAffix[] {
  if (advanced) {
    const byGroup = new Map<number, ParsedMod[]>();
    mods.forEach((m, i) => {
      const key = m.groupId ?? -1 - i;
      byGroup.set(key, [...(byGroup.get(key) ?? []), m]);
    });
    return [...byGroup.values()].map((lines) => ({ lines }));
  }

  const affixes: JewelAffix[] = [];
  const done = new Set<ParsedMod>();
  for (const a of mods) {
    if (done.has(a)) continue;
    done.add(a);
    const b = mods.find(
      (b) => !done.has(b) && a.kind === 'desecrated' && b.kind === 'desecrated' && isHybrid(a, b)
    );
    if (b) done.add(b);
    affixes.push({ lines: b ? [a, b] : [a] });
  }
  return affixes;
}
