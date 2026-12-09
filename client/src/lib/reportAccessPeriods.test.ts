import { describe, expect, it } from "vitest";
import { accessPeriodRange, saoPauloDateKey, shiftDateKey } from "./reportAccessPeriods";

describe("períodos do relatório de acessos", () => {
  it("usa o dia atual no fuso de São Paulo", () => {
    expect(saoPauloDateKey(new Date("2026-12-09T02:00:00Z"))).toBe("2026-12-08");
    expect(saoPauloDateKey(new Date("2026-12-09T03:00:00Z"))).toBe("2026-12-09");
  });

  it("preserva a data ao somar dias, inclusive na virada do mês", () => {
    expect(shiftDateKey("2026-03-01", -1)).toBe("2026-02-28");
    expect(shiftDateKey("2026-12-31", 1)).toBe("2027-01-01");
  });

  it("aplica Dia, Semana e Mês com a semana começando na segunda-feira", () => {
    expect(accessPeriodRange("day", "2026-12-09")).toEqual({ dateFrom: "2026-12-09", dateTo: "2026-12-09" });
    expect(accessPeriodRange("week", "2026-12-09")).toEqual({ dateFrom: "2026-12-07", dateTo: "2026-12-09" });
    expect(accessPeriodRange("month", "2026-12-09")).toEqual({ dateFrom: "2026-12-01", dateTo: "2026-12-09" });
    expect(accessPeriodRange("custom", "2026-12-09")).toBeNull();
  });
});
