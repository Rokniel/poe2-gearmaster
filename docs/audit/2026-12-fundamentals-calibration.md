# Fundamentals & Calibration Audit — Consensus Findings

Date: 2026-12-09 (two days before the 1.0.0 "Conquerors of Wraeclast" launch).
Scope: the offline engine — `parser`, `calculator`, `evaluator`, `comparator`, `slots`,
`crossBuild`, `crafting`, `specialEvaluators`, `uniqueEvaluator` — against PoE 2
leveling and early-endgame play (Acts 1–6, early maps), all classes, weapon families and slots.

## How this was produced

A council of five models, each on the tracks it is best at, then two rounds of cross-critique:

| Member | Tracks | Method |
|---|---|---|
| GPT-6.1 Sol | 1 (parser), 3–4 (mods, compare) | Code tracing + ~60 real pastes through the engine |
| GPT-6.2 Astra | 2 (benchmark curves), 5 (cross-build) | Numeric calibration against base tables and poe2db (asked for explicitly) |
| Gemini 4 Neon | 6 (crafting), patch facts | Web-sourced fact checks (poe2db, patch notes) |
| Fable 5.2 | Player experience, verdict copy | Advice coherence and wording |
| Opus 5.5 | Coordinator | Probes, merge, implementation |

Every claim about engine behaviour was reproduced with a bundled probe before it was accepted.

