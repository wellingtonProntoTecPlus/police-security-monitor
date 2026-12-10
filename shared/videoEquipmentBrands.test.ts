import { describe, expect, it } from "vitest";
import { VIDEO_EQUIPMENT_BRANDS } from "./videoEquipmentBrands";

describe("video equipment brands", () => {
  it("offers the requested camera and recorder brands", () => {
    expect(VIDEO_EQUIPMENT_BRANDS).toEqual(expect.arrayContaining([
      "Hilook",
      "Ezviz",
      "JFL",
      "TP-Link",
      "Dahua",
      "Geovision",
      "Ekasa",
      "Ubiquiti",
    ]));
  });

  it("keeps the existing brands and has no duplicates", () => {
    expect(VIDEO_EQUIPMENT_BRANDS).toEqual(expect.arrayContaining(["Intelbras", "Hikvision"]));
    expect(new Set(VIDEO_EQUIPMENT_BRANDS).size).toBe(VIDEO_EQUIPMENT_BRANDS.length);
  });
});
