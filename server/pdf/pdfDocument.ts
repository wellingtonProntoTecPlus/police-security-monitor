/**
 * Gerador de PDF mínimo, sem dependências externas.
 *
 * O servidor da central não pode depender de Chromium nem de bibliotecas
 * nativas para emitir o relatório; este módulo escreve PDF 1.4 usando as
 * fontes padrão Helvetica/Helvetica-Bold (presentes em qualquer leitor) com
 * codificação WinAnsi, o que cobre todo o português.
 *
 * Recursos: texto com quebra de linha, linhas, retângulos preenchidos,
 * cabeçalho/rodapé repetidos por página, numeração "Página X de Y" e
 * controle de quebra de página pelos componentes do relatório.
 */

export type PdfFontName = "regular" | "bold";

export type PdfTextOptions = {
  font?: PdfFontName;
  size?: number;
  color?: string;
};

const PAGE_WIDTH = 595.28; // A4 retrato
const PAGE_HEIGHT = 841.89;

const FONT_RESOURCES: Record<PdfFontName, string> = { regular: "/F1", bold: "/F2" };

// Métricas AFM das fontes padrão (unidades por 1000 pontos).
const HELVETICA_WIDTHS: Record<string, number> = {
  " ": 278, "!": 278, '"': 355, "#": 556, $: 556, "%": 889, "&": 667, "'": 191, "(": 333, ")": 333, "*": 389, "+": 584, ",": 278, "-": 333, ".": 278, "/": 278,
  "0": 556, "1": 556, "2": 556, "3": 556, "4": 556, "5": 556, "6": 556, "7": 556, "8": 556, "9": 556, ":": 278, ";": 278, "<": 584, "=": 584, ">": 584, "?": 556, "@": 1015,
  A: 667, B: 667, C: 722, D: 722, E: 667, F: 611, G: 778, H: 722, I: 278, J: 500, K: 667, L: 556, M: 833, N: 722, O: 778, P: 667, Q: 778, R: 722, S: 667, T: 611, U: 722, V: 667, W: 944, X: 667, Y: 667, Z: 611,
  "[": 278, "\\": 278, "]": 278, "^": 469, _: 556, "`": 333,
  a: 556, b: 556, c: 500, d: 556, e: 556, f: 278, g: 556, h: 556, i: 222, j: 222, k: 500, l: 222, m: 833, n: 556, o: 556, p: 556, q: 556, r: 333, s: 500, t: 278, u: 556, v: 500, w: 722, x: 500, y: 500, z: 500,
  "{": 334, "|": 260, "}": 334, "~": 584, "°": 400, "·": 278, "º": 365, "ª": 365,
};

const HELVETICA_BOLD_WIDTHS: Record<string, number> = {
  " ": 278, "!": 333, '"': 474, "#": 556, $: 556, "%": 889, "&": 722, "'": 238, "(": 333, ")": 333, "*": 389, "+": 584, ",": 278, "-": 333, ".": 278, "/": 278,
  "0": 556, "1": 556, "2": 556, "3": 556, "4": 556, "5": 556, "6": 556, "7": 556, "8": 556, "9": 556, ":": 333, ";": 333, "<": 584, "=": 584, ">": 584, "?": 611, "@": 975,
  A: 722, B: 722, C: 722, D: 722, E: 667, F: 611, G: 778, H: 722, I: 278, J: 556, K: 722, L: 611, M: 833, N: 722, O: 778, P: 667, Q: 778, R: 722, S: 667, T: 611, U: 722, V: 667, W: 944, X: 667, Y: 667, Z: 611,
  "[": 333, "\\": 278, "]": 333, "^": 584, _: 556, "`": 333,
  a: 556, b: 611, c: 556, d: 611, e: 556, f: 333, g: 611, h: 611, i: 278, j: 278, k: 556, l: 278, m: 889, n: 611, o: 611, p: 611, q: 611, r: 389, s: 556, t: 333, u: 611, v: 556, w: 778, x: 556, y: 556, z: 500,
  "{": 389, "|": 280, "}": 389, "~": 584, "°": 400, "·": 278, "º": 365, "ª": 365,
};