Game facts were first checked against poe2db, which still served 0.x data, and web-search summaries. After the
review the item-relevant sections of the official 1.0.0 patch notes were read in full (see
[Checked against the official 1.0.0 patch notes](#checked-against-the-official-100-patch-notes)); where they
disagree, the notes win.
Game facts marked *unverified for 1.0* come from 0.x sources and are not quoted in any user-facing string.

## 1. Critical bugs — wrong advice on the core use case

| # | Finding | Effect for the player |
|---|---|---|
| C1 | The level benchmark used the item's **item level**, not the character's level. | An old Lv-10 mace stayed "S" at Lv 70; a weapon with +109% DPS was called a Downgrade. |
| C2 | The attack/caster gate was keyed on the profile's damage style, so profiles rejected their own preferred weapons (Hybrid Caster: Talismans, Quarterstaves, Maces; Trap: Wands; General: every caster weapon). | Usable weapons graded D / "wrong weapon type". |
| C3 | Two-handed vs 1H+offhand ignored the displaced offhand; pinning a bow deleted its quiver; 2H+shield pairs survived depending on scan order. | Swaps that lose a shield's life and resistances read as upgrades. |
| C4 | The comparison verdict ignored its own warnings and counted speculative craft bonuses (+4 per empty socket, +8 magic, +4 open affix) as real stats. | "Strong Upgrade" next to "−30% Movement Speed"; two identical items with different empty sockets differ by 8. |
| C5 | Currency, gems, waystones, tablets, relics and socketables were graded as gear. | "Safe to Vendor" on a Divine Orb. |
| C6 | Unidentified items got D + "Safe to Vendor". | Players vendor unidentified uniques. |
| C7 | Mirrored and Sanctified items were treated as craftable. | Exalt advice on items that cannot be modified. |
| C8 | `+N to Strength and Dexterity` counted the first attribute twice (and its Life). | +20 Str/Dex read as 40 Str / +40 Life. |
| C9 | `50% Surpassing chance to fire an additional Arrow` read as 50 arrows; `2 additional Arrows` read as 1; arrow mods on quivers unscored. | Bows with a tiny chance graded as multi-arrow. |
| C10 | `Minions have …` and `Allies in your Presence …` resistances/speed counted as the player's; `Elemental Damage with Attacks` boosted spell casters. | False resistance and speed praise on sceptres and minion gear. |
| C11 | Skill-level restrictions were lost: `+Fire Spell Skills` counted for Chaos DoT, Fire + Cold levels stacked; `+Attack Skills` was worth 0. | Wrong "+levels" headlines. |
| C12 | Local weapon attack speed and crit were credited twice (displayed DPS + bonus); local block re-added to displayed block. | Martial weapons over-graded. |
| C13 | Socket occupancy of merged rune lines was guessed. | Phantom "empty socket" craft advice. |
| C14 | Affix headroom was distorted by `Grants Skill:`, typed quality, charm slots, `Split`, unknown `{ }` headers, `(desecrated)` and hybrid affixes counted as two. | "Open prefix — Exalt" on full items. |
| C15 | Crafting Mode recommended Essences on Normal items (since 0.3 they only upgrade Magic→Rare; Perfect Essences replace a mod on a Rare) and mapped Essences wrongly (Haste ≠ movement speed; Flames/Ice/Electricity are weapon damage). | Currency spent on impossible actions. |
| C16 | Crafting thresholds burned currency: 0-MS boots → "Exalt Worthy", beating equipped overrode every stop, unconditional early Augment, neutral ES/elemental slams counted as dead rolls. | Exalts thrown at dead bases. |
| C17 | Traps are two-handed and have `Throw Time:` / `Detonation Type:` lines (no APS); they were 1H and the lines leaked into mods. | Trap bases scored as 0-DPS one-handers. |
| C18 | Jewel, flask and charm evaluators ignored `(unmet)` requirements. | No warning on unusable items. |
| C19 | Corrupted items: comparator still said "Regal it"; copy said runes were impossible. | Contradictory advice. |
| C20 | Unique data: `Agnar` never matched, Oaksworn Spirit, Windripper (PoE 1 text), Enfolding Dawn drawback; curated uniques leaked incompatibility text. | Wrong unique verdicts. |
| C21 | `Requires:` with `(augmented)` dropped values; separators with trailing spaces merged every section. | Requirements 0, whole item unparsed. |
| C22 | 1.0 splits shields into `Tower Shields`, `Crest Shields`, `Targes` (+ `Bucklers`). Only `Shields` was known. | Every 1.0 shield paste was "not gear". |

## 2. Calibration mismatches

| # | Finding | Resolution |
|---|---|---|
| K1 | One DPS curve ×1.38 for every 2H; no per-family anchors. | Piecewise-linear anchors per family at Lv 1/10/25/40/55/70/80 (1H, dagger, 2H melee, quarterstaff, bow, crossbow burst). 64 points at reference, cap 82. |
| K2 | Caster/minion weapons ignored profile weights; staff levels divided by 4 from Act 1; ally damage unscored; 1.0 "more" spell-damage prefixes unparsed. | Weights applied (normalised); level-aware references (34/24/12 points for damage/levels/cast); "more" kept as its own provisional term, not ×1.5 of increased. |
| K3 | Body/belt/focus graded C–D for good items; boots doctrine inconsistent. | Life and single-resistance budgets per level (H 15/24/48/75/105/130/145, E 8/10/18/23/28/33/38); boots movement points 0/14/18/22/40/52 at 0/10/15/20/25/30%; 0-MS boots capped at 67 (B). |
| K4 | Quivers: two useful lines → D; full quiver → S. | Flat and bow-damage references per level, expected-arrow term counted once. |
| K5 | Keep for Trade/Alts missed signature items (+2 Minion sceptre, 25%+ MS boots, +3 Melee mace) and suggested alt "upgrades" worse than what the alt wears. | Archetype scan at the item's natural level (bar 70 and +18 over the current build) instead of per-item signature rules; alt upgrade compares against the alt's equipped item at one level and needs as-is ≥58 and delta ≥5. |
| K6 | Top-tier mana flasks flagged outdated. | Recovery compared against the best base available at the level. |
| K7 | Jewels keyword-only: three minimum rolls scored 81/A + Keep. | Craft bonuses removed (scored as-is; craft upside shows only in advice); generic jewel Keep suppressed unless 4 explicits and 3 matching; charm role bases −8 and unrecognised text 0. Roll quality: build-relevant jewel lines score ×(0.65 + 0.35q), q = the roll's place in the range a Ctrl+Alt+C copy shows; a plain copy counts as mid-roll, because 1.0 narrowed most jewel ranges and no 1.0 table is published yet; two-line affixes count once; charm duration, charge and recovery affixes scale the same way over all their poe2db tiers (`src/data/rollRanges.json`, provisional for 1.0). |
| K8 | Movement speed, chaos resistance and mana weights shown to users but unused. | Wired. |
| K9 | Verdict, callouts and craft plan disagreed ("Mostly Filler" + "huge multiplier"; C + "Exalt Worthy"). | One as-is score drives the grade; the craft plan never sits above the grade. |
| K10 | Crossbow reload ignored. | **Deferred** — scored as burst DPS and labelled so. |
| K11 | Ascendancy twists: Smith of Kitava fire multiplier; Invoker Spirit; Disciple of Varashta (Staff + Focus); Ritualist third ring. | Smith Fire Res ×2 (Coal Stoker grants Cold and Lightning at 50%, poe2db); Invoker ignores Spirit on gear ("Cannot gain Spirit from Equipment"); Varashta keeps a focus beside a staff when pinning; Ritualist and finer ascendancy slots deferred. |
| K12 | Ascendancy spelling; Master at Arms availability at launch disputed. | The 1.0.0 patch notes settle both: Duelist launches with "The Knight" and "The Master at Arms", and the Mercenary ascendancy is spelled "Witch Hunter". Names follow the notes; saved characters, custom profiles and overrides using `Witchhunter` (poe2db's 0.x spelling) or `Master-at-Arms` are migrated. |
| K13 | Found by the golden suite: strong foci graded C (spell damage on the amulet scale, no Life to roll); staff skill-level points saturated at +4. | Foci measured against the one-hand caster reference with a smaller budget; staff level cap 48. |

## 3. Missing high-value mods

| # | Mod | Resolution |
|---|---|---|
| M1 | Intelligence → +2 Mana; Dexterity → Accuracy | Int→Mana added. Dex→Accuracy constant conflicts between sources (5, 6, 8): not scored. |
| M2 | Minion/ally damage, life, speed | Routed to minion fields; scored for minion profiles. |
| M3 | Contribution labels: local flat elemental/chaos, `increased Chaos Damage`, ES/armour/evasion, mana, negative (`reduced`, `-x%`) mods | Labelled correctly. |
| M4 | Chain/pierce/fork, AoE, stun and ailment buildup, armour break, charm slots, flat spell damage | Small capped utility terms where build-relevant; others labelled only. |

## 4. Nice-to-haves

Verdict copy rewritten (no "Secret Magic Leveling Gem!", "Crusher DPS", "+3 +Skill Levels", "slam", "whiff");
decimal values in mods; verdicts name every unmet requirement ("Needs Lv.42, 79 Dex"); README note that
only English clients are supported; patch metadata corrected (reworked-unique count, Essence rules,
provisional benchmarks, ascendancy names from the 1.0 notes). Vitest is scoped to `tests/` so agent worktrees
under `.claude/` are not run twice.

## Regression coverage

`tests/golden/` holds 42 real-format pastes (every weapon family, offhand, armour and jewellery slot, flasks,
charms, jewels, uniques, and edge cases from unidentified to fractured/desecrated advanced copies), each pinned
to a reviewed class, slot and grade. `tests/golden.test.ts` also checks invariants over every paste and every
same-slot pair: no grade/keep/orbs/pin on ungraded items; deterministic scores; no Exalt above the grade and no
orbs on locked items; no keep flag beside vendor advice; a swap scores the exact negation of the swap back; no
upgrade verdict beside a major-loss warning.

## Checked against the official 1.0.0 patch notes

Source: [Content Update 1.0.0](https://pathofexile2.com/community/post/683), sections New Class, Player Changes,
Ascendancy Changes, Unique Items and Item Changes. The page renders with JavaScript only, so it was read in a
browser.

Confirmed, no change needed:
- Shields split into Tower Shields, Crest Shields and Targes, all still Shields, with Bucklers: the parser already
  treats all four as armour offhands.
- Staff, wand and focus skill-level mods are prefixes in 1.0 (staff up to +4 to all spells or +5 to one tag;
  wand +3/+4; focus +1). Affix sides are read only from advanced-copy headers, never guessed from mod text, so
  open-affix counts stay correct. The staff level cap (K13) still lets a +5 roll score above +4.
- Caster "increased Spell/element Damage" prefixes become "more" damage with values not yet final: parsed
  separately with a provisional reference (K2).
- Martial weapon crit mods are now local "increased Critical Hit Chance": already counted once, through the
  displayed Critical Hit Chance.
- Two-handed martial weapons deal about 1.3× a one-hander: the 2H DPS anchors already sit at 1.2–1.3× the 1H
  anchors.
- Up to 6 charm slots; belt implicits +1–2 charm slots: belt scoring rewards extra slots and assumes no limit.
- Agnar and Windripper are new 1.0 uniques, as `uniques.json` already says.

Changed:
- Ascendancy names (K12, above).
- Curated uniques reworked in 1.0: Radiant Grief (now grants the Radiance skill, +25–35% Fire Resistance,
  +30–50 Life) and Lifesprig (Life Regeneration after a spell instead of leech on cast); Foxshade and Enfolding
  Dawn values updated.

Jewels (K7): 1.0 narrowed most jewel ranges, so rolls are measured only against the range a Ctrl+Alt+C copy
shows; crit chance, weapon-specific attack speed and weapon-specific crit damage no longer roll on jewels, but
jewels made before 1.0 keep them and are graded as they are.

Not modelled, noted for the retune: new 1.0 tiers for body armour Life (T1 +225–250), amulet Spell Damage
(T1 39–45%), ring elemental damage (T1 35–40%), cast speed on jewellery and caster weapons, quiver mods, and the
reduced 2H added damage (−9%); new crossbow implicits; Invoker's "...and Protect me from Harm" drawback (25%
less Evasion Rating).

## Council disagreements and how they were settled

- **Comparison level.** Astra proposed raising each item to its own requirement; Sol showed two identical
  maces (req 30 / 60) then score 74 vs 33. Settled: both sides of a comparison are evaluated at one level,
  the higher of the two items' benchmark levels, so identical stats compare as equal; an over-level item's
  standalone grade uses its requirement and says "Needs Lv.N".
- **Warning caps.** Fable: label a capped verdict "Trade-off" and name the loss; never turn a Downgrade into
  a Sidegrade (Sol); a displaced offhand always nets out of the deltas and caps only when it grades B or better.
- **Staff and focus grades.** Neon objected to leaving a +5-levels staff at 55/B and showed a focus fix limited
  to the reference scale would not move it out of C; the K13 changes follow its suggestions.
- **Unverified 1.0 numbers.** Neon and Fable: keep provisional constants internal, never quote them in copy;
  retune once 1.0 tables land.

## Deferred (tracked follow-ups)

Crossbow reload/bolt model (K10); an offline 1.0 jewel range table for plain copies and a re-check of the charm tiers (K7) once poe2db publishes 1.0 data; Ritualist third ring and other
ascendancy slot models (K11); Dex→Accuracy once a 1.0 value is confirmed (M1); per-tier rune tables for 1.0 (C13);
retune DPS anchors, life/resistance budgets and flask base tiers from 1.0 tables once published (all calibrated on
0.x data); re-check the caster "more damage" prefix values and the new staff/wand/focus suffixes once GGG
publishes them (the 1.0 notes say both are not final).
