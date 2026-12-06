import { PdfDocument, measureText, type PdfFontName } from "./pdf/pdfDocument";
import {
  CLIENT_TYPE_LABEL,
  COMPLETENESS_LABEL,
  COMMUNICATION_TYPE_LABEL,
  MONITORING_STATUS_LABEL,
  PROCEDURE_TYPE_LABEL,
  PROPERTY_TYPE_LABEL,
  REPORT_STATUS_FILTER_OPTIONS,
  ZONE_TYPE_LABEL,
  buildClientAddressLine,
  formatClientDocument,
  type ClientPartnerReport,
  type ClientPartnerReportClient,
  type ClientPartnerReportPartner,
  type ClientPartnerReportSystem,
} from "@shared/clientPartnerReport";

/**
 * Layout do "Relatório de Clientes por Parceira".
 *
 * Estrutura: capa resumida → uma seção por parceira → para cada cliente, os
 * dados cadastrais, cada painel ativo com contatos, zonas/setores e usuários,
 * e por fim as providências. O fechamento traz o resumo geral por parceira.
 */

const COLORS = {
  navy: "#0F2A44",
  blue: "#1D4ED8",
  blueSoft: "#EAF1FB",
  text: "#111827",
  muted: "#5B6573",
  border: "#D8DEE7",
  surface: "#F3F6FA",
  white: "#FFFFFF",
  green: "#15803D",
  red: "#B91C1C",
  amber: "#B45309",
  zebra: "#FAFBFC",
};

const STATUS_COLOR: Record<string, string> = {
  active: COLORS.green,
  blocked: COLORS.red,
  suspended: COLORS.amber,
};

export type ClientPartnerReportPdfOptions = {
  managingCompanyName?: string;
  generatedAt?: Date;
};

function plural(count: number, singular: string, pluralForm: string) {
  return `${count} ${count === 1 ? singular : pluralForm}`;
}

