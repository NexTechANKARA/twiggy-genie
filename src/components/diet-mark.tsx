import type { Diet, VegType } from "@/services/rules";

const COLORS = { veg: "#0b7a3b", jain: "#0b7a3b", egg: "#b97f00", eggetarian: "#b97f00", nonveg: "#a3271b" };

/** The mark printed on every food packet in India: a dot for veg, a triangle for non-veg. */
export function DietMark({ type, size = 20 }: { type: Diet | VegType; size?: number }) {
  const color = COLORS[type];
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" aria-hidden className="shrink-0">
      <rect x="1" y="1" width="18" height="18" rx="2" fill="white" stroke={color} strokeWidth="2" />
      {type === "nonveg" && <path d="M10 5 15 14.5H5Z" fill={color} />}
      {type === "jain" && <path d="M5 15C4.500 8 8 5 15 5 15.500 12 12 15.500 5 15Z" fill={color} />}
      {type !== "nonveg" && type !== "jain" && <circle cx="10" cy="10" r="4.500" fill={color} />}
    </svg>
  );
}
