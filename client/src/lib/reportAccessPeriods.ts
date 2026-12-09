import type { AccessReportPeriod } from "@shared/reportCenter";

export type { AccessReportPeriod };

/** Data de hoje no fuso da operação, no formato YYYY-MM-DD. */
export function saoPauloDateKey(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const value = (type: string) => parts.find((part) => part.type === type)?.value || "";
  return `${value("year")}-${value("month")}-${value("day")}`;
}

/** Soma dias a uma chave YYYY-MM-DD sem depender do fuso do navegador. */
export function shiftDateKey(dateKey: string, days: number) {
  const date = new Date(`${dateKey}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** Intervalo do preset. A semana começa na segunda-feira e termina hoje. */
export function accessPeriodRange(period: AccessReportPeriod, todayKey = saoPauloDateKey()) {
  if (period === "day") return { dateFrom: todayKey, dateTo: todayKey };
  if (period === "week") {
    const weekday = new Date(`${todayKey}T12:00:00Z`).getUTCDay();
    const daysSinceMonday = (weekday + 6) % 7;
    return { dateFrom: shiftDateKey(todayKey, -daysSinceMonday), dateTo: todayKey };
  }
  if (period === "month") return { dateFrom: `${todayKey.slice(0, 7)}-01`, dateTo: todayKey };
  return null;
}