function formatDateTime(value?: string | Date | null) {
  if (!value) return "-";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  return date.toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

function formatDate(value?: string | Date | null) {
  if (!value) return "-";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  return date.toLocaleDateString("pt-BR");
}

function orDash(value?: string | number | null) {
  if (value === null || value === undefined) return "-";
  const text = String(value).trim();
  return text ? text : "-";
}

function fitText(value: string, maxWidth: number, font: PdfFontName, size: number) {
  const text = value || "";
  if (measureText(text, font, size) <= maxWidth) return text;
  let result = text;
  while (result.length > 1 && measureText(`${result}...`, font, size) > maxWidth) result = result.slice(0, -1);
  return `${result.trimEnd()}...`;
}

function formatPhone(value?: string | null) {
  return orDash(value);
}

function accountLabel(account: string) {
  return account ? account.padStart(4, "0") : "----";
}

function passwordValue(value: string | null | undefined, includePasswords: boolean) {
  if (!includePasswords) return "";
  return value ? value : "-";
}

type Column = { label: string; width: number };

class ReportLayout {
  readonly doc: PdfDocument;
  private readonly report: ClientPartnerReport;
  private readonly generatedAt: Date;
  private readonly managingCompanyName: string;

  constructor(report: ClientPartnerReport, options: ClientPartnerReportPdfOptions = {}) {
    this.report = report;
    this.generatedAt = options.generatedAt ?? new Date(report.generatedAt);
    this.managingCompanyName = options.managingCompanyName || "Central de Monitoramento";
    this.doc = new PdfDocument({
      title: clientPartnerReportTitle(report),
      marginTop: 34,
      marginBottom: 52,
      marginLeft: 36,
      marginRight: 36,
      drawPageHeader: (doc) => this.drawHeader(doc),
      drawPageFooter: (doc, pageNumber) => this.drawFooter(doc, pageNumber),
    });
  }

  render() {
    this.drawCover();
    for (const partner of this.report.partners) this.drawPartner(partner);
    this.drawSummary();
    return this.doc.toBuffer();
  }

  private drawHeader(doc: PdfDocument) {
    const top = doc.pageHeight;
    doc.text(this.managingCompanyName.toUpperCase(), 36, top - 24, { font: "bold", size: 7, color: COLORS.blue });
    doc.text(clientPartnerReportTitle(this.report), 36, top - 36, { font: "bold", size: 11.5, color: COLORS.navy });
    doc.textRight(`Emitido em ${formatDateTime(this.generatedAt)}`, doc.pageWidth - 36, top - 26, { size: 7, color: COLORS.muted });
    doc.textRight("Painéis · cadastro · contatos · zonas · usuários · providências", doc.pageWidth - 36, top - 36, { size: 6.5, color: COLORS.muted });
    doc.line(36, top - 44, doc.pageWidth - 36, top - 44, { color: COLORS.border, width: 0.8 });
    doc.y = top - 60;
  }

  private drawFooter(doc: PdfDocument, pageNumber: number) {
    const y = doc.marginBottom - 16;
    doc.line(36, y + 8, doc.pageWidth - 36, y + 8, { color: COLORS.border, width: 0.6 });
    doc.text(`${this.managingCompanyName} · Police Central · documento gerado automaticamente`, 36, y, { size: 6.5, color: COLORS.muted });
    doc.textRight(`Página ${pageNumber} de {{TOTAL_PAGES}}`, doc.pageWidth - 36, y, { size: 6.5, color: COLORS.muted });
  }

  // ----------------------------------------------------------
  // Capa e resumo
  // ----------------------------------------------------------
  private drawCover() {
    const doc = this.doc;
    doc.y -= 12;
    doc.text(clientPartnerReportTitle(this.report), 36, doc.y - 14, { font: "bold", size: 20, color: COLORS.navy });
    doc.y -= 26;
    doc.paragraph(
      "Visão completa da carteira por empresa parceira: identificação do cliente, dados do painel, contatos com providências, zonas/setores e usuários programados na central.",
      36,
      doc.contentWidth,
      { size: 8.5, color: COLORS.muted, lineHeight: 12 },
    );
    doc.y -= 6;

    const boxes: Array<{ label: string; value: string }> = [
      { label: "Parceiras", value: String(this.report.totals.partners) },
      { label: "Clientes", value: String(this.report.totals.clients) },
      { label: "Centrais", value: String(this.report.totals.systems) },
      { label: "Contatos", value: String(this.report.totals.contacts) },
      { label: "Zonas/Setores", value: String(this.report.totals.zones) },
      { label: "Usuários", value: String(this.report.totals.users) },
    ];
    const gap = 6;
    const boxWidth = (doc.contentWidth - gap * (boxes.length - 1)) / boxes.length;
    const boxHeight = 38;
    const top = doc.y;
    boxes.forEach((box, index) => {
      const x = 36 + index * (boxWidth + gap);
      doc.rect(x, top - boxHeight, boxWidth, boxHeight, { fill: COLORS.surface, stroke: COLORS.border, lineWidth: 0.6 });
      doc.text(box.value, x + 8, top - 18, { font: "bold", size: 14, color: COLORS.navy });
      doc.text(box.label.toUpperCase(), x + 8, top - 30, { size: 6, color: COLORS.muted });
    });
    doc.y = top - boxHeight - 10;

    const filters = this.report.filters;
    const statusLabel = REPORT_STATUS_FILTER_OPTIONS.find((option) => option.value === filters.monitoringStatus)?.label ?? "Todas as situações";
    const completenessLabel = COMPLETENESS_LABEL[filters.completeness] ?? COMPLETENESS_LABEL.all;
    const filterParts = [
      `Parceira: ${filters.partnerName || "Todas as parceiras"}`,
      `Situação: ${statusLabel}`,
      `Cadastro: ${completenessLabel}`,
      filters.account ? `Conta: ${filters.account}` : null,
      filters.brand ? `Marca: ${filters.brand}` : null,
      filters.includeInactiveClients ? "Clientes inativos incluídos" : "Somente clientes ativos",
      filters.includePasswords ? "Senhas exibidas" : "Senhas ocultas",
      `${plural(this.report.totals.onlineSystems, "central on-line", "centrais on-line")} de ${plural(this.report.totals.systems, "central", "centrais")}`,
      plural(this.report.totals.procedures, "providência cadastrada", "providências cadastradas"),
    ].filter((part): part is string => Boolean(part));
    doc.text(filterParts.join("   ·   "), 36, doc.y - 8, { size: 6.8, color: COLORS.muted });
    doc.y -= 18;
    doc.line(36, doc.y, doc.pageWidth - 36, doc.y, { color: COLORS.border, width: 0.8 });
    doc.y -= 14;
  }

  // ----------------------------------------------------------
  // Parceira
  // ----------------------------------------------------------
  private drawPartner(partner: ClientPartnerReportPartner) {
    const doc = this.doc;
    // A barra da parceira nunca fica sozinha no pé da página: reserva espaço
    // para ela, a identificação e o primeiro cliente.
    doc.ensureSpace(170);
    const barHeight = 24;
    const top = doc.y;
    doc.rect(36, top - barHeight, doc.contentWidth, barHeight, { fill: COLORS.navy });
    doc.text("PARCEIRA", 44, top - 9, { font: "bold", size: 6.5, color: "#9FB6D4" });
    doc.text(partner.name, 44, top - 19, { font: "bold", size: 11, color: COLORS.white });
    doc.textRight(
      `${partner.clients.length} cliente${partner.clients.length === 1 ? "" : "s"}  ·  ${partner.totals.systems} ${partner.totals.systems === 1 ? "central" : "centrais"}  ·  ${partner.totals.contacts} contatos`,
      doc.pageWidth - 44,
      top - 15,
      { size: 7, color: COLORS.white },
    );
    doc.y = top - barHeight;

    const identity = [
      partner.cnpj ? `CNPJ ${formatClientDocument(partner.cnpj)}` : null,
      partner.phone ? `Tel. ${partner.phone}` : null,
      partner.whatsapp ? `WhatsApp ${partner.whatsapp}` : null,
      partner.email,
      [partner.city, partner.state].filter(Boolean).join("/") || null,
      partner.isActive ? null : "PARCEIRA INATIVA",
    ].filter(Boolean) as string[];
    doc.text(identity.length ? identity.join("   ·   ") : "Dados de contato não informados", 38, doc.y - 9, { size: 7, color: COLORS.muted });
    doc.y -= 16;
    doc.line(36, doc.y, doc.pageWidth - 36, doc.y, { color: COLORS.border, width: 0.6 });
    doc.y -= 12;

    if (!partner.clients.length) {
      doc.rect(36, doc.y - 24, doc.contentWidth, 24, { fill: COLORS.surface, stroke: COLORS.border, lineWidth: 0.5 });
      doc.text("Nenhum cliente encontrado para os filtros aplicados nesta parceira.", 44, doc.y - 15, { size: 7.5, color: COLORS.muted });
      doc.y -= 34;
      return;
    }

    for (const client of partner.clients) this.drawClient(client);
  }

  // ----------------------------------------------------------
  // Cliente
  // ----------------------------------------------------------
  private drawClient(client: ClientPartnerReportClient) {
    const doc = this.doc;
    doc.ensureSpace(140);
    const top = doc.y;
    const headerHeight = 22;
    doc.rect(36, top - headerHeight, doc.contentWidth, headerHeight, { fill: COLORS.blueSoft });
    doc.rect(36, top - headerHeight, 3, headerHeight, { fill: COLORS.blue });
    const accounts = client.systems.map((system) => accountLabel(system.account)).join(" · ");
    const title = `${accounts ? `${accounts}  ·  ` : ""}${client.name}`;
    doc.text(fitText(title, 330, "bold", 9.5), 44, top - 15, { font: "bold", size: 9.5, color: COLORS.navy });
    const status = client.isActive ? (MONITORING_STATUS_LABEL[client.monitoringStatus] ?? client.monitoringStatus) : "Cadastro inativo";
    const rightText = `${CLIENT_TYPE_LABEL[client.type]} · ${PROPERTY_TYPE_LABEL[client.propertyType]}`;
    doc.textRight(rightText, doc.pageWidth - 44, top - 15, { size: 7, color: COLORS.muted });
    doc.textRight(status.toUpperCase(), doc.pageWidth - 44 - measureText(rightText, "regular", 7) - 8, top - 15, {
      font: "bold",
      size: 7,
      color: client.isActive ? (STATUS_COLOR[client.monitoringStatus] ?? COLORS.text) : COLORS.muted,
    });
    doc.y = top - headerHeight - 6;

    this.sectionLabel("DADOS DO CLIENTE");
    this.keyValueGrid([
      ["Razão social / nome", orDash(client.name)],
      ["Nome fantasia", orDash(client.fantasyName)],
      ["Tipo", CLIENT_TYPE_LABEL[client.type] ?? client.type],
      ["CPF / CNPJ", formatClientDocument(client.document)],
      ["Telefone", formatPhone(client.phone)],
      ["WhatsApp", formatPhone(client.whatsapp)],
      ["E-mail", orDash(client.email)],
      ["Situação do monitoramento", `${MONITORING_STATUS_LABEL[client.monitoringStatus] ?? client.monitoringStatus}${client.isActive ? "" : " · cadastro inativo"}`],
      ["Cliente desde", formatDate(client.createdAt)],
    ], 3);
    this.fullWidthField("Endereço", buildClientAddressLine(client));
    this.fullWidthField(
      "Situação do cadastro",
      client.completeness.complete ? "Completo" : `Incompleto — falta: ${client.completeness.missing.join(", ")}`,
    );
    if (client.monitoringStatus !== "active" && (client.monitoringStatusReason || client.monitoringStatusUntil)) {
      this.fullWidthField(
        "Motivo / prazo da suspensão",
        [client.monitoringStatusReason, client.monitoringStatusUntil ? `até ${formatDateTime(client.monitoringStatusUntil)}` : null].filter(Boolean).join(" · "),
      );
    }
    if (client.notes) this.fullWidthField("Observações", client.notes);
    if (!client.systems.length) {
      const inactiveLabel = client.inactiveSystemsCount === 1 ? "1 central inativa fora do relatório" : `${client.inactiveSystemsCount} centrais inativas fora do relatório`;
      doc.text(client.inactiveSystemsCount ? `Nenhuma central ativa (${inactiveLabel}).` : "Nenhuma central de alarme cadastrada para este cliente.", 38, doc.y - 9, { size: 7.5, color: COLORS.muted });
      doc.y -= 16;
    }

    for (const system of client.systems) this.drawSystem(system);
    if (client.inactiveSystemsCount > 0 && client.systems.length > 0) {
      const hiddenLabel = client.inactiveSystemsCount === 1 ? "+ 1 central inativa não exibida." : `+ ${client.inactiveSystemsCount} centrais inativas não exibidas.`;
      doc.text(hiddenLabel, 38, doc.y - 8, { size: 6.5, color: COLORS.muted });
      doc.y -= 12;
    }

    this.drawProcedures(client);
    doc.y -= 8;
  }

  private drawSystem(system: ClientPartnerReportSystem) {
    const doc = this.doc;
    // Cabeçalho da central + grade de dados (4 linhas) precisam caber juntos.
    doc.ensureSpace(118);
    const top = doc.y;
    doc.rect(36, top - 16, doc.contentWidth, 16, { fill: "#F8FAFD", stroke: COLORS.border, lineWidth: 0.5 });
    doc.text(`PAINEL  ·  CONTA ${accountLabel(system.account)}`, 40, top - 11, { font: "bold", size: 7.5, color: COLORS.blue });
    doc.textRight(
      `${system.brand}${system.model ? ` ${system.model}` : ""}  ·  ${COMMUNICATION_TYPE_LABEL[system.communicationType] ?? system.communicationType}  ·  ${system.isOnline ? "ON-LINE" : "OFF-LINE"}`,
      doc.pageWidth - 40,
      top - 11,
      { font: "bold", size: 6.8, color: system.isOnline ? COLORS.green : COLORS.red },
    );
    doc.y = top - 22;

    this.keyValueGrid([
      ["Marca", orDash(system.brand)],
      ["Modelo", orDash(system.model)],
      ["Firmware", orDash(system.firmwareVersion)],
      ["Comunicação", COMMUNICATION_TYPE_LABEL[system.communicationType] ?? system.communicationType],
      ["Nº de série", orDash(system.serialNumber)],
      ["MAC (6 dígitos)", orDash(system.macAddress)],
      ["IMEI (6 dígitos)", orDash(system.imeiGprs)],
      ["Partições", String(system.partitions)],
      ["ISEP", orDash(system.isepId)],
      ["ViaWeb", orDash(system.viawebCode)],
      ["Instalação", formatDate(system.installDate)],
      ["Bateria", formatDate(system.batteryDate)],
      ["Cartão SIM", orDash(system.simCardNumber)],
      ["Telefone SIM", orDash(system.simPhoneNumber)],
      ["Última comunicação", formatDateTime(system.lastCommunication)],
      ["Situação da central", system.isActive ? "Ativa" : "Inativa"],
    ], 4);

    const includePasswords = this.report.filters.includePasswords;
    this.drawTable(
      `CONTATOS (${system.contacts.length})`,
      includePasswords
        ? [
          { label: "Nome", width: 118 },
          { label: "Função", width: 66 },
          { label: "Telefone", width: 64 },
          { label: "WhatsApp", width: 64 },
          { label: "E-mail", width: 90 },
          { label: "Prior.", width: 30 },
          { label: "Senha", width: 27 },
          { label: "Contra", width: 27 },
          { label: "Coação", width: 37 },
        ]
        : [
          { label: "Nome", width: 150 },
          { label: "Função", width: 95 },
          { label: "Telefone", width: 80 },
          { label: "WhatsApp", width: 80 },
          { label: "E-mail", width: 118 },
        ],
      system.contacts.map((contact) => (includePasswords
        ? [
          contact.name,
          orDash(contact.role),
          formatPhone(contact.phone),
          formatPhone(contact.whatsapp),
          orDash(contact.email),
          String(contact.priority),
          passwordValue(contact.password, true),
          passwordValue(contact.counterPassword, true),
          passwordValue(contact.coercionPassword, true),
        ]
        : [
          contact.name,
          orDash(contact.role),
          formatPhone(contact.phone),
          formatPhone(contact.whatsapp),
          orDash(contact.email),
        ])),
      "Nenhum contato cadastrado para esta central.",
    );

    this.drawTable(
      `ZONAS / SETORES (${system.zones.length})`,
      [
        { label: "Zona", width: 34 },
        { label: "Descrição", width: 289 },
        { label: "Tipo", width: 90 },
        { label: "Partição", width: 50 },
        { label: "Situação", width: 60 },
      ],
      system.zones.map((zone) => [
        String(zone.zoneNumber).padStart(2, "0"),
        zone.name,
        ZONE_TYPE_LABEL[zone.type] ?? zone.type,
        String(zone.partition),
        zone.isActive ? "Ativa" : "Inativa",
      ]),
      "Nenhuma zona ou setor cadastrado para esta central.",
    );

    this.drawTable(
      `USUÁRIOS DO PAINEL (${system.users.length})`,
      includePasswords
        ? [
          { label: "Nº", width: 26 },
          { label: "Nome", width: 205 },
          { label: "Apto", width: 38 },
          { label: "Telefone", width: 72 },
          { label: "Senha", width: 38 },
          { label: "Contra", width: 38 },
          { label: "Coação", width: 40 },
          { label: "Situação", width: 66 },
        ]
        : [
          { label: "Nº", width: 30 },
          { label: "Nome", width: 298 },
          { label: "Apto", width: 45 },
          { label: "Telefone", width: 90 },
          { label: "Situação", width: 60 },
        ],
      system.users.map((user) => (includePasswords
        ? [
          user.userNumber === 0 ? "0" : String(user.userNumber).padStart(2, "0"),
          user.name,
          orDash(user.apartmentNumber),
          formatPhone(user.phone),
          passwordValue(user.password, true),
          passwordValue(user.counterPassword, true),
          passwordValue(user.coercionPassword, true),
          user.isActive ? "Ativo" : "Inativo",
        ]
        : [
          user.userNumber === 0 ? "0" : String(user.userNumber).padStart(2, "0"),
          user.name,
          orDash(user.apartmentNumber),
          formatPhone(user.phone),
          user.isActive ? "Ativo" : "Inativo",
        ])),
      "Nenhum usuário programado nesta central.",
    );
  }

  private drawProcedures(client: ClientPartnerReportClient) {
    if (!client.procedures.length) return;
    const doc = this.doc;
    doc.ensureSpace(40);
    this.sectionLabel(`PROVIDÊNCIAS (${client.procedures.length})`);
    for (const procedure of client.procedures) {
      const descriptionLines = doc.wrap(procedure.description, doc.contentWidth - 18, "regular", 7.4);
      const blockHeight = 12 + descriptionLines.length * 9.6 + 4;
      doc.ensureSpace(Math.min(blockHeight, 80));
      const top = doc.y;
      doc.rect(40, top - 7, 3, 3, { fill: procedure.isActive ? COLORS.blue : COLORS.muted });
      doc.text(fitText(procedure.title, 330, "bold", 7.8), 48, top - 8, { font: "bold", size: 7.8, color: COLORS.navy });
      doc.textRight(
        `${PROCEDURE_TYPE_LABEL[procedure.procedureType] ?? procedure.procedureType}${procedure.isActive ? "" : " · inativa"}`,
        doc.pageWidth - 38,
        top - 8,
        { size: 6.5, color: COLORS.muted },
      );
      doc.y = top - 13;
      doc.paragraph(procedure.description, 48, doc.contentWidth - 18, { size: 7.4, lineHeight: 9.6, color: COLORS.text });
      doc.y -= 4;
    }
    doc.y -= 4;
  }

  // ----------------------------------------------------------
  // Componentes
  // ----------------------------------------------------------
  private sectionLabel(label: string) {
    const doc = this.doc;
    doc.ensureSpace(18);
    const y = doc.y;
    doc.text(label, 36, y - 8, { font: "bold", size: 6.8, color: COLORS.blue });
    const labelWidth = measureText(label, "bold", 6.8);
    doc.line(36 + labelWidth + 6, y - 10, doc.pageWidth - 36, y - 10, { color: COLORS.border, width: 0.5 });
    doc.y = y - 16;
  }

  private keyValueGrid(fields: Array<[string, string]>, columns: number) {
    const doc = this.doc;
    const gap = 8;
    const columnWidth = (doc.contentWidth - gap * (columns - 1)) / columns;
    for (let index = 0; index < fields.length; index += columns) {
      const slice = fields.slice(index, index + columns);
      doc.ensureSpace(22);
      const top = doc.y;
      slice.forEach(([label, value], column) => {
        const x = 36 + column * (columnWidth + gap);
        doc.text(label.toUpperCase(), x, top - 6, { size: 5.8, color: COLORS.muted });
        doc.text(fitText(orDash(value), columnWidth, "regular", 7.8), x, top - 16, { size: 7.8, color: COLORS.text });
      });
      doc.y = top - 22;
    }
  }

  private fullWidthField(label: string, value: string) {
    const doc = this.doc;
    const lines = doc.wrap(orDash(value), doc.contentWidth, "regular", 7.8);
    doc.ensureSpace(8 + lines.length * 10);
    const top = doc.y;
    doc.text(label.toUpperCase(), 36, top - 6, { size: 5.8, color: COLORS.muted });
    doc.paragraph(orDash(value), 36, doc.contentWidth, { size: 7.8, lineHeight: 10, startY: top - 16, color: COLORS.text });
    doc.y -= 4;
  }

  private drawTable(title: string, columns: Column[], rows: string[][], emptyMessage: string) {
    const doc = this.doc;
    const rowHeight = 13;
    const headerHeight = 13;
    // Tabelas curtas (contatos, zonas e usuários) devem caber inteiras na página:
    // evita que uma única linha fique órfã com o cabeçalho repetido na página seguinte.
    const tableHeight = 12 + headerHeight + rows.length * rowHeight + 8;
    const pageCapacity = doc.pageHeight - doc.marginTop - doc.contentBottom;
    if (rows.length && tableHeight <= pageCapacity && doc.y - tableHeight < doc.contentBottom) {
      doc.addPage();
    }
    doc.ensureSpace(30);
    const labelTop = doc.y;
    doc.text(title, 36, labelTop - 7, { font: "bold", size: 6.6, color: COLORS.blue });
    const labelWidth = measureText(title, "bold", 6.6);
    doc.line(36 + labelWidth + 6, labelTop - 9, doc.pageWidth - 36, labelTop - 9, { color: COLORS.border, width: 0.5 });
    doc.y = labelTop - 12;

    if (!rows.length) {
      doc.text(emptyMessage, 38, doc.y - 8, { size: 7, color: COLORS.muted });
      doc.y -= 18;
      return;
    }

    const drawHeader = () => {
      const top = doc.y;
      doc.rect(36, top - headerHeight, doc.contentWidth, headerHeight, { fill: COLORS.surface });
      let x = 36;
      columns.forEach((column) => {
        doc.text(column.label.toUpperCase(), x + 3, top - 9, { font: "bold", size: 5.8, color: COLORS.muted });
        x += column.width;
      });
      doc.line(36, top - headerHeight, doc.pageWidth - 36, top - headerHeight, { color: COLORS.border, width: 0.5 });
      doc.y = top - headerHeight;
    };

    drawHeader();
    rows.forEach((row, index) => {
      if (doc.ensureSpace(rowHeight)) drawHeader();
      const top = doc.y;
      if (index % 2 === 1) doc.rect(36, top - rowHeight, doc.contentWidth, rowHeight, { fill: COLORS.zebra });
      let x = 36;
      row.forEach((value, columnIndex) => {
        const column = columns[columnIndex];
        doc.text(fitText(orDash(value), column.width - 6, "regular", 7), x + 3, top - 9, { size: 7, color: COLORS.text });
        x += column.width;
      });
      doc.line(36, top - rowHeight, doc.pageWidth - 36, top - rowHeight, { color: "#EDF0F5", width: 0.4 });
      doc.y = top - rowHeight;
    });
    doc.y -= 8;
  }

  private drawSummary() {
    const doc = this.doc;
    doc.ensureSpace(90);
    doc.y -= 4;
    this.sectionLabel("RESUMO GERAL POR PARCEIRA");
    const columns: Column[] = [
      { label: "Parceira", width: 173 },
      { label: "Clientes", width: 48 },
      { label: "Ativos", width: 44 },
      { label: "Centrais", width: 48 },
      { label: "On-line", width: 44 },
      { label: "Contatos", width: 48 },
      { label: "Zonas", width: 40 },
      { label: "Usuários", width: 44 },
      { label: "Provid.", width: 34 },
    ];
    const rows = this.report.partners.map((partner) => [
      partner.name,
      String(partner.totals.clients),
      String(partner.totals.activeClients),
      String(partner.totals.systems),
      String(partner.totals.onlineSystems),
      String(partner.totals.contacts),
      String(partner.totals.zones),
      String(partner.totals.users),
      String(partner.totals.procedures),
    ]);
    this.drawTable("TOTAIS", columns, rows, "Nenhuma parceira para resumir.");

    doc.ensureSpace(24);
    const top = doc.y;
    doc.rect(36, top - 18, doc.contentWidth, 18, { fill: COLORS.navy });
    const totals = this.report.totals;
    doc.text(`TOTAL GERAL  ·  ${plural(totals.partners, "parceira", "parceiras")}  ·  ${plural(totals.clients, "cliente", "clientes")}  ·  ${plural(totals.systems, "central", "centrais")} (${totals.onlineSystems} on-line)  ·  ${plural(totals.contacts, "contato", "contatos")}  ·  ${plural(totals.zones, "zona", "zonas")}  ·  ${plural(totals.users, "usuário", "usuários")}  ·  ${plural(totals.procedures, "providência", "providências")}`, 40, top - 12, { font: "bold", size: 7, color: COLORS.white });
    doc.y = top - 26;
  }
}

export function buildClientPartnerReportPdf(report: ClientPartnerReport, options: ClientPartnerReportPdfOptions = {}): Buffer {
  return new ReportLayout(report, options).render();
}

export function clientPartnerReportTitle(report: Pick<ClientPartnerReport, "filters">) {
  return report.filters.partnerName
    ? `Relatório de Clientes — ${report.filters.partnerName}`
    : "Relatório de Clientes — Todas as Parceiras";
}

export function clientPartnerReportFileName(report: ClientPartnerReport, extension: "pdf" | "csv") {
  const date = new Date(report.generatedAt).toISOString().slice(0, 10);
  const partnerSlug = report.filters.partnerName
    ? `-${report.filters.partnerName.normalize("NFD").replace(/[\u0300-\u036F]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}`
    : "";
  return `relatorio-clientes${partnerSlug}-${date}.${extension}`;
}
