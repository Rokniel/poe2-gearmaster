import {
  AffixType,
  DamageRange,
  EquipSlot,
  ItemProperties,
  ItemRarity,
  ItemRequirements,
  ModKind,
  ParsedItem,
  ParsedMod,
} from '../types/item';

const WEAPON_CLASSES = new Set([
  'one hand swords',
  'two hand swords',
  'one hand axes',
  'two hand axes',
  'one hand maces',
  'two hand maces',
  'quarterstaves',
  'quarterstaff',
  'warstaves',
  'bows',
  'crossbows',
  'spears',
  'daggers',
  'claws',
  'flails',
  'wands',
  'staves',
  'sceptres',
  'talismans',
  'traps',
]);

const TWO_HAND_CLASSES = new Set([
  'two hand swords',
  'two hand axes',
  'two hand maces',
  'quarterstaves',
  'quarterstaff',
  'warstaves',
  'bows',
  'crossbows',
  'staves',
  'talismans',
  'traps',
]);

export function isTwoHandedClass(itemClass: string): boolean {
  return TWO_HAND_CLASSES.has(itemClass.trim().toLowerCase());
}

/**
 * Offhand classes (lower case) a two-handed weapon class keeps beside it: a bow keeps its quiver,
 * a Disciple of Varashta staff keeps a focus.
 */
export function offhandsKeptByTwoHand(weaponClass: string, ascendancy?: string): string[] {
  const w = weaponClass.trim().toLowerCase();
  if (w === 'bows') return ['quivers'];
  if (ascendancy === 'Disciple of Varashta' && w === 'staves') return ['foci', 'focuses'];
  return [];
}

const CASTER_WEAPON_CLASSES = new Set(['wands', 'staves', 'sceptres']);

const ARMOUR_CLASSES = new Set(['body armours', 'helmets', 'gloves', 'boots', 'focuses', 'foci']);

/**
 * Shield family: legacy "Shields", the 1.0 split ("Tower Shields", "Crest Shields", "Targes")
 * and "Bucklers" are all armour offhands.
 */
export function isShieldClass(itemClass: string): boolean {
  const c = itemClass.trim().toLowerCase();
  return c.endsWith('shields') || c === 'targes' || c === 'bucklers';
}

const JEWELLERY_CLASSES = new Set(['amulets', 'rings', 'belts']);

export function detectEquipSlot(itemClass: string): EquipSlot {
  const c = itemClass.trim().toLowerCase();
  if (WEAPON_CLASSES.has(c)) return 'weapon';
  if (isShieldClass(c) || c === 'focuses' || c === 'foci' || c === 'quivers') {
    return 'offhand';
  }
  if (c === 'helmets') return 'helmet';
  if (c === 'body armours') return 'body';
  if (c === 'gloves') return 'gloves';
  if (c === 'boots') return 'boots';
  if (c === 'amulets') return 'amulet';
  if (c === 'rings') return 'ring';
  if (c === 'belts') return 'belt';
  if (c === 'charms') return 'charm';
  if (c.includes('flask')) return 'flask';
  if (c.includes('jewel')) return 'jewel';
  return 'other';
}

/**
 * GearMaster grades equipment, jewels, flasks and charms. Currency, gems, waystones,
 * tablets, relics and socketables copy with the same layout but must never get a grade.
 */
function isGradableItem(slot: EquipSlot, isWeapon: boolean, rarity: ItemRarity): boolean {
  if (rarity === 'Currency' || rarity === 'Gem') return false;
  return isWeapon || slot !== 'other';
}

/**
 * Localized equivalents of the English "Item Class:" / "Rarity:" clipboard headers
 * used by official non-English Path of Exile 2 clients. Kept in sync with
 * `OTHER_LANGUAGE_ITEM_HEADER_LABELS` in `src-tauri/src/lib.rs`.
 */
export const OTHER_LANGUAGE_ITEM_HEADER_LABELS: readonly string[] = [
  // German
  'Gegenstandsklasse:',
  'Seltenheit:',
  // French
  "Classe d'objet:",
  'Rareté:',
  // Spanish
  'Clase de objeto:',
  'Rareza:',
  // Portuguese (BR)
  'Classe do Item:',
  'Raridade:',
  // Russian
  'Класс предмета:',
  'Редкость:',
  // Korean
  '아이템 종류:',
  '아이템 희귀도:',
  // Japanese
  'アイテムクラス:',
  'レアリティ:',
  // Traditional Chinese
  '物品種類:',
  // Simplified Chinese
  '物品类别:',
  // Traditional & Simplified Chinese
  '稀有度:',
];