const BASE_LETTER: Record<string, string> = {
  Á: "A", À: "A", Â: "A", Ã: "A", Ä: "A", Å: "A", á: "a", à: "a", â: "a", ã: "a", ä: "a", å: "a",
  Ç: "C", ç: "c", É: "E", È: "E", Ê: "E", Ë: "E", é: "e", è: "e", ê: "e", ë: "e",
  Í: "I", Ì: "I", Î: "I", Ï: "I", í: "i", ì: "i", î: "i", ï: "i",
  Ñ: "N", ñ: "n", Ó: "O", Ò: "O", Ô: "O", Õ: "O", Ö: "O", Ø: "O", ó: "o", ò: "o", ô: "o", õ: "o", ö: "o", ø: "o",
  Ú: "U", Ù: "U", Û: "U", Ü: "U", ú: "u", ù: "u", û: "u", ü: "u", Ý: "Y", ý: "y", ÿ: "y",
  ß: "s", Æ: "A", æ: "a", Œ: "O", œ: "o", "€": "E", "±": "+", "×": "x", "÷": "/",
};

const TYPOGRAPHIC_REPLACEMENTS: Array<[RegExp, string]> = [
  [/[\u2018\u2019\u201A\u201B\u2032]/g, "'"],
  [/[\u201C\u201D\u201E\u201F\u2033]/g, '"'],
  [/[\u2013\u2014\u2015]/g, "-"],
  [/\u2026/g, "..."],
  [/[\u2022\u25CF\u25AA\u00B7]/g, "-"],
  [/[\u00A0\u2007\u202F]/g, " "],
  [/\u2192/g, "->"],
  [/\u00AD/g, "-"],
  [/[\u2122]/g, "(TM)"],
];

function charWidth(font: PdfFontName, char: string) {
  const table = font === "bold" ? HELVETICA_BOLD_WIDTHS : HELVETICA_WIDTHS;
  const direct = table[char];
  if (direct != null) return direct;
  const base = BASE_LETTER[char];
  if (base && table[base] != null) return table[base];
  const code = char.charCodeAt(0);
  if (code <= 255) return table[char] ?? 556;
  return 556;
}

/** Largura do texto em pontos. */
export function measureText(text: string, font: PdfFontName = "regular", size = 10) {
  let total = 0;
  for (const char of String(text ?? "")) total += charWidth(font, char);
  return (total / 1000) * size;
}

/** Converte o texto para WinAnsi (Latin-1), preservando acentos do português. */
export function toWinAnsi(text: string) {
  let normalized = String(text ?? "");
  for (const [pattern, replacement] of TYPOGRAPHIC_REPLACEMENTS) normalized = normalized.replace(pattern, replacement);
  normalized = normalized.normalize("NFC");
  let output = "";
  for (const char of normalized) {
    const code = char.codePointAt(0) ?? 63;
    if (code <= 255) {
      output += char;
      continue;
    }
    const base = BASE_LETTER[char];
    if (base) {
      output += base;
      continue;
    }
    const stripped = char.normalize("NFD").replace(/[\u0300-\u036F]/g, "");
    if (stripped && stripped.codePointAt(0)! <= 255) {
      output += stripped;
      continue;
    }
    output += "?";
  }
  return output;
}

function escapePdfText(text: string) {
  return text.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)").replace(/\r/g, " ");
}

function hexToRgb(color: string): [number, number, number] {
  const match = /^#?([0-9a-f]{6})$/i.exec(color.trim());
  if (!match) return [0, 0, 0];
  const value = parseInt(match[1], 16);
  return [((value >> 16) & 255) / 255, ((value >> 8) & 255) / 255, (value & 255) / 255];
}

function formatNumber(value: number) {
  return Number.isInteger(value) ? String(value) : value.toFixed(3).replace(/0+$/, "").replace(/\.$/, "");
}

export type PdfDocumentOptions = {
  pageWidth?: number;
  pageHeight?: number;
  marginTop?: number;
  marginRight?: number;
  marginBottom?: number;
  marginLeft?: number;
  title?: string;
  /** Desenha o cabeçalho e devolve a altura consumida (já posiciona o cursor). */
  drawPageHeader?: (doc: PdfDocument) => void;
  /** Desenha o rodapé; recebe o número da página corrente (total fica por conta do documento). */
  drawPageFooter?: (doc: PdfDocument, pageNumber: number) => void;
};

