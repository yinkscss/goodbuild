/** Public product choices, not provider/model names. Expert is not an ordinary builder route. */
export const MODEL_MODES = ["auto", "fast", "advanced"] as const;
export type ModelMode = typeof MODEL_MODES[number];

export function modelMode(value: unknown): ModelMode {
  return value === "fast" || value === "advanced" ? value : "auto";
}
