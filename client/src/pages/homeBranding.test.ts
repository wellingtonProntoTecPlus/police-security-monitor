import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const homeSource = readFileSync(new URL("./Home.tsx", import.meta.url), "utf8");
const logoSource = readFileSync(new URL("../components/PoliceCentralLogo.tsx", import.meta.url), "utf8");

describe("branding da página inicial", () => {
  it("usa a marca vetorial do Police Central na landing pública", () => {
    expect(homeSource).toContain("PoliceCentralLogo");
    expect(homeSource).toContain('href="/login"');
    expect(homeSource).not.toContain("/manus-storage/police-logo_4726d461.png");
    expect(logoSource).toContain("Police Central");
    expect(logoSource).toContain("SECURITY &amp; MONITORING");
  });
});
