import type { Child } from "@/lib/types";

interface Props {
  childList: Child[];
  selectedId: number | null;
  onSelect: (id: number) => void;
  allOption?: { selected: boolean; onSelect: () => void };
  className?: string;
}

/** Row of toggle buttons for choosing a child, with an optional leading "All" choice. */
export function ChildPicker({ childList, selectedId, onSelect, allOption, className = "" }: Props) {
  return (
    <div className={`flex gap-2 flex-wrap ${className}`}>
      {allOption && (
        <button
          aria-pressed={allOption.selected}
          onClick={allOption.onSelect}
          className={`px-3 py-1.5 rounded-xl text-sm font-semibold border transition-colors ${
            allOption.selected
              ? "bg-orange-400 text-white border-orange-400"
              : "bg-white text-gray-500 border-gray-200 hover:border-orange-300"
          }`}
        >
          All
        </button>
      )}
      {childList.map((child) => {
        const isSelected = !allOption?.selected && selectedId === child.id;
        return (
          <button
            key={child.id}
            aria-pressed={isSelected}
            onClick={() => onSelect(child.id)}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-sm font-semibold border transition-colors ${
              isSelected
                ? "text-white border-transparent"
                : "bg-white text-gray-600 border-gray-200 hover:border-orange-300"
            }`}
            style={isSelected ? { backgroundColor: child.color, borderColor: child.color } : undefined}
          >
            <span>{child.avatar}</span>
            {child.name}
          </button>
        );
      })}
    </div>
  );
}
