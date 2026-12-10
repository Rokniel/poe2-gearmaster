import React, { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Pencil,
  Plus,
  RotateCcw,
  Share2,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  AscendancyOverride,
  AscendancyOverrideMap,
  BuildProfile,
  DamageStyle,
  DefenseStyle,
  NUDGE_RANGE,
  PoE2Class,
  SkillTag,
  StatWeights,
} from '../types/profile';
import { ALL_WEAPON_CLASSES, getAscendanciesForClass, POE2_CLASSES } from '../engine/classes';
import {
  getAscendancyModifier,
  getDefaultOverrideForAscendancy,
  resolveEffectiveWeights,
  STAT_WEIGHT_LABELS,
} from '../engine/ascendancies';
import { BUILTIN_PROFILES } from '../engine/profiles';
import { exportProfileToString } from '../engine/profileCodec';
import { useModalFocus } from '../lib/useModalFocus';

const DAMAGE_STYLES: { id: DamageStyle; label: string }[] = [
  { id: 'physical_attack', label: 'Physical Attack' },
  { id: 'elemental_attack', label: 'Elemental Attack' },
  { id: 'hybrid_melee_ele', label: 'Hybrid Phys + Ele Attack' },
  { id: 'spell_caster', label: 'Spellcaster' },
  { id: 'minion', label: 'Minion Army' },
  { id: 'dot_chaos', label: 'Chaos / DoT Caster' },
  { id: 'hybrid_attack_spell', label: 'Hybrid Attack + Spell' },
];

const DEFENSE_STYLES: { id: DefenseStyle; label: string }[] = [
  { id: 'armour', label: 'Armour' },
  { id: 'evasion', label: 'Evasion' },
  { id: 'energy_shield', label: 'Energy Shield' },
  { id: 'hybrid', label: 'Hybrid' },
];

const SKILL_TAGS: { id: SkillTag; label: string }[] = [
  { id: 'melee', label: '+Melee Skills' },
  { id: 'projectile', label: '+Projectile Skills' },
  { id: 'spell', label: '+Spell / Ele Skills' },
  { id: 'minion', label: '+Minion Skills' },
];

const WEIGHT_GROUPS: {
  title: string;
  fields: { key: keyof StatWeights; label: string }[];
}[] = [
  {
    title: 'Offense',
    fields: [
      { key: 'pDps', label: 'Physical DPS' },
      { key: 'eDps', label: 'Elemental DPS' },
      { key: 'cDps', label: 'Chaos DPS' },
      { key: 'attackSpeed', label: 'Attack Speed' },
      { key: 'spellDamage', label: 'Spell / Ele %' },
      { key: 'castSpeed', label: 'Cast Speed' },
      { key: 'crit', label: 'Crit Chance / Bonus' },
      { key: 'plusSkillLevels', label: '+Skill Levels' },
      { key: 'minionDamage', label: 'Minion Damage' },
    ],
  },
  {
    title: 'Defense',
    fields: [
      { key: 'life', label: 'Life' },
      { key: 'elementalRes', label: 'Elemental Res' },
      { key: 'chaosRes', label: 'Chaos Res' },
      { key: 'armour', label: 'Armour' },
      { key: 'evasion', label: 'Evasion' },
      { key: 'energyShield', label: 'Energy Shield' },
    ],
  },
  {
    title: 'Utility & Sustain',
    fields: [
      { key: 'movementSpeed', label: 'Movement Speed' },
      { key: 'spirit', label: 'Spirit' },
      { key: 'mana', label: 'Mana' },
      { key: 'strength', label: 'Strength' },
      { key: 'dexterity', label: 'Dexterity' },
      { key: 'intelligence', label: 'Intelligence' },
      { key: 'lifeRecovery', label: 'Life Recovery' },
      { key: 'manaRecovery', label: 'Mana Recovery' },
    ],
  },
];

const ALL_STAT_KEYS = Object.keys(STAT_WEIGHT_LABELS) as (keyof StatWeights)[];

