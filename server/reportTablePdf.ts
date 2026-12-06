import { PdfDocument, measureText, wrapText } from "./pdf/pdfDocument";
import { formatReportDateTime, type ReportTable } from "@shared/reportCenter";

const COLORS = {
  navy: "#0F2A44",
  blue: "#1D4ED8",
  blueSoft: "#EAF1FB",
  text: "#111827",
  muted: "#5B6573",
  border: "#D8DEE7",
  surface: "#F3F6FA",
  zebra: "#F8FAFC",
};

export type ReportTablePdfOptions = {
  managingCompanyName?: string;
  generatedAt?: Date;
  landscape?: boolean;
};

const LANDSCAPE = { width: 841.89, height: 595.28 };
const PORTRAIT = { width: 595.28, height: 841.89 };

function buildColumnWidths(report: ReportTable, contentWidth: number) {
  const weights = report.columns.map((column) => Math.max(4, column.width ?? 10));
  const totalWeight = weights.reduce((total, weight) => total + weight, 0);
  let widths = weights.map((weight) => (weight / totalWeight) * contentWidth);
  const minimum = 34;
  // Colunas estreitas recebem um mínimo legível; o excedente sai das maiores.
  for (let pass = 0; pass < 4; pass += 1) {
    const deficit = widths.reduce((total, width) => total + Math.max(0, minimum - width), 0);
    if (deficit <= 0) break;
    const flexible = widths.reduce((total, width) => total + Math.max(0, width - minimum), 0);
    widths = widths.map((width) => {
      if (width < minimum) return minimum;
      return width - (deficit * Math.max(0, width - minimum)) / Math.max(1, flexible);
    });
  }
  const scale = contentWidth / widths.reduce((total, width) => total + width, 0);
  return widths.map((width) => width * scale);
}

