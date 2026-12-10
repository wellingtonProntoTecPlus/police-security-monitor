import { describe, expect, it } from "vitest";
import { buildCompatecZoneConfigurationFrames, getCompatecZoneActionLabel, getCompatecZoneArmMode } from "./compatecZoneConfiguration";

describe("configuração de zonas Compatec", () => {
  it("classifica Arme Parcial quando há arme com ao menos um setor anulado", () => {
    expect(getCompatecZoneArmMode([
      { zoneNumber: 1, armState: "armed", bypassState: "annulled" },
      { zoneNumber: 2, armState: "armed", bypassState: "restored" },
    ])).toBe("partial");
    expect(getCompatecZoneActionLabel([
      { zoneNumber: 1, armState: "armed", bypassState: "annulled" },
      { zoneNumber: 2, armState: "armed", bypassState: "restored" },
    ])).toBe("Arme Parcial via PoliceCentral");
  });

  it("não confunde Arme total nem alteração apenas de bypass com Arme Parcial", () => {
    expect(getCompatecZoneArmMode([{ zoneNumber: 1, armState: "armed", bypassState: "restored" }])).toBe("armed");
    expect(getCompatecZoneArmMode([{ zoneNumber: 1, bypassState: "annulled" }])).toBeUndefined();
    expect(getCompatecZoneArmMode([])).toBeUndefined();
  });

  it("mantém os quadros AK2→AK1 do Arme Parcial", () => {
    const frames = buildCompatecZoneConfigurationFrames([
      { zoneNumber: 1, armState: "armed", bypassState: "annulled" },
      { zoneNumber: 2, armState: "armed", bypassState: "restored" },
    ]);
    expect(frames[0]).toContain("MB=AK2[0088,0088,");
    expect(frames[1]).toContain("MB=AK1[0088,0080,");
    expect(frames.join("")).not.toContain("AK4");
  });
});