/** Divide o texto em linhas que cabem em maxWidth, respeitando quebras explícitas. */
export function wrapText(value: string, maxWidth: number, font: PdfFontName = "regular", size = 9): string[] {
  const paragraphs = toWinAnsi(value ?? "").split(/\r?\n/);
  const lines: string[] = [];
  for (const paragraph of paragraphs) {
    const words = paragraph.split(/\s+/).filter(Boolean);
    if (!words.length) {
      lines.push("");
      continue;
    }
    let line = "";
    for (const word of words) {
      const candidate = line ? `${line} ${word}` : word;
      if (measureText(candidate, font, size) <= maxWidth) {
        line = candidate;
        continue;
      }
      if (line) lines.push(line);
      if (measureText(word, font, size) <= maxWidth) {
        line = word;
        continue;
      }
      // Palavra maior que a coluna: quebra por caractere.
      let chunk = "";
      for (const char of word) {
        if (measureText(chunk + char, font, size) > maxWidth && chunk) {
          lines.push(chunk);
          chunk = char;
        } else {
          chunk += char;
        }
      }
      line = chunk;
    }
    if (line) lines.push(line);
  }
  return lines.length ? lines : [""];
}

export class PdfDocument {
  readonly pageWidth: number;
  readonly pageHeight: number;
  readonly marginTop: number;
  readonly marginRight: number;
  readonly marginBottom: number;
  readonly marginLeft: number;
  private pages: string[][] = [];
  private cursorY = 0;
  private title: string;
  private drawPageHeader?: (doc: PdfDocument) => void;
  private drawPageFooter?: (doc: PdfDocument, pageNumber: number) => void;

  constructor(options: PdfDocumentOptions = {}) {
    this.pageWidth = options.pageWidth ?? PAGE_WIDTH;
    this.pageHeight = options.pageHeight ?? PAGE_HEIGHT;
    this.marginTop = options.marginTop ?? 36;
    this.marginRight = options.marginRight ?? 36;
    this.marginBottom = options.marginBottom ?? 36;
    this.marginLeft = options.marginLeft ?? 36;
    this.title = options.title ?? "Relatório";
    this.drawPageHeader = options.drawPageHeader;
    this.drawPageFooter = options.drawPageFooter;
  }

  get y() {
    return this.cursorY;
  }

  set y(value: number) {
    this.cursorY = value;
  }

  get contentWidth() {
    return this.pageWidth - this.marginLeft - this.marginRight;
  }

  get contentBottom() {
    return this.marginBottom;
  }

  get pageCount() {
    return this.pages.length;
  }

  addPage() {
    this.pages.push([]);
    this.cursorY = this.pageHeight - this.marginTop;
    this.drawPageHeader?.(this);
    this.drawPageFooter?.(this, this.pages.length);
    return this;
  }

  /** Garante espaço vertical; cria nova página (com cabeçalho/rodapé) quando necessário. */
  ensureSpace(height: number) {
    if (this.pages.length === 0) this.addPage();
    if (this.cursorY - height < this.contentBottom) {
      this.addPage();
      return true;
    }
    return false;
  }

  private current() {
    if (this.pages.length === 0) this.addPage();
    return this.pages[this.pages.length - 1];
  }

  text(value: string, x: number, y: number, options: PdfTextOptions = {}) {
    const font = options.font ?? "regular";
    const size = options.size ?? 9;
    const color = hexToRgb(options.color ?? "#111827");
    const content = toWinAnsi(value);
    if (!content) return this;
    this.current().push(
      `BT ${formatNumber(color[0])} ${formatNumber(color[1])} ${formatNumber(color[2])} rg /${FONT_RESOURCES[font].slice(1)} ${formatNumber(size)} Tf 1 0 0 1 ${formatNumber(x)} ${formatNumber(y)} Tm (${escapePdfText(content)}) Tj ET`,
    );
    return this;
  }

  textRight(value: string, right: number, y: number, options: PdfTextOptions = {}) {
    return this.text(value, right - measureText(value, options.font ?? "regular", options.size ?? 9), y, options);
  }

  textCenter(value: string, center: number, y: number, options: PdfTextOptions = {}) {
    return this.text(value, center - measureText(value, options.font ?? "regular", options.size ?? 9) / 2, y, options);
  }

  line(x1: number, y1: number, x2: number, y2: number, options: { color?: string; width?: number } = {}) {
    const color = hexToRgb(options.color ?? "#E5E7EB");
    this.current().push(
      `${formatNumber(options.width ?? 0.6)} w ${formatNumber(color[0])} ${formatNumber(color[1])} ${formatNumber(color[2])} RG ${formatNumber(x1)} ${formatNumber(y1)} m ${formatNumber(x2)} ${formatNumber(y2)} l S`,
    );
    return this;
  }