export function looksLikePoE2Item(text: string): boolean {
  if (!text || text.length < 20) return false;
  const trimmed = text.trim();
  return (
    (trimmed.includes('Item Class:') || trimmed.includes('Rarity:')) &&
    trimmed.includes('--------')
  );
}

/**
 * True when clipboard text looks like a PoE 2 item copied from a non-English game client
 * (and not an English item).
 */
export function looksLikeOtherLanguagePoE2Item(text: string): boolean {
  if (!text || text.length < 20) return false;
  if (looksLikePoE2Item(text)) return false;
  const trimmed = text.trim();
  if (!trimmed.includes('--------')) return false;
  // A non-English client starts its copy with the item class or rarity line, so a label in
  // ordinary prose must not count.
  const firstLines = trimmed.split('\n').slice(0, 2);
  return firstLines.some((line) =>
    OTHER_LANGUAGE_ITEM_HEADER_LABELS.some((label) => line.startsWith(label))
  );
}

function parseDamageRanges(valueStr: string): DamageRange[] {
  const ranges: DamageRange[] = [];
  const regex = /(\d+(?:\.\d+)?)\s*-\s*(\d+(?:\.\d+)?)/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(valueStr)) !== null) {
    ranges.push({
      min: parseFloat(match[1]),
      max: parseFloat(match[2]),
    });
  }
  return ranges;
}

function parseFirstNumber(str: string): number | undefined {
  const m = str.match(/[-+]?\d+(?:\.\d+)?/);
  return m ? parseFloat(m[0]) : undefined;
}

function stripRollRanges(line: string): string {
  // Strips Ctrl+Alt+C roll ranges like +24(20-25)% or 12(10-14) to 25(22-28)
  // while preserving tags like (implicit), (rune), (enchant), (fractured), (crafted)
  return line
    .replace(/\(\s*[-+]?\d+(?:\.\d+)?\s*(?:-\s*[-+]?\d+(?:\.\d+)?)?\s*\)/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractNumbers(text: string): number[] {
  const matches = text.match(/[-+]?\d+(?:\.\d+)?/g);
  return matches ? matches.map(Number) : [];
}

interface AdvancedModHeader {
  affixType: AffixType;
  kind: ModKind;
  name?: string;
  tier?: number;
  tags: string[];
}

/**
 * Parses a Ctrl+Alt+C `{ ... }` header. Any brace line is a header: unrecognised ones
 * (new 1.0 wordings) still start a new modifier group so their lines never inherit the
 * previous affix's prefix/suffix side.
 */
function parseAdvancedModHeader(line: string): AdvancedModHeader | null {
  const trimmed = line.trim();
  if (!trimmed.startsWith('{') || !trimmed.endsWith('}')) return null;

  const inner = trimmed.slice(1, -1).trim();
  let affixType: AffixType = 'unknown';
  let kind: ModKind = 'explicit';

  const sideMatch = inner.match(/^(?:(Fractured|Desecrated|Corrupted|Unrevealed)\s+)?(Prefix|Suffix) Modifier/i);
  if (sideMatch) {
    affixType = sideMatch[2].toLowerCase() === 'prefix' ? 'prefix' : 'suffix';
    const qualifier = sideMatch[1]?.toLowerCase();
    if (qualifier === 'fractured') kind = 'fractured';
    else if (qualifier === 'desecrated' || qualifier === 'unrevealed') kind = 'desecrated';
  } else if (/^(?:Corrupted )?Implicit Modifier/i.test(inner)) {
    affixType = 'implicit';
    kind = 'implicit';
  } else if (/^Rune Modifier/i.test(inner)) {
    kind = 'rune';
  } else if (/^Enchant Modifier/i.test(inner)) {
    kind = 'enchant';
  } else if (/^Crafted/i.test(inner)) {
    kind = 'crafted';
  }

  const nameMatch = inner.match(/"([^"]+)"/);
  const tierMatch = inner.match(/Tier:\s*(\d+)/i);
  const tagSplit = inner.split(/[—–-]{1,2}\s*/);
  const tags: string[] = [];
  if (tagSplit.length > 1) {
    const rawTags = tagSplit[tagSplit.length - 1];
    rawTags.split(',').forEach((t) => {
      const clean = t.trim();
      if (clean && !clean.includes('Tier:') && !clean.includes('Modifier')) {
        tags.push(clean);
      }
    });
  }

  return {
    affixType,
    kind,
    name: nameMatch?.[1],
    tier: tierMatch ? parseInt(tierMatch[1], 10) : undefined,
    tags,
  };
}

function isPropertySection(lines: string[]): boolean {
  const propPrefixes = [
    'Quality:',
    'Physical Damage:',
    'Elemental Damage:',
    'Fire Damage:',
    'Cold Damage:',
    'Lightning Damage:',
    'Chaos Damage:',
    'Critical Hit Chance:',
    'Critical Strike Chance:',
    'Attacks per Second:',
    'Reload Time:',
    'Throw Time:',
    'Detonation Type:',
    'Charm Slots:',
    'Weapon Range:',
    'Armour:',
    'Evasion Rating:',
    'Energy Shield:',
    'Block chance:',
    'Chance to Block:',
    'Spirit:',
    'Recovers ',
    'Consumes ',
    'Lasts ',
  ];
  // Weapon-type label lines ("Bow", "One Handed Sword") must match whole: mods such as
  // "Bow Attacks fire an additional Arrow" start with the same word.
  const typeLabel = /^(?:One Handed|Two Handed|Wand|Staff|Bow|Crossbow|Quarterstaff|Spear|Sceptre)(?: [A-Z][a-z]+)?$/;
  return lines.some(
    (line) =>
      propPrefixes.some((p) => line.startsWith(p)) ||
      typeLabel.test(line) ||
      /^Quality(?: \([^)]*\))?:/.test(line)
  );
}

