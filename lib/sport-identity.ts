const FOOTBALL_ALIASES = ["Football", "Soccer", "Football (Soccer)"] as const;
const footballKeys = new Set(FOOTBALL_ALIASES.map(label => label.toLowerCase()));

export function normalizeSportLabel(sport: string | null | undefined): string {
  const value = sport?.trim();
  if (!value) return "Mixed";
  return footballKeys.has(value.toLowerCase()) ? "Football" : value;
}

export function getSportFilterAliases(sport: string): string[] {
  return footballKeys.has(sport.trim().toLowerCase()) ? [...FOOTBALL_ALIASES] : [sport.trim()];
}