  rect(x: number, y: number, width: number, height: number, options: { fill?: string; stroke?: string; lineWidth?: number } = {}) {
    const ops: string[] = [];
    if (options.fill) {
      const color = hexToRgb(options.fill);
      ops.push(`${formatNumber(color[0])} ${formatNumber(color[1])} ${formatNumber(color[2])} rg`);
    }
    if (options.stroke) {
      const color = hexToRgb(options.stroke);
      ops.push(`${formatNumber(options.lineWidth ?? 0.6)} w ${formatNumber(color[0])} ${formatNumber(color[1])} ${formatNumber(color[2])} RG`);
    }
    ops.push(`${formatNumber(x)} ${formatNumber(y)} ${formatNumber(width)} ${formatNumber(height)} re`);
    ops.push(options.fill && options.stroke ? "B" : options.fill ? "f" : "S");
    this.current().push(ops.join(" "));
    return this;
  }

  /** Divide o texto em linhas que cabem em maxWidth, respeitando quebras explícitas. */
  wrap(value: string, maxWidth: number, font: PdfFontName = "regular", size = 9): string[] {
    return wrapText(value, maxWidth, font, size);
  }

  /**
   * Escreve um parágrafo com quebra automática e controla a quebra de página.
   * Devolve o próximo y (já abaixo da última linha).
   */
  paragraph(
    value: string,
    x: number,
    maxWidth: number,
    options: PdfTextOptions & { lineHeight?: number; startY?: number } = {},
  ) {
    const font = options.font ?? "regular";
    const size = options.size ?? 9;
    const lineHeight = options.lineHeight ?? size * 1.35;
    const lines = this.wrap(value, maxWidth, font, size);
    let y = options.startY ?? this.cursorY - size;
    for (const line of lines) {
      if (y - lineHeight < this.contentBottom) {
        this.addPage();
        y = this.cursorY - size;
      }
      if (line) this.text(line, x, y, { font, size, color: options.color });
      y -= lineHeight;
    }
    // Após o laço, y é a base que a PRÓXIMA linha usaria. O topo do próximo
    // bloco é essa base somada à altura da caixa de texto.
    this.cursorY = y + size;
    return this.cursorY;
  }

  /** Altura necessária para um parágrafo na largura indicada. */
  paragraphHeight(value: string, maxWidth: number, font: PdfFontName = "regular", size = 9, lineHeight = size * 1.35) {
    return this.wrap(value, maxWidth, font, size).length * lineHeight;
  }

  /** Serializa o documento. O total de páginas é resolvido antes de gravar. */
  toBuffer(): Buffer {
    if (this.pages.length === 0) this.addPage();
    const totalPages = this.pages.length;
    const contents = this.pages.map((operations) =>
      operations.join("\n").replace(/\{\{TOTAL_PAGES\}\}/g, String(totalPages)),
    );

    const objects: string[] = [];
    const pageObjectNumbers: number[] = [];
    // 1 catálogo, 2 páginas, 3 e 4 fontes, 5 info
    const firstPageObject = 6;
    contents.forEach((_, index) => pageObjectNumbers.push(firstPageObject + index * 2));

    const kids = pageObjectNumbers.map((number) => `${number} 0 R`).join(" ");
    objects[1] = "<< /Type /Catalog /Pages 2 0 R >>";
    objects[2] = `<< /Type /Pages /Kids [${kids}] /Count ${totalPages} >>`;
    objects[3] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>";
    objects[4] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>";
    objects[5] = `<< /Title (${escapePdfText(toWinAnsi(this.title))}) /Producer (Police Central) /Creator (Police Central) >>`;

    contents.forEach((content, index) => {
      const pageNumber = pageObjectNumbers[index];
      const contentNumber = pageNumber + 1;
      objects[pageNumber] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${formatNumber(this.pageWidth)} ${formatNumber(this.pageHeight)}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentNumber} 0 R >>`;
      const length = Buffer.byteLength(content, "latin1");
      objects[contentNumber] = `<< /Length ${length} >>\nstream\n${content}\nendstream`;
    });

    let output = "%PDF-1.4\n%\u00e2\u00e3\u00cf\u00d3\n";
    const offsets: number[] = [];
    for (let index = 1; index < objects.length; index += 1) {
      const body = objects[index] ?? "";
      offsets[index] = Buffer.byteLength(output, "latin1");
      output += `${index} 0 obj\n${body}\nendobj\n`;
    }
    const xrefOffset = Buffer.byteLength(output, "latin1");
    output += `xref\n0 ${objects.length}\n0000000000 65535 f \n`;
    for (let index = 1; index < objects.length; index += 1) {
      output += `${String(offsets[index]).padStart(10, "0")} 00000 n \n`;
    }
    output += `trailer\n<< /Size ${objects.length} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
    return Buffer.from(output, "latin1");
  }
}
