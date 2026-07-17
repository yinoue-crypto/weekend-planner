"use client";

import Chip from "./Chip";
import type { FoodCategory } from "@/lib/types";
import { FOOD_CATEGORY_GROUPS, FOOD_CATEGORY_LABELS } from "@/lib/types";

type Props = {
  selected: FoodCategory[];
  onChange: (categories: FoodCategory[]) => void;
};

export default function FoodCategoryStep({ selected, onChange }: Props) {
  function toggle(category: FoodCategory) {
    if (selected.includes(category)) {
      onChange(selected.filter((c) => c !== category));
    } else {
      onChange([...selected, category]);
    }
  }

  return (
    <div className="mt-8 pt-6 border-t border-[var(--line)] space-y-6">
      <div>
        <h2 className="text-xs tracking-wider text-muted mb-1">食べたいもの</h2>
        <p className="text-xs text-muted">
          複数選択可。全国共通のジャンルから選べます
        </p>
      </div>

      {FOOD_CATEGORY_GROUPS.map((group) => (
        <div key={group.title}>
          <h3 className="text-xs tracking-wider text-muted mb-2.5">{group.title}</h3>
          <div className="grid grid-cols-2 gap-2.5">
            {group.categories.map((category) => (
              <Chip
                key={category}
                selected={selected.includes(category)}
                onClick={() => toggle(category)}
              >
                {FOOD_CATEGORY_LABELS[category]}
              </Chip>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
