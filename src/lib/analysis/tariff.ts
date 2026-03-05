import { TariffBand, TariffProfile, tariffProfileSchema } from "@/lib/analysis/contracts";
import { round } from "@/lib/utils";

const DEFAULT_TARIFF_PROFILE_ID = "default-cfe-like";

export function createDefaultTariffProfile(): TariffProfile {
  return tariffProfileSchema.parse({
    id: DEFAULT_TARIFF_PROFILE_ID,
    name: "Default industrial schedule",
    timezone: "America/Mexico_City",
    createdAtIso: new Date().toISOString(),
    seasonRules: [],
    bands: [
      {
        id: "base",
        name: "Base",
        start: "00:00",
        end: "06:00",
        rate: 1.95,
        dayType: "all",
        isExpensive: false,
      },
      {
        id: "intermediate",
        name: "Intermediate",
        start: "06:00",
        end: "18:00",
        rate: 2.65,
        dayType: "all",
        isExpensive: false,
      },
      {
        id: "peak",
        name: "Peak",
        start: "18:00",
        end: "22:00",
        rate: 4.25,
        dayType: "weekday",
        isExpensive: true,
      },
      {
        id: "night",
        name: "Night",
        start: "22:00",
        end: "24:00",
        rate: 2.2,
        dayType: "all",
        isExpensive: false,
      },
    ],
  });
}

function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

function getLocalParts(date: Date, timezone: string): {
  weekday: number;
  minutes: number;
} {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });

  const parts = formatter.formatToParts(date);
  const weekdayToken = parts.find((part) => part.type === "weekday")?.value ?? "Mon";
  const hour = Number(parts.find((part) => part.type === "hour")?.value ?? "0");
  const minute = Number(parts.find((part) => part.type === "minute")?.value ?? "0");

  const weekdayMap: Record<string, number> = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
  };

  return {
    weekday: weekdayMap[weekdayToken] ?? 1,
    minutes: hour * 60 + minute,
  };
}

function matchesBandWindow(minutes: number, band: TariffBand): boolean {
  const start = toMinutes(band.start);
  const end = toMinutes(band.end === "24:00" ? "23:59" : band.end);

  if (start <= end) {
    return minutes >= start && minutes <= end;
  }

  return minutes >= start || minutes <= end;
}

function matchesDayType(weekday: number, dayType: TariffBand["dayType"]): boolean {
  if (dayType === "all") {
    return true;
  }

  const isWeekend = weekday === 0 || weekday === 6;
  return dayType === "weekend" ? isWeekend : !isWeekend;
}

export function resolveTariffBand(date: Date, profile: TariffProfile): TariffBand {
  const { weekday, minutes } = getLocalParts(date, profile.timezone);
  const month = Number(
    new Intl.DateTimeFormat("en-US", {
      timeZone: profile.timezone,
      month: "2-digit",
    }).format(date),
  );

  const season = profile.seasonRules.find((rule) => rule.months.includes(month));
  const allowedBandIds = season ? new Set(season.bandIds) : null;
  const candidateBands = allowedBandIds
    ? profile.bands.filter((band) => allowedBandIds.has(band.id))
    : profile.bands;

  const matched = candidateBands.find(
    (band) => matchesDayType(weekday, band.dayType) && matchesBandWindow(minutes, band),
  );

  return matched ?? candidateBands[0] ?? profile.bands[0];
}

export function groupCostUsage(
  entries: Array<{ timestampIso: string; kwh: number }>,
  profile: TariffProfile,
): Array<{ bandId: string; bandName: string; kwh: number; cost: number; intervals: number }> {
  const usage = new Map<string, { bandName: string; kwh: number; cost: number; intervals: number }>();

  for (const entry of entries) {
    const date = new Date(entry.timestampIso);
    const band = resolveTariffBand(date, profile);
    const current = usage.get(band.id) ?? {
      bandName: band.name,
      kwh: 0,
      cost: 0,
      intervals: 0,
    };

    current.kwh += entry.kwh;
    current.cost += entry.kwh * band.rate;
    current.intervals += 1;
    usage.set(band.id, current);
  }

  return Array.from(usage.entries()).map(([bandId, stats]) => ({
    bandId,
    bandName: stats.bandName,
    kwh: round(stats.kwh, 4),
    cost: round(stats.cost, 4),
    intervals: stats.intervals,
  }));
}

export { DEFAULT_TARIFF_PROFILE_ID };
