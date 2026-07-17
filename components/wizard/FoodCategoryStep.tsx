"use client";

import Chip from "./Chip";
import type { FoodCategory } from "@/lib/types";
import { FOOD_CATEGORY_LABELS, FOOD_CATEGORY_ORDER } from "@/lib/types";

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
    <div className="mt-8 pt-6 border-t border-[var(--line)]">
      <h2 className="text-xs tracking-wider text-muted mb-1">食べたいもの</h2>
      <p className="text-xs text-muted mb-4">
        複数選択可。選んだジャンルのお店だけ提案します
      </p>
      <div className="grid grid-cols-2 gap-2.5">
        {FOOD_CATEGORY_ORDER.map((category) => (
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
  );
}