export function buildReportTablePdf(report: ReportTable, options: ReportTablePdfOptions = {}): Buffer {
  const landscape = options.landscape !== false;
  const page = landscape ? LANDSCAPE : PORTRAIT;
  const generatedAt = options.generatedAt ?? new Date(report.generatedAt);
  const company = options.managingCompanyName || "Central de Monitoramento";
  const doc = new PdfDocument({
    pageWidth: page.width,
    pageHeight: page.height,
    marginTop: 34,
    marginBottom: 42,
    marginLeft: 30,
    marginRight: 30,
    title: report.title,
    drawPageHeader: (pdf) => {
      const top = pdf.pageHeight;
      pdf.text(company.toUpperCase(), 30, top - 22, { font: "bold", size: 6.8, color: COLORS.blue });
      pdf.text(report.title, 30, top - 33, { font: "bold", size: 10.5, color: COLORS.navy });
      pdf.textRight(`Emitido em ${formatReportDateTime(generatedAt)}`, pdf.pageWidth - 30, top - 24, { size: 6.8, color: COLORS.muted });
      pdf.textRight(`${report.rows.length} registro(s)`, pdf.pageWidth - 30, top - 34, { size: 6.8, color: COLORS.muted });
      pdf.line(30, top - 40, pdf.pageWidth - 30, top - 40, { color: COLORS.border, width: 0.7 });
      pdf.y = top - 54;
    },
    drawPageFooter: (pdf, pageNumber) => {
      const y = 24;
      pdf.line(30, y + 8, pdf.pageWidth - 30, y + 8, { color: COLORS.border, width: 0.5 });
      pdf.text(`${company} · Police Central · documento gerado automaticamente`, 30, y, { size: 6.3, color: COLORS.muted });
      pdf.textRight(`Página ${pageNumber} de {{TOTAL_PAGES}}`, pdf.pageWidth - 30, y, { size: 6.3, color: COLORS.muted });
    },
  });

  doc.y -= 4;
  doc.text(report.title, 30, doc.y - 12, { font: "bold", size: 16, color: COLORS.navy });
  doc.y -= 24;
  if (report.subtitle) {
    doc.paragraph(report.subtitle, 30, doc.contentWidth, { size: 7.2, color: COLORS.muted, lineHeight: 9.6 });
    doc.y -= 4;
  }

  if (report.summary.length) {
    const gap = 5;
    const boxWidth = Math.min(120, (doc.contentWidth - gap * (report.summary.length - 1)) / report.summary.length);
    const boxHeight = 30;
    const top = doc.y;
    report.summary.forEach((item, index) => {
      const x = 30 + index * (boxWidth + gap);
      doc.rect(x, top - boxHeight, boxWidth, boxHeight, { fill: COLORS.surface, stroke: COLORS.border, lineWidth: 0.5 });
      doc.text(item.value, x + 6, top - 14, { font: "bold", size: 11, color: COLORS.navy });
      doc.text(item.label.toUpperCase(), x + 6, top - 24, { size: 5.6, color: COLORS.muted });
    });
    doc.y = top - boxHeight - 8;
  }

  const widths = buildColumnWidths(report, doc.contentWidth);
  const fontSize = 6.5;
  const lineHeight = 8;
  const paddingX = 3;
  const paddingY = 3.5;
  const headerFontSize = 6.3;

  const headerLines = report.columns.map((column, index) =>
    wrapText(column.label, widths[index] - paddingX * 2, "bold", headerFontSize),
  );
  const headerHeight = Math.max(...headerLines.map((lines) => lines.length)) * lineHeight + paddingY * 2;

  const drawHeader = () => {
    const top = doc.y;
    doc.rect(30, top - headerHeight, doc.contentWidth, headerHeight, { fill: COLORS.blueSoft });
    doc.line(30, top - headerHeight, doc.pageWidth - 30, top - headerHeight, { color: COLORS.border, width: 0.4 });
    let x = 30;
    report.columns.forEach((column, index) => {
      const lines = headerLines[index];
      let y = top - paddingY - headerFontSize;
      for (const line of lines) {
        doc.text(line, x + paddingX, y, { font: "bold", size: headerFontSize, color: COLORS.navy });
        y -= lineHeight;
      }
      x += widths[index];
    });
    doc.y = top - headerHeight;
  };

  drawHeader();

  if (!report.rows.length) {
    doc.text("Nenhum registro encontrado para os filtros selecionados.", 32, doc.y - 12, { size: 8, color: COLORS.muted });
    return doc.toBuffer();
  }

  report.rows.forEach((row, rowIndex) => {
    const cellLines = report.columns.map((column, index) => {
      const value = row[column.key];
      return wrapText(value === null || value === undefined || value === "" ? "-" : String(value), widths[index] - paddingX * 2, "regular", fontSize);
    });
    const rowHeight = Math.max(...cellLines.map((lines) => lines.length)) * lineHeight + paddingY * 2;

    if (doc.ensureSpace(rowHeight)) drawHeader();

    const top = doc.y;
    if (rowIndex % 2 === 1) {
      doc.rect(30, top - rowHeight, doc.contentWidth, rowHeight, { fill: COLORS.zebra });
    }
    doc.line(30, top - rowHeight, doc.pageWidth - 30, top - rowHeight, { color: COLORS.border, width: 0.3 });
    let x = 30;
    report.columns.forEach((column, index) => {
      const lines = cellLines[index];
      let y = top - paddingY - fontSize;
      for (const line of lines) {
        if (column.align === "right") {
          doc.textRight(line, x + widths[index] - paddingX, y, { size: fontSize, color: COLORS.text });
        } else {
          doc.text(line, x + paddingX, y, { size: fontSize, color: COLORS.text });
        }
        y -= lineHeight;
      }
      x += widths[index];
    });
    doc.y = top - rowHeight;
  });

  return doc.toBuffer();
}

export function reportTableFileName(report: ReportTable, extension: "pdf" | "csv") {
  const date = new Date(report.generatedAt).toISOString().slice(0, 10);
  const slug = report.title
    .normalize("NFD")
    .replace(/[\u0300-\u036F]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return `${slug}-${date}.${extension}`;
}

export function measureReportColumnWidths(report: ReportTable, contentWidth: number) {
  const widths = buildColumnWidths(report, contentWidth);
  return report.columns.map((column, index) => ({
    ...column,
    width: widths[index],
    headerWidth: measureText(column.label, "bold", 6.3),
  }));
}
