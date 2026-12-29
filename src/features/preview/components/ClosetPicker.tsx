"use client";

import type { GarmentSlot } from "../garments/manifest";

export type ClosetChoice = { id: string; name: string; shape: string; color: string };
export type ClosetSection = {
  slot: GarmentSlot;
  label: string;
  choices: ClosetChoice[];
  /** True when nothing owned fits this slot, so sample clothes are offered. */
  examples: boolean;
  selectedId: string | null;
};

type ClosetPickerProps = {
  sections: ClosetSection[];
  onSelect: (slot: GarmentSlot, choiceId: string | null) => void;
};

const choiceStyle = (selected: boolean) =>
  `flex items-center gap-2 rounded-xl border px-3 py-2 text-left text-sm transition ${
    selected ? "border-accent bg-accent-soft text-ink" : "border-border bg-white text-ink hover:border-accent/50"
  }`;

export default function ClosetPicker({ sections, onSelect }: ClosetPickerProps) {
  return (
    <div className="flex flex-col gap-5">
      {sections.map(({ slot, label, choices, examples, selectedId }) => (
        <div key={slot} role="group" aria-labelledby={`closet-${slot}`} className="flex flex-col gap-2">
          <div className="flex items-baseline justify-between gap-2">
            <h3 id={`closet-${slot}`} className="text-sm font-semibold text-ink">{label}</h3>
            {examples && <span className="text-xs text-muted">Examples, not in your wardrobe</span>}
          </div>
          <div className="flex max-h-52 flex-wrap gap-2 overflow-y-auto">
            <button type="button" aria-pressed={selectedId === null} onClick={() => onSelect(slot, null)} className={choiceStyle(selectedId === null)}>None</button>
            {choices.map((choice) => (
              <button type="button" key={choice.id} aria-pressed={selectedId === choice.id} onClick={() => onSelect(slot, choice.id)} title={choice.shape} className={choiceStyle(selectedId === choice.id)}>
                <span aria-hidden="true" className="h-4 w-4 shrink-0 rounded-full border border-ink/20" style={{ backgroundColor: choice.color }} />
                {choice.name}
              </button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