interface ProfileEditorModalProps {
  activeProfile: BuildProfile;
  customProfiles: BuildProfile[];
  ascendancyOverrides: AscendancyOverrideMap;
  currentClass: PoE2Class;
  currentAscendancy: string;
  onSaveProfile: (profile: BuildProfile) => void;
  onDeleteProfile: (profileId: string) => void;
  onSaveAscendancyOverrides: (overrides: AscendancyOverrideMap) => void;
  onOpenImport: () => void;
  onClose: () => void;
}

function makeDraftFrom(source: BuildProfile, makeNewCopy: boolean, fallbackClass: PoE2Class, fallbackAsc: string): BuildProfile {
  return {
    ...source,
    id: makeNewCopy ? `custom-${Date.now()}` : source.id,
    name: makeNewCopy ? `${source.name} (Custom)` : source.name,
    preferredWeapons: [...source.preferredWeapons],
    skillTags: [...source.skillTags],
    weights: { ...source.weights },
    suggestedClass: source.suggestedClass ?? (fallbackClass !== 'Any' ? fallbackClass : undefined),
    suggestedAscendancy: source.suggestedAscendancy ?? (fallbackAsc || undefined),
    isCustom: true,
  };
}

export const ProfileEditorModal: React.FC<ProfileEditorModalProps> = ({
  activeProfile,
  customProfiles,
  ascendancyOverrides,
  currentClass,
  currentAscendancy,
  onSaveProfile,
  onDeleteProfile,
  onSaveAscendancyOverrides,
  onOpenImport,
  onClose,
}) => {
  const dialogRef = useModalFocus<HTMLDivElement>();
  const [selectedId, setSelectedId] = useState<string>(activeProfile.id);
  const [draft, setDraft] = useState<BuildProfile>(() =>
    makeDraftFrom(activeProfile, !activeProfile.isCustom, currentClass, currentAscendancy)
  );
  const [overridesDraft, setOverridesDraft] = useState<AscendancyOverrideMap>(ascendancyOverrides);
  const [editingAscendancy, setEditingAscendancy] = useState(false);
  const [exportedCode, setExportedCode] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const allProfiles = useMemo(
    () => [...customProfiles, ...BUILTIN_PROFILES],
    [customProfiles]
  );

  const isEditingExistingCustom = customProfiles.some((p) => p.id === draft.id);
  const ascendancies = getAscendanciesForClass(draft.suggestedClass ?? 'Any');
  const previewAscendancy = draft.suggestedAscendancy?.trim() || '';
  const hasCustomOverride = Boolean(previewAscendancy && overridesDraft[previewAscendancy]);
  const activeAscOverride: AscendancyOverride = useMemo(() => {
    if (!previewAscendancy) return { weightDeltas: [] };
    return (
      overridesDraft[previewAscendancy] ?? getDefaultOverrideForAscendancy(previewAscendancy)
    );
  }, [previewAscendancy, overridesDraft]);

  const rawAscMod = getAscendancyModifier(previewAscendancy, overridesDraft);
  const resolvedWeights = useMemo(
    () => resolveEffectiveWeights(draft, previewAscendancy, overridesDraft),
    [draft, previewAscendancy, overridesDraft]
  );

  const updateCurrentAscOverride = (next: AscendancyOverride) => {
    if (!previewAscendancy) return;
    setOverridesDraft((prev) => ({ ...prev, [previewAscendancy]: next }));
  };

  const resetCurrentAscOverride = () => {
    setOverridesDraft((prev) => {
      const next = { ...prev };
      delete next[previewAscendancy];
      return next;
    });
  };

  const handleAddStatNudge = () => {
    if (!previewAscendancy) return;
    const used = new Set(activeAscOverride.weightDeltas.map((d) => d.key));
    const nextKey = ALL_STAT_KEYS.find((k) => !used.has(k));
    if (!nextKey) return;
    updateCurrentAscOverride({
      ...activeAscOverride,
      weightDeltas: [...activeAscOverride.weightDeltas, { key: nextKey, delta: 0.15 }],
    });
  };

  const handleBakeAscendancyIntoSliders = () => {
    if (!rawAscMod) return;
    setDraft((prev) => ({
      ...prev,
      weights: { ...resolvedWeights.weights },
      disableAscendancyModifiers: true,
    }));
  };

  const handleSelectProfile = (p: BuildProfile) => {
    setSelectedId(p.id);
    setDraft(makeDraftFrom(p, !p.isCustom, currentClass, currentAscendancy));
    setEditingAscendancy(false);
    setExportedCode(null);
    setCopied(false);
  };

  const toggleWeapon = (w: string) => {
    setDraft((prev) => ({
      ...prev,
      preferredWeapons: prev.preferredWeapons.includes(w)
        ? prev.preferredWeapons.filter((x) => x !== w)
        : [...prev.preferredWeapons, w],
    }));
  };

  const toggleSkillTag = (tag: SkillTag) => {
    setDraft((prev) => ({
      ...prev,
      skillTags: prev.skillTags.includes(tag)
        ? prev.skillTags.filter((x) => x !== tag)
        : [...prev.skillTags, tag],
    }));
  };

  const updateWeight = (key: keyof StatWeights, value: number) => {
    setDraft((prev) => ({
      ...prev,
      weights: { ...prev.weights, [key]: value },
    }));
  };

  const handleExport = async () => {
    const overrideToBundle =
      draft.suggestedAscendancy && overridesDraft[draft.suggestedAscendancy]
        ? overridesDraft[draft.suggestedAscendancy]
        : undefined;
    const code = exportProfileToString(draft, overrideToBundle);
    setExportedCode(code);
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  const handleSave = () => {
    const cleaned: BuildProfile = {
      ...draft,
      name: draft.name.trim() || 'Custom Playstyle',
      description: draft.description.trim(),
      isCustom: true,
    };
    onSaveAscendancyOverrides(overridesDraft);
    onSaveProfile(cleaned);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-3">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="profile-editor-title"
        tabIndex={-1}
        className="w-full max-w-4xl max-h-[92vh] flex flex-col rounded-xl border border-stone-700 bg-stone-950 text-stone-100 shadow-2xl overflow-hidden outline-none"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2 border-b border-stone-800 bg-stone-950 px-4 py-3">
          <div className="flex items-center gap-2">
            <SlidersHorizontal className="w-4 h-4 text-amber-400" />
            <div>
              <h2 id="profile-editor-title" className="text-sm font-bold text-amber-300">
                Playstyle Profile Editor
              </h2>
              <p className="text-[11px] text-stone-400">
                Clone any preset or fine-tune weapons, skill tags, and stat weights — export as a shareable string
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenImport();
              }}
              className="inline-flex items-center gap-1 rounded-md border border-stone-700 bg-stone-900 hover:bg-stone-800 px-2.5 py-1 text-xs font-medium text-stone-200"
            >
              <Download className="w-3.5 h-3.5 text-sky-400" />
              Import Code
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close profile editor"
              className="rounded-md p-1 text-stone-400 hover:bg-stone-800 hover:text-stone-100"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 grid grid-cols-1 md:grid-cols-12 overflow-hidden">
          {/* Left: Profile List */}
          <aside className="md:col-span-4 border-r border-stone-800 overflow-y-auto p-3 space-y-3 bg-stone-950">
            <button
              type="button"
              onClick={() =>
                handleSelectProfile({
                  ...BUILTIN_PROFILES[BUILTIN_PROFILES.length - 1],
                  id: `custom-${Date.now()}`,
                  name: 'New Custom Playstyle',
                  description: '',
                  isCustom: true,
                })
              }
              className="w-full inline-flex items-center justify-center gap-1.5 rounded-md border border-amber-500/40 bg-amber-500/15 hover:bg-amber-500/25 py-1.5 text-xs font-semibold text-amber-200 transition"
            >
              <Plus className="w-3.5 h-3.5" />
              New Blank Playstyle
            </button>

            {customProfiles.length > 0 && (
              <div className="space-y-1">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-stone-500">
                  Your Custom Profiles
                </div>
                {customProfiles.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => handleSelectProfile(p)}
                    className={`w-full rounded-md border px-2.5 py-1.5 text-left text-xs transition ${
                      selectedId === p.id
                        ? 'border-amber-400/60 bg-amber-500/15 text-amber-200'
                        : 'border-stone-800 bg-stone-900/60 text-stone-200 hover:border-stone-700'
                    }`}
                  >
                    <div className="font-semibold truncate">{p.name}</div>
                    <div className="text-[10px] text-stone-400 truncate">
                      {p.preferredWeapons.length > 0
                        ? p.preferredWeapons.slice(0, 3).join(', ')
                        : 'Any Weapon'}
                    </div>
                  </button>
                ))}
              </div>
            )}

            <div className="space-y-1">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-stone-500">
                Built-in Presets (Click to Clone)
              </div>
              {BUILTIN_PROFILES.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => handleSelectProfile(p)}
                  className={`w-full rounded-md border px-2.5 py-1.5 text-left text-xs transition ${
                    selectedId === p.id
                      ? 'border-sky-400/60 bg-sky-500/12 text-sky-200'
                      : 'border-stone-800/80 bg-stone-900/40 text-stone-300 hover:border-stone-700'
                  }`}
                >
                  <div className="font-medium truncate">{p.name}</div>
                  <div className="text-[10px] text-stone-500 truncate">{p.description}</div>
                </button>
              ))}
            </div>
          </aside>

          {/* Right: Editor Form */}
          <main className="md:col-span-8 overflow-y-auto p-4 space-y-4 bg-stone-950/60">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block text-[10px] uppercase tracking-wider text-stone-400 mb-1">
                  Profile Name
                </label>
                <input
                  type="text"
                  value={draft.name}
                  onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                  className="w-full rounded border border-stone-700 bg-stone-900 px-2.5 py-1.5 text-xs text-stone-100 focus:border-amber-500/60 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[10px] uppercase tracking-wider text-stone-400 mb-1">
                  Short Description
                </label>
                <input
                  type="text"
                  value={draft.description}
                  onChange={(e) => setDraft({ ...draft, description: e.target.value })}
                  placeholder="Optional summary shown in the profile list and export preview"
                  className="w-full rounded border border-stone-700 bg-stone-900 px-2.5 py-1.5 text-xs text-stone-100 focus:border-amber-500/60 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[10px] uppercase tracking-wider text-stone-400 mb-1">
                  Damage Style
                </label>
                <select
                  value={draft.damageStyle}
                  onChange={(e) =>
                    setDraft({ ...draft, damageStyle: e.target.value as DamageStyle })
                  }
                  className="w-full rounded border border-stone-700 bg-stone-900 px-2.5 py-1.5 text-xs text-stone-100"
                >
                  {DAMAGE_STYLES.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[10px] uppercase tracking-wider text-stone-400 mb-1">
                  Primary Defense Style
                </label>
                <select
                  value={draft.defenseStyle}
                  onChange={(e) =>
                    setDraft({ ...draft, defenseStyle: e.target.value as DefenseStyle })
                  }
                  className="w-full rounded border border-stone-700 bg-stone-900 px-2.5 py-1.5 text-xs text-stone-100"
                >
                  {DEFENSE_STYLES.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[10px] uppercase tracking-wider text-stone-400 mb-1">
                  Class (Optional)
                </label>
                <select
                  value={draft.suggestedClass ?? 'Any'}
                  onChange={(e) => {
                    setEditingAscendancy(false);
                    setDraft({
                      ...draft,
                      suggestedClass: e.target.value as PoE2Class,
                      suggestedAscendancy: '',
                    });
                  }}
                  className="w-full rounded border border-stone-700 bg-stone-900 px-2.5 py-1.5 text-xs text-stone-100"
                >
                  {POE2_CLASSES.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[10px] uppercase tracking-wider text-stone-400 mb-1">
                  Ascendancy (Optional)
                </label>
                <select
                  value={draft.suggestedAscendancy ?? ''}
                  disabled={ascendancies.length === 0}
                  onChange={(e) => {
                    const nextAsc = e.target.value;
                    if (!nextAsc) setEditingAscendancy(false);
                    setDraft({ ...draft, suggestedAscendancy: nextAsc });
                  }}
                  className="w-full rounded border border-stone-700 bg-stone-900 px-2.5 py-1.5 text-xs text-stone-100 disabled:opacity-40"
                >
                  <option value="">None / Pre-Ascendancy</option>
                  {ascendancies.map((a) => (
                    <option key={a} value={a}>
                      {a}
                      {overridesDraft[a] ? ' ★' : ''}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Skill Tags */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-stone-400">
                  Relevant +Skill Level Tags (leave all unchecked for Any)
                </span>
                {draft.skillTags.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setDraft({ ...draft, skillTags: [] })}
                    className="text-[10px] text-stone-400 hover:text-amber-300"
                  >
                    Allow Any
                  </button>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {SKILL_TAGS.map((tag) => {
                  const active = draft.skillTags.includes(tag.id);
                  return (
                    <button
                      key={tag.id}
                      type="button"
                      onClick={() => toggleSkillTag(tag.id)}
                      className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition ${
                        active
                          ? 'border-amber-400/60 bg-amber-500/20 text-amber-200'
                          : 'border-stone-800 bg-stone-900 text-stone-400 hover:border-stone-700'
                      }`}
                    >
                      {tag.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Preferred Weapons */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-stone-400">
                  Preferred Weapons (leave all unchecked for Any Weapon)
                </span>
                {draft.preferredWeapons.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setDraft({ ...draft, preferredWeapons: [] })}
                    className="text-[10px] text-stone-400 hover:text-amber-300"
                  >
                    Allow Any
                  </button>
                )}
              </div>
              <div className="flex flex-wrap gap-1">
                {ALL_WEAPON_CLASSES.map((w) => {
                  const active = draft.preferredWeapons.includes(w);
                  return (
                    <button
                      key={w}
                      type="button"
                      onClick={() => toggleWeapon(w)}
                      className={`rounded border px-2 py-0.5 text-[11px] transition ${
                        active
                          ? 'border-emerald-400/60 bg-emerald-500/18 text-emerald-200 font-medium'
                          : 'border-stone-800 bg-stone-900/80 text-stone-400 hover:border-stone-700'
                      }`}
                    >
                      {w}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Ascendancy Modifier Layer (only shown when an Ascendancy is selected above) */}
            {previewAscendancy && (
              <div className="rounded-lg border border-stone-800 bg-stone-900/60 p-3 space-y-2.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-300">
                      Ascendancy Modifiers
                    </span>
                    <span className="rounded bg-amber-500/15 border border-amber-400/35 px-1.5 py-0.5 text-[10px] font-semibold text-amber-200">
                      {previewAscendancy}
                    </span>
                    {hasCustomOverride && (
                      <span className="rounded bg-emerald-500/15 border border-emerald-400/35 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300">
                        Customized
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setEditingAscendancy((v) => !v)}
                      className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-medium transition ${
                        editingAscendancy
                          ? 'border-amber-400/60 bg-amber-500/20 text-amber-200'
                          : 'border-stone-700 bg-stone-800 hover:bg-stone-700 text-stone-200'
                      }`}
                    >
                      <Pencil className="w-3 h-3" />
                      {editingAscendancy ? 'Done' : 'Customize'}
                    </button>
                    {hasCustomOverride && (
                      <button
                        type="button"
                        onClick={resetCurrentAscOverride}
                        title="Reset this Ascendancy back to built-in defaults"
                        className="inline-flex items-center gap-1 rounded border border-stone-800 bg-stone-950 hover:border-stone-700 px-1.5 py-0.5 text-[10px] text-stone-400 hover:text-rose-300 transition"
                      >
                        <RotateCcw className="w-3 h-3" />
                        Reset
                      </button>
                    )}
                  </div>
                </div>

                <label className="inline-flex items-center gap-1.5 text-[11px] text-stone-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={!draft.disableAscendancyModifiers}
                    onChange={(e) =>
                      setDraft({ ...draft, disableAscendancyModifiers: !e.target.checked })
                    }
                    className="accent-amber-500"
                  />
                  Apply automatic Ascendancy nudges on top of this Playstyle
                </label>

                {/* Collapsed summary view */}
                {!editingAscendancy && (
                  <>
                    {rawAscMod &&
                    (rawAscMod.weightDeltas.length > 0 || rawAscMod.specialMechanics.length > 0) ? (
                      <div className="space-y-1.5">
                        <p className="text-[11px] text-stone-400">{rawAscMod.summary}</p>
                        <div className="flex flex-wrap gap-1">
                          {rawAscMod.weightDeltas.map((wd) => (
                            <span
                              key={wd.key}
                              className={`rounded border px-1.5 py-0.5 text-[10px] font-medium ${
                                draft.disableAscendancyModifiers
                                  ? 'border-stone-800 bg-stone-950 text-stone-500 line-through'
                                  : wd.delta < 0
                                    ? 'border-rose-500/35 bg-rose-500/12 text-rose-200'
                                    : 'border-emerald-500/35 bg-emerald-500/12 text-emerald-200'
                              }`}
                            >
                              {wd.label}
                            </span>
                          ))}
                        </div>
                        {rawAscMod.specialMechanics.map((mech, idx) => (
                          <div
                            key={idx}
                            className={`text-[10px] ${
                              draft.disableAscendancyModifiers
                                ? 'text-stone-500 line-through'
                                : 'text-amber-200/90'
                            }`}
                          >
                            • {mech}
                          </div>
                        ))}
                        {!draft.disableAscendancyModifiers && (
                          <button
                            type="button"
                            onClick={handleBakeAscendancyIntoSliders}
                            className="rounded border border-stone-700 bg-stone-800 hover:bg-stone-700 px-2 py-1 text-[10px] font-medium text-stone-200 transition"
                          >
                            Bake nudges into sliders &amp; switch to manual weights
                          </button>
                        )}
                      </div>
                    ) : (
                      <p className="text-[11px] text-stone-400">
                        {previewAscendancy} has no active nudges yet — click Customize above to add
                        your own global modifiers for {previewAscendancy}.
                      </p>
                    )}
                  </>
                )}

                {/* Expanded Sparse Nudge Editor */}
                {editingAscendancy && (
                  <div className="rounded-md border border-stone-800 bg-stone-950/90 p-2.5 space-y-3">
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-semibold uppercase tracking-wider text-stone-400">
                          Global Stat Nudges for {previewAscendancy} (-50% to +50%)
                        </span>
                        <button
                          type="button"
                          disabled={activeAscOverride.weightDeltas.length >= ALL_STAT_KEYS.length}
                          onClick={handleAddStatNudge}
                          className="inline-flex items-center gap-1 rounded border border-emerald-500/40 bg-emerald-500/15 hover:bg-emerald-500/25 disabled:opacity-40 px-2 py-0.5 text-[10px] font-semibold text-emerald-200 transition"
                        >
                          <Plus className="w-3 h-3" />
                          Add Stat Nudge
                        </button>
                      </div>

                      {activeAscOverride.weightDeltas.length === 0 ? (
                        <div className="text-[11px] text-stone-500 italic py-1">
                          No stat nudges yet — click &quot;Add Stat Nudge&quot; to boost or reduce
                          specific stats for {previewAscendancy}.
                        </div>
                      ) : (
                        <div className="space-y-1.5">
                          {activeAscOverride.weightDeltas.map((nudge, idx) => {
                            const usedOther = new Set(
                              activeAscOverride.weightDeltas
                                .filter((_, i) => i !== idx)
                                .map((d) => d.key)
                            );
                            const pct = Math.round(nudge.delta * 100);
                            return (
                              <div
                                key={`${nudge.key}-${idx}`}
                                className="flex items-center gap-2 rounded border border-stone-800 bg-stone-900/70 px-2 py-1"
                              >
                                <select
                                  value={nudge.key}
                                  onChange={(e) => {
                                    const nextKey = e.target.value as keyof StatWeights;
                                    const nextDeltas = activeAscOverride.weightDeltas.map((d, i) =>
                                      i === idx ? { ...d, key: nextKey } : d
                                    );
                                    updateCurrentAscOverride({
                                      ...activeAscOverride,
                                      weightDeltas: nextDeltas,
                                    });
                                  }}
                                  className="w-36 rounded border border-stone-700 bg-stone-950 px-1.5 py-0.5 text-[11px] text-stone-200"
                                >
                                  {ALL_STAT_KEYS.filter(
                                    (k) => k === nudge.key || !usedOther.has(k)
                                  ).map((k) => (
                                    <option key={k} value={k}>
                                      {STAT_WEIGHT_LABELS[k]}
                                    </option>
                                  ))}
                                </select>
                                <input
                                  type="range"
                                  min={NUDGE_RANGE.min}
                                  max={NUDGE_RANGE.max}
                                  step={0.05}
                                  value={nudge.delta}
                                  onChange={(e) => {
                                    const val = parseFloat(e.target.value);
                                    const nextDeltas = activeAscOverride.weightDeltas.map((d, i) =>
                                      i === idx ? { ...d, delta: val } : d
                                    );
                                    updateCurrentAscOverride({
                                      ...activeAscOverride,
                                      weightDeltas: nextDeltas,
                                    });
                                  }}
                                  className="flex-1 accent-amber-500 h-1.5"
                                />
                                <span
                                  className={`w-11 text-right font-mono text-[11px] font-semibold ${
                                    pct > 0
                                      ? 'text-emerald-300'
                                      : pct < 0
                                        ? 'text-rose-300'
                                        : 'text-stone-400'
                                  }`}
                                >
                                  {pct > 0 ? `+${pct}%` : `${pct}%`}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    const nextDeltas = activeAscOverride.weightDeltas.filter(
                                      (_, i) => i !== idx
                                    );
                                    updateCurrentAscOverride({
                                      ...activeAscOverride,
                                      weightDeltas: nextDeltas,
                                    });
                                  }}
                                  title="Remove nudge"
                                  aria-label={`Remove ${STAT_WEIGHT_LABELS[nudge.key]} nudge`}
                                  className="p-0.5 text-stone-500 hover:text-rose-400"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {/* Special Mechanics Checkboxes */}
                    <div className="space-y-1.5 pt-1 border-t border-stone-800/80">
                      <div className="text-[10px] font-semibold uppercase tracking-wider text-stone-400">
                        Special Mechanics (Optional)
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px] text-stone-300">
                        <label className="inline-flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={Boolean(
                              activeAscOverride.fireResMultiplier &&
                                activeAscOverride.fireResMultiplier > 1
                            )}
                            onChange={(e) =>
                              updateCurrentAscOverride({
                                ...activeAscOverride,
                                fireResMultiplier: e.target.checked ? 1.75 : undefined,
                              })
                            }
                            className="accent-amber-500"
                          />
                          Fire Res 1.75× (Coal Stoker)
                        </label>
                        <label className="inline-flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={Boolean(activeAscOverride.bodyEsAsLife)}
                            onChange={(e) =>
                              updateCurrentAscOverride({
                                ...activeAscOverride,
                                bodyEsAsLife: e.target.checked || undefined,
                              })
                            }
                            className="accent-amber-500"
                          />
                          Body ES → Life (Crimson Power)
                        </label>
                        <label className="inline-flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={Boolean(activeAscOverride.highlightNormalBody)}
                            onChange={(e) =>
                              updateCurrentAscOverride({
                                ...activeAscOverride,
                                highlightNormalBody: e.target.checked || undefined,
                              })
                            }
                            className="accent-amber-500"
                          />
                          Normal Body Base (Masterwork)
                        </label>
                        <label className="inline-flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={Boolean(activeAscOverride.highlightChaosRes)}
                            onChange={(e) =>
                              updateCurrentAscOverride({
                                ...activeAscOverride,
                                highlightChaosRes: e.target.checked || undefined,
                              })
                            }
                            className="accent-amber-500"
                          />
                          Highlight Chaos Resistance
                        </label>
                        <label className="inline-flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={Boolean(activeAscOverride.highlightMana)}
                            onChange={(e) =>
                              updateCurrentAscOverride({
                                ...activeAscOverride,
                                highlightMana: e.target.checked || undefined,
                              })
                            }
                            className="accent-amber-500"
                          />
                          Highlight Mana / Mana Regen
                        </label>
                        <label className="inline-flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={Boolean(activeAscOverride.highlightAttributes)}
                            onChange={(e) =>
                              updateCurrentAscOverride({
                                ...activeAscOverride,
                                highlightAttributes: e.target.checked || undefined,
                              })
                            }
                            className="accent-amber-500"
                          />
                          Highlight High Attributes
                        </label>
                        <label className="inline-flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={Boolean(activeAscOverride.highlightSpirit)}
                            onChange={(e) =>
                              updateCurrentAscOverride({
                                ...activeAscOverride,
                                highlightSpirit: e.target.checked || undefined,
                              })
                            }
                            className="accent-amber-500"
                          />
                          Highlight Spirit
                        </label>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Stat Weight Sliders */}
            <div className="space-y-3">
              {WEIGHT_GROUPS.map((group) => (
                <div
                  key={group.title}
                  className="rounded-lg border border-stone-800 bg-stone-900/50 p-3 space-y-2"
                >
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-stone-400">
                    {group.title} Weights
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2">
                    {group.fields.map((f) => {
                      const val = draft.weights[f.key];
                      const ascDelta = resolvedWeights.appliedDeltas.find((d) => d.key === f.key);
                      return (
                        <div key={f.key} className="text-xs">
                          <div className="flex justify-between gap-2 text-[11px]">
                            <span className="text-stone-300 truncate">{f.label}</span>
                            <span className="font-mono text-amber-300 shrink-0">
                              {Math.round(val * 100)}%
                              {ascDelta && (
                                <span
                                  className={`ml-1 ${
                                    ascDelta.diff < 0 ? 'text-rose-300' : 'text-emerald-300'
                                  }`}
                                >
                                  → {Math.round(ascDelta.effective * 100)}%
                                </span>
                              )}
                            </span>
                          </div>
                          <input
                            type="range"
                            min={0}
                            max={1}
                            step={0.05}
                            value={val}
                            onChange={(e) => updateWeight(f.key, parseFloat(e.target.value))}
                            className="w-full accent-amber-500 h-1.5"
                          />
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>

            {/* Export String Output */}
            {exportedCode && (
              <div className="rounded-lg border border-sky-500/40 bg-sky-950/25 p-3 space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-sky-200">
                    Shareable Profile Export String
                  </span>
                  <button
                    type="button"
                    onClick={handleExport}
                    className="inline-flex items-center gap-1 rounded bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/40 px-2 py-0.5 text-[11px] font-medium text-sky-100"
                  >
                    {copied ? <Check className="w-3 h-3 text-emerald-300" /> : <Copy className="w-3 h-3" />}
                    {copied ? 'Copied!' : 'Copy'}
                  </button>
                </div>
                <textarea
                  readOnly
                  rows={3}
                  value={exportedCode}
                  onFocus={(e) => e.currentTarget.select()}
                  className="w-full rounded border border-stone-700 bg-stone-950 p-2 font-mono text-[10px] text-sky-200 focus:outline-none"
                />
              </div>
            )}
          </main>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-stone-800 bg-stone-950 px-4 py-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleExport}
              className="inline-flex items-center gap-1.5 rounded-md border border-sky-500/40 bg-sky-500/15 hover:bg-sky-500/25 px-3 py-1.5 text-xs font-semibold text-sky-200 transition"
            >
              <Share2 className="w-3.5 h-3.5" />
              Export String
            </button>
            {isEditingExistingCustom && (
              <button
                type="button"
                onClick={() => {
                  onDeleteProfile(draft.id);
                  const fallback = allProfiles.find((p) => p.id !== draft.id) ?? BUILTIN_PROFILES[0];
                  handleSelectProfile(fallback);
                }}
                className="inline-flex items-center gap-1 rounded-md border border-rose-500/40 bg-rose-950/30 hover:bg-rose-900/40 px-2.5 py-1.5 text-xs font-medium text-rose-300 transition"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Delete
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-md border border-stone-700 bg-stone-900 hover:bg-stone-800 px-3 py-1.5 text-xs text-stone-300"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSave}
              className="rounded-md bg-amber-500 hover:bg-amber-400 px-4 py-1.5 text-xs font-bold text-stone-950 transition"
            >
              {isEditingExistingCustom ? 'Save Changes' : 'Save as Custom & Use'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