function isMetaLine(line: string): boolean {
  const l = line.trim();
  const ll = l.toLowerCase();
  return (
    l === 'Corrupted' ||
    l === 'Unidentified' ||
    l === 'Mirrored' ||
    l === 'Sanctified' ||
    l === 'Split' ||
    l === 'Fractured Item' ||
    l === 'Desecrated' ||
    /^-{4,}$/.test(l) ||
    /^Currently has \d+ Charges?$/i.test(l) ||
    ll.startsWith('you cannot use this item') ||
    l.startsWith('Note:') ||
    l.startsWith('Place into an allocated') ||
    l.startsWith('Right click to') ||
    l.startsWith('Can only be equipped')
  );
}

export function parsePoE2Item(rawText: string): ParsedItem | null {
  if (!looksLikePoE2Item(rawText)) return null;

  // Trim every line first so separators with stray trailing spaces still split sections.
  const normalized = rawText
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .join('\n')
    .trim();
  const sections = normalized
    .split(/\n-{4,}\n/)
    .map((sec) =>
      sec
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l.length > 0)
    )
    .filter((sec) => sec.length > 0);

  if (sections.length === 0) return null;

  // Find the actual Header section (PoE 2 prepends "You cannot use this item. Its stats will be ignored"
  // as section 0 when copying an item from an inactive Weapon Set or with unmet requirements!)
  const headerIdx = sections.findIndex((sec) =>
    sec.some((line) => line.startsWith('Item Class:') || line.startsWith('Rarity:'))
  );
  if (headerIdx === -1) return null;

  const header = sections[headerIdx];
  let itemClass = 'Unknown';
  let rarity: ItemRarity = 'Unknown';
  const nameLines: string[] = [];

  for (const line of header) {
    if (line.startsWith('Item Class:')) {
      itemClass = line.replace('Item Class:', '').trim();
    } else if (line.startsWith('Rarity:')) {
      const r = line.replace('Rarity:', '').trim() as ItemRarity;
      rarity = ['Normal', 'Magic', 'Rare', 'Unique', 'Currency', 'Gem'].includes(r)
        ? r
        : 'Unknown';
    } else if (!line.startsWith('<<') && !isMetaLine(line)) {
      nameLines.push(line);
    }
  }

  let nextSectionIdx = headerIdx + 1;

  // When PoE 2 includes "You cannot use this item. Its stats will be ignored",
  // it inserts a `--------` divider before the item Name / BaseType section!
  if (
    nameLines.length === 0 &&
    nextSectionIdx < sections.length &&
    !isPropertySection(sections[nextSectionIdx]) &&
    !sections[nextSectionIdx][0].startsWith('Requirements:') &&
    !sections[nextSectionIdx][0].startsWith('Requires:') &&
    !sections[nextSectionIdx][0].startsWith('Item Level:') &&
    !sections[nextSectionIdx][0].startsWith('Sockets:')
  ) {
    for (const line of sections[nextSectionIdx]) {
      if (!line.startsWith('<<') && !isMetaLine(line)) {
        nameLines.push(line);
      }
    }
    nextSectionIdx++;
  }

  let name = nameLines[0] || 'Unknown Item';
  let baseType = nameLines.length > 1 ? nameLines[1] : name;

  const properties: ItemProperties = {
    quality: 0,
    elementalDamages: [],
    armour: 0,
    evasion: 0,
    energyShield: 0,
    blockChance: 0,
    spirit: 0,
  };

  const requirements: ItemRequirements = {
    level: 1,
    str: 0,
    dex: 0,
    int: 0,
  };

  let itemLevel = 1;
  let sockets = 0;
  let corrupted = false;
  let mirrored = false;
  let sanctified = false;
  let unidentified = false;
  let hasAdvancedModInfo = false;
  const mods: ParsedMod[] = [];

  const modSections: string[][] = [];

  for (let i = nextSectionIdx; i < sections.length; i++) {
    const sec = sections[i];
    if (sec.length === 0) continue;

    // Single-line PoE 2 Requirements: "Requires: Level 4, 9 Dex" or "Requires: Level 33, 60 (unmet) Str"
    if (sec.length === 1 && sec[0].startsWith('Requires:')) {
      // Each comma-separated part holds one value; (unmet) / (augmented) may sit on either side of the label.
      const unmet = { level: false, str: false, dex: false, int: false };
      for (const part of sec[0].replace('Requires:', '').split(',')) {
        const value = parseFirstNumber(part.replace(/\([^)]*\)/g, ''));
        if (value === undefined) continue;
        const isUnmet = /\(unmet\)/i.test(part);
        if (/\bLevel\b/i.test(part)) {
          requirements.level = value;
          unmet.level ||= isUnmet;
        } else if (/\bStr(?:ength)?\b/i.test(part)) {
          requirements.str = value;
          unmet.str ||= isUnmet;
        } else if (/\bDex(?:terity)?\b/i.test(part)) {
          requirements.dex = value;
          unmet.dex ||= isUnmet;
        } else if (/\bInt(?:elligence)?\b/i.test(part)) {
          requirements.int = value;
          unmet.int ||= isUnmet;
        }
      }
      if (unmet.level || unmet.str || unmet.dex || unmet.int) {
        requirements.unmet = unmet;
      }
      continue;
    }

    // Multi-line Requirements section
    if (sec[0].startsWith('Requirements:')) {
      const unmet = { level: false, str: false, dex: false, int: false };
      for (const line of sec.slice(1)) {
        const isUnmet = /\(unmet\)/i.test(line);
        if (line.startsWith('Level:')) {
          requirements.level = parseFirstNumber(line) ?? 1;
          if (isUnmet) unmet.level = true;
        } else if (line.startsWith('Str:') || line.startsWith('Strength:')) {
          requirements.str = parseFirstNumber(line) ?? 0;
          if (isUnmet) unmet.str = true;
        } else if (line.startsWith('Dex:') || line.startsWith('Dexterity:')) {
          requirements.dex = parseFirstNumber(line) ?? 0;
          if (isUnmet) unmet.dex = true;
        } else if (line.startsWith('Int:') || line.startsWith('Intelligence:')) {
          requirements.int = parseFirstNumber(line) ?? 0;
          if (isUnmet) unmet.int = true;
        }
      }
      if (unmet.level || unmet.str || unmet.dex || unmet.int) {
        requirements.unmet = unmet;
      }
      continue;
    }

    // Single-line metadata sections
    if (sec.length === 1 && sec[0].startsWith('Item Level:')) {
      itemLevel = parseFirstNumber(sec[0]) ?? 1;
      continue;
    }

    if (sec.length === 1 && sec[0].startsWith('Sockets:')) {
      const sockStr = sec[0].replace('Sockets:', '').trim();
      const matches = sockStr.match(/[SRGBWA]/gi);
      sockets = matches ? matches.length : 0;
      continue;
    }

    // Properties section (usually right after header / name block)
    if (i <= nextSectionIdx + 2 && isPropertySection(sec)) {
      for (const line of sec) {
        if (/^Quality(?: \([^)]*\))?:/.test(line)) {
          // "Quality: +20%" and typed jewellery quality "Quality (Attack Modifiers): +20%"
          properties.quality = parseFirstNumber(line.replace(/^[^:]*:/, '')) ?? 0;
        } else if (line.startsWith('Throw Time:')) {
          properties.throwTime = parseFirstNumber(line);
        } else if (line.startsWith('Charm Slots:')) {
          properties.charmSlots = parseFirstNumber(line);
        } else if (line.startsWith('Physical Damage:')) {
          const ranges = parseDamageRanges(line);
          if (ranges[0]) properties.physicalDamage = ranges[0];
        } else if (line.startsWith('Elemental Damage:')) {
          const ranges = parseDamageRanges(line);
          properties.elementalDamages.push(...ranges);
        } else if (line.startsWith('Fire Damage:')) {
          const ranges = parseDamageRanges(line);
          if (ranges[0]) {
            properties.fireDamage = ranges[0];
            properties.elementalDamages.push(ranges[0]);
          }
        } else if (line.startsWith('Cold Damage:')) {
          const ranges = parseDamageRanges(line);
          if (ranges[0]) {
            properties.coldDamage = ranges[0];
            properties.elementalDamages.push(ranges[0]);
          }
        } else if (line.startsWith('Lightning Damage:')) {
          const ranges = parseDamageRanges(line);
          if (ranges[0]) {
            properties.lightningDamage = ranges[0];
            properties.elementalDamages.push(ranges[0]);
          }
        } else if (line.startsWith('Chaos Damage:')) {
          const ranges = parseDamageRanges(line);
          if (ranges[0]) properties.chaosDamage = ranges[0];
        } else if (
          line.startsWith('Critical Hit Chance:') ||
          line.startsWith('Critical Strike Chance:')
        ) {
          properties.critChance = parseFirstNumber(line);
        } else if (line.startsWith('Attacks per Second:')) {
          properties.attacksPerSecond = parseFirstNumber(line);
        } else if (line.startsWith('Reload Time:')) {
          properties.reloadTime = parseFirstNumber(line);
        } else if (line.startsWith('Armour:')) {
          properties.armour = parseFirstNumber(line) ?? 0;
        } else if (line.startsWith('Evasion Rating:')) {
          properties.evasion = parseFirstNumber(line) ?? 0;
        } else if (line.startsWith('Energy Shield:')) {
          properties.energyShield = parseFirstNumber(line) ?? 0;
        } else if (line.startsWith('Block chance:') || line.startsWith('Chance to Block:')) {
          properties.blockChance = parseFirstNumber(line) ?? 0;
        } else if (line.startsWith('Spirit:')) {
          properties.spirit = parseFirstNumber(line) ?? 0;
        } else if (line.startsWith('Recovers ')) {
          const recM = line.match(
            /Recovers\s+(\d+(?:\.\d+)?)\s+(Life|Mana)(?:\s+over\s+(\d+(?:\.\d+)?)\s+Seconds)?/i
          );
          if (recM) {
            properties.recoveryAmount = parseFloat(recM[1]);
            properties.recoveryResource = recM[2].toLowerCase() === 'mana' ? 'Mana' : 'Life';
            if (recM[3]) properties.recoveryDuration = parseFloat(recM[3]);
          }
        } else if (line.startsWith('Consumes ')) {
          const chM = line.match(/Consumes\s+(\d+)\s+of\s+(\d+)\s+Charges/i);
          if (chM) {
            properties.chargesConsumed = parseInt(chM[1], 10);
            properties.chargesMax = parseInt(chM[2], 10);
          }
        } else if (line.startsWith('Lasts ')) {
          const durM = line.match(/Lasts\s+(\d+(?:\.\d+)?)\s+Seconds/i);
          if (durM) {
            properties.durationSeconds = parseFloat(durM[1]);
          }
        }
      }
      continue;
    }

    // Check flags & filter meta-only sections
    let hasNonMeta = false;
    for (const line of sec) {
      if (line === 'Corrupted') corrupted = true;
      else if (line === 'Mirrored') mirrored = true;
      else if (line === 'Sanctified') sanctified = true;
      else if (line === 'Unidentified') unidentified = true;
      else if (line.startsWith('Item Level:')) itemLevel = parseFirstNumber(line) ?? itemLevel;
      else if (line.startsWith('Sockets:')) {
        const matches = line.replace('Sockets:', '').match(/[SRGBWA]/gi);
        sockets = matches ? matches.length : sockets;
      } else if (!isMetaLine(line)) {
        hasNonMeta = true;
      }
    }

    if (hasNonMeta) {
      modSections.push(sec);
    }
  }

  // Filter out Unique flavor text (usually the last section on Uniques containing no numbers or stat keywords)
  const filteredModSections = modSections.filter((sec, idx) => {
    const isLast = idx === modSections.length - 1;
    if (rarity === 'Unique' && isLast) {
      const combined = sec.join(' ');
      const hasStatDigit = /\d/.test(combined);
      const hasStatKeyword =
        /(increased|reduced|more|less|adds|to maximum|resistance|level of|grants skill|socketed|cannot|always|damage|life|mana|spirit|armour|evasion|energy shield|speed|critical)/i.test(
          combined
        );
      if (!hasStatDigit && !hasStatKeyword) return false;
    }
    // Skip pure instructional text like "Grants Skill: ..." only if it's purely reminder text
    return true;
  });

  // Parse modifiers from modSections. Every Ctrl+Alt+C header starts a new group so hybrid
  // affixes (two lines, one affix) are counted once; plain Ctrl+C lines get one group each.
  let nextGroupId = 1;
  for (const sec of filteredModSections) {
    let currentHeader: AdvancedModHeader | null = null;
    let currentGroupId = 0;

    for (const line of sec) {
      if (isMetaLine(line)) continue;
      if (line.startsWith('(') && line.endsWith(')')) continue; // reminder text like "(Armour mitigates Physical Damage...)"

      const headerInfo = parseAdvancedModHeader(line);
      if (headerInfo) {
        hasAdvancedModInfo = true;
        currentHeader = headerInfo;
        currentGroupId = nextGroupId++;
        continue;
      }

      let kind: ModKind = currentHeader?.kind ?? 'explicit';
      let affixType: AffixType = currentHeader?.affixType ?? 'unknown';

      let cleanLine = line;
      const tagMatch = cleanLine.match(/\((implicit|rune|enchant|fractured|crafted|desecrated)\)\s*$/i);
      if (tagMatch) {
        const tag = tagMatch[1].toLowerCase() as ModKind;
        kind = tag;
        if (tag === 'implicit' || tag === 'rune' || tag === 'enchant') affixType = 'implicit';
        cleanLine = cleanLine.slice(0, tagMatch.index).trim();
      } else if (!currentHeader && /^Grants Skill:/i.test(cleanLine)) {
        // A base item's granted skill (wands, sceptres, staves) is not an affix.
        kind = 'implicit';
        affixType = 'implicit';
      }

      const normalizedMod = stripRollRanges(cleanLine);
      if (!normalizedMod) continue;

      mods.push({
        raw: line,
        text: normalizedMod,
        kind,
        affixType,
        tier: currentHeader?.tier,
        name: currentHeader?.name,
        groupId: currentHeader ? currentGroupId : nextGroupId++,
        tags: currentHeader?.tags ?? [],
        values: extractNumbers(normalizedMod),
      });
    }
  }

  const lowerClass = itemClass.toLowerCase();
  let slot = detectEquipSlot(itemClass);
  let isWeapon = WEAPON_CLASSES.has(lowerClass);
  let isTwoHanded = TWO_HAND_CLASSES.has(lowerClass);

  // Resilient fallback for any newly added PoE 2 weapon classes with weapon properties
  if (
    slot === 'other' &&
    (properties.physicalDamage || properties.elementalDamages.length > 0 || properties.attacksPerSecond)
  ) {
    slot = 'weapon';
    isWeapon = true;
    if (lowerClass.includes('two hand') || lowerClass.includes('staff') || lowerClass.includes('stave')) {
      isTwoHanded = true;
    }
  }

  // Fallback itemLevel if missing
  if (itemLevel <= 1 && requirements.level > 1) {
    itemLevel = requirements.level;
  }

  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    rawText: normalized,
    itemClass,
    slot,
    isWeapon,
    isTwoHanded,
    isCasterWeapon: CASTER_WEAPON_CLASSES.has(lowerClass),
    isArmour: ARMOUR_CLASSES.has(lowerClass) || isShieldClass(lowerClass),
    isJewellery: JEWELLERY_CLASSES.has(lowerClass),
    rarity,
    name,
    baseType,
    itemLevel,
    sockets,
    properties,
    requirements,
    mods,
    corrupted,
    mirrored,
    sanctified,
    unidentified,
    isGradable: isGradableItem(slot, isWeapon, rarity),
    hasAdvancedModInfo,
    parsedAt: Date.now(),
  };
}
