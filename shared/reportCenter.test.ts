import { describe, expect, it } from "vitest";
import { REPORT_COLUMNS, REPORT_KIND_LABEL, REPORT_STATUS_FILTER, formatReportDuration } from "./reportCenter";

describe("relatório de acessos", () => {
  it("expõe as informações de entrada e saída por usuário", () => {
    const keys = REPORT_COLUMNS.access.map((column) => column.key);
    expect(REPORT_KIND_LABEL.access).toBe("Acessos de usuários");
    expect(keys).toEqual([
      "userName", "role", "firstLogin", "firstLogout", "lastLogin", "lastLogout",
      "sessions", "connectedTime", "status",
    ]);
    expect(REPORT_STATUS_FILTER.access).toEqual([]);
  });

  it("formata o tempo conectado de forma legível", () => {
    expect(formatReportDuration(0)).toBe("menos de 1 min");
    expect(formatReportDuration(90)).toBe("1min");
    expect(formatReportDuration(3_661)).toBe("1h 1min");
    expect(formatReportDuration(90_061)).toBe("1d 1h 1min");
  });
});
