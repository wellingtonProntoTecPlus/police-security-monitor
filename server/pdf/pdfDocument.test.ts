import { describe, expect, it } from "vitest";
import { PdfDocument, measureText, toWinAnsi, wrapText } from "./pdfDocument";

describe("gerador de PDF", () => {
  it("mede texto com as métricas Helvetica", () => {
    expect(measureText("1234", "regular", 10)).toBeCloseTo(22.24, 2);
    expect(measureText("1234", "bold", 10)).toBeCloseTo(22.24, 2);
    expect(measureText("i", "regular", 10)).toBeCloseTo(2.22, 2);
    expect(measureText("", "regular", 10)).toBe(0);
  });

  it("converte acentos para WinAnsi e substitui caracteres tipográficos", () => {
    expect(toWinAnsi("Relatório — ação “teste” …")).toBe('Relatório - ação "teste" ...');
    expect(toWinAnsi("Ação/Ç")).toBe("Ação/Ç");
    expect(toWinAnsi("emoji 😀")).toBe("emoji ?");
  });

  it("quebra texto respeitando largura e palavras maiores que a coluna", () => {
    const lines = wrapText("Porta principal do depósito com sensor de presença", 80, "regular", 8);
    expect(lines.length).toBeGreaterThan(1);
    for (const line of lines) expect(measureText(line, "regular", 8)).toBeLessThanOrEqual(80);

    const longWord = wrapText("Supercalifragilisticexpialidocious", 40, "regular", 8);
    expect(longWord.length).toBeGreaterThan(1);
    expect(longWord.join("")).toBe("Supercalifragilisticexpialidocious");
  });

  it("gera PDF com múltiplas páginas, cabeçalho repetido e total de páginas resolvido", () => {
    const doc = new PdfDocument({
      title: "Teste",
      drawPageHeader: (document) => {
        document.text("Cabeçalho repetido", 36, document.pageHeight - 40, { font: "bold", size: 10 });
        document.y = document.pageHeight - 60;
      },
      drawPageFooter: (document, pageNumber) => {
        document.textRight(`Página ${pageNumber} de {{TOTAL_PAGES}}`, document.pageWidth - 36, 30, { size: 7 });
      },
    });
    for (let index = 0; index < 90; index += 1) {
      doc.ensureSpace(16);
      doc.text(`Linha de teste ${index + 1} com acentuação ção`, 36, doc.y - 10, { size: 9 });
      doc.y -= 16;
    }
    const buffer = doc.toBuffer();
    const text = buffer.toString("latin1");
    const pages = (text.match(/\/Type \/Page\b/g) || []).length;

    expect(pages).toBeGreaterThan(1);
    expect(text).toContain(`Página ${pages} de ${pages}`);
    expect(text).toContain("Página 1 de");
    expect((text.match(/Cabeçalho repetido/g) || []).length).toBe(pages);
    expect(text).not.toContain("{{TOTAL_PAGES}}");
    expect(text).toContain("Linha de teste 90 com acentuação ção");
  });

  it("escapa parênteses e barras no conteúdo", () => {
    const doc = new PdfDocument({});
    doc.text("Empresa (filial) \\ teste", 36, 700, { size: 9 });
    const text = doc.toBuffer().toString("latin1");
    expect(text).toContain("Empresa \\(filial\\) \\\\ teste");
  });
});
