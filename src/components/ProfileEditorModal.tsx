import React, { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Plus,
  Share2,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  BuildProfile,
  DamageStyle,
  DefenseStyle,
  PoE2Class,
  SkillTag,
  StatWeights,
} from '../types/profile';
import { ALL_WEAPON_CLASSES, getAscendanciesForClass, POE2_CLASSES } from '../engine/classes';
import { getAscendancyModifier, resolveEffectiveWeights } from '../engine/ascendancies';
import { BUILTIN_PROFILES } from '../engine/profiles';
import { exportProfileToString } from '../engine/profileCodec';

const DAMAGE_STYLES: { id: DamageStyle; label: string }[] = [
  { id: 'physical_attack', label: 'Physical Attack' },
  { id: 'elemental_attack', label: 'Elemental Attack' },
  { id: 'hybrid_melee_ele', label: 'Hybrid Phys + Ele Attack' },
  { id: 'spell_caster', label: 'Spellcaster' },
  { id: 'minion', label: 'Minion Army' },
  { id: 'dot_chaos', label: 'Chaos / DoT Caster' },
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
      { key: 'attributes', label: 'Attributes' },
      { key: 'leechAndSustain', label: 'Leech & Regen' },
    ],
  },
];

interface ProfileEditorModalProps {
  activeProfile: BuildProfile;
  customProfiles: BuildProfile[];
  currentClass: PoE2Class;
  currentAscendancy: string;
  onSaveProfile: (profile: BuildProfile) => void;
  onDeleteProfile: (profileId: string) => void;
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
  currentClass,
  currentAscendancy,
  onSaveProfile,
  onDeleteProfile,
  onOpenImport,
  onClose,
}) => {
  const [selectedId, setSelectedId] = useState<string>(activeProfile.id);
  const [draft, setDraft] = useState<BuildProfile>(() =>
    makeDraftFrom(activeProfile, !activeProfile.isCustom, currentClass, currentAscendancy)
  );
  const [exportedCode, setExportedCode] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const allProfiles = useMemo(
    () => [...customProfiles, ...BUILTIN_PROFILES],
    [customProfiles]
  );

  const isEditingExistingCustom = customProfiles.some((p) => p.id === draft.id);
  const ascendancies = getAscendanciesForClass(draft.suggestedClass ?? 'Any');
  const previewAscendancy = draft.suggestedAscendancy?.trim() || currentAscendancy?.trim() || '';
  const rawAscMod = getAscendancyModifier(previewAscendancy);
  const resolvedWeights = useMemo(
    () => resolveEffectiveWeights(draft, previewAscendancy),
    [draft, previewAscendancy]
  );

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
    const code = exportProfileToString(draft);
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
    onSaveProfile(cleaned);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-3">
      <div className="w-full max-w-4xl max-h-[92vh] flex flex-col rounded-xl border border-stone-700 bg-stone-950 text-stone-100 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between gap-2 border-b border-stone-800 bg-stone-950 px-4 py-3">
          <div className="flex items-center gap-2">
            <SlidersHorizontal className="w-4 h-4 text-amber-400" />
            <div>
              <h2 className="text-sm font-bold text-amber-300">Playstyle Profile Editor</h2>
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
                  placeholder="Optional summary shown to users / AI Coach"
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
                  Optional Suggested Class (for Export)
                </label>
                <select
                  value={draft.suggestedClass ?? 'Any'}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      suggestedClass: e.target.value as PoE2Class,
                      suggestedAscendancy: '',
                    })
                  }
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
                  Optional Suggested Ascendancy
                </label>
                <select
                  value={draft.suggestedAscendancy ?? ''}
                  disabled={ascendancies.length === 0}
                  onChange={(e) =>
                    setDraft({ ...draft, suggestedAscendancy: e.target.value })
                  }
                  className="w-full rounded border border-stone-700 bg-stone-900 px-2.5 py-1.5 text-xs text-stone-100 disabled:opacity-40"
                >
                  <option value="">None / Pre-Ascendancy</option>
                  {ascendancies.map((a) => (
                    <option key={a} value={a}>
                      {a}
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

            {/* Ascendancy Modifier Layer Transparency & Control */}
            <div className="rounded-lg border border-stone-800 bg-stone-900/60 p-3 space-y-2 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-300">
                    Ascendancy Modifier Layer
                  </span>
                  {previewAscendancy && (
                    <span className="rounded bg-amber-500/15 border border-amber-400/30 px-1.5 py-0.5 text-[10px] font-medium text-amber-200">
                      Previewing: {previewAscendancy}
                    </span>
                  )}
                </div>
                <label className="inline-flex items-center gap-1.5 text-[11px] text-stone-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={!draft.disableAscendancyModifiers}
                    onChange={(e) =>
                      setDraft({ ...draft, disableAscendancyModifiers: !e.target.checked })
                    }
                    className="accent-amber-500"
                  />
                  Apply automatic Ascendancy nudges
                </label>
              </div>

              {rawAscMod ? (
                <div className="space-y-1.5">
                  <p className="text-[11px] text-stone-400">{rawAscMod.summary}</p>
                  <div className="flex flex-wrap gap-1">
                    {rawAscMod.weightDeltas.map((wd) => (
                      <span
                        key={wd.key}
                        className={`rounded border px-1.5 py-0.5 text-[10px] font-medium ${
                          draft.disableAscendancyModifiers
                            ? 'border-stone-800 bg-stone-950 text-stone-500 line-through'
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
                        draft.disableAscendancyModifiers ? 'text-stone-500 line-through' : 'text-amber-200/90'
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
                      Bake these nudges into sliders &amp; switch to manual weights
                    </button>
                  )}
                </div>
              ) : (
                <p className="text-[11px] text-stone-400">
                  {previewAscendancy
                    ? `${previewAscendancy} uses standard playstyle stat weights (no special gear overrides).`
                    : 'Ascendancies with unique gear scaling (Blood Mage, Smith of Kitava, Acolyte of Chayula, Stormweaver, Gemling, Infernalist, Spirit Walker, Pathfinder) automatically nudge weights on top of these sliders unless unchecked above.'}
                </p>
              )}
            </div>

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
                                <span className="text-emerald-300 ml-1">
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
