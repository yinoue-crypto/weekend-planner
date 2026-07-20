"use client";

import type { AgeGroup, FamilyProfile } from "@/lib/types";
import { AGE_LABELS } from "@/lib/types";

type Props = {
  family: FamilyProfile;
  onChange: (family: FamilyProfile) => void;
};

const AGE_ICONS: Record<AgeGroup, string> = {
  baby: "👶",
  toddler: "🧒",
  elementary: "🎒",
  teen: "🧑",
  adult: "🧑‍🦱",
};

const AGE_OPTIONS: AgeGroup[] = ["adult", "teen", "elementary", "toddler", "baby"];

export default function FamilyStep({ family, onChange }: Props) {
  const counts: Record<AgeGroup, number> = {
    adult: 0,
    teen: 0,
    elementary: 0,
    toddler: 0,
    baby: 0,
  };
  for (const m of family.members) counts[m.ageGroup]++;

  function setCount(age: AgeGroup, delta: number) {
    const next = Math.max(0, Math.min(9, counts[age] + delta));
    const members: FamilyProfile["members"] = [];
    for (const a of AGE_OPTIONS) {
      const c = a === age ? next : counts[a];
      for (let i = 0; i < c; i++) members.push({ ageGroup: a });
    }
    onChange({ members });
  }

  return (
    <div className="space-y-3">
      {AGE_OPTIONS.map((age) => (
        <div
          key={age}
          className="flex items-center gap-3 rounded-2xl border border-[var(--line)] bg-[var(--surface)] px-4 py-3"
        >
          <span className="text-3xl" aria-hidden>
            {AGE_ICONS[age]}
          </span>
          <div className="flex-1">
            <div className="font-semibold text-[var(--ink)]">
              {AGE_LABELS[age]}
            </div>
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setCount(age, -1)}
              disabled={counts[age] === 0}
              className="inline-flex items-center justify-center min-h-11 min-w-11 h-11 w-11 rounded-full bg-[var(--surface-muted)] text-[var(--ink)] disabled:opacity-30 text-xl font-bold active:scale-95"
              aria-label={`${AGE_LABELS[age]}を1人減らす`}
            >
              −
            </button>
            <span className="w-6 text-center text-xl font-bold text-[var(--ink)]">
              {counts[age]}
            </span>
            <button
              type="button"
              onClick={() => setCount(age, +1)}
              className="inline-flex items-center justify-center min-h-11 min-w-11 h-11 w-11 rounded-full bg-[var(--accent)] text-[#f7faf9] text-xl font-bold active:scale-95"
              aria-label={`${AGE_LABELS[age]}を1人増やす`}
            >
              +
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}
