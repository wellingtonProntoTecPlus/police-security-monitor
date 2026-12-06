import {
  CLIENT_TYPE_LABEL,
  COMMUNICATION_TYPE_LABEL,
  MONITORING_STATUS_LABEL,
  PROCEDURE_TYPE_LABEL,
  PROPERTY_TYPE_LABEL,
  ZONE_TYPE_LABEL,
  buildClientAddressLine,
  formatClientDocument,
  formatClientZipCode,
  type ClientPartnerReport,
  type ClientPartnerReportClient,
  type ClientPartnerReportSystem,
} from "@shared/clientPartnerReport";

/**
 * CSV do relatório de clientes por parceira.
 *
 * Uma linha por cliente/central (a central repetida quando o cliente tem mais
 * de um painel ativo), com contatos, zonas/setores, usuários e providências
 * condensados na mesma linha para abrir direto no Excel brasileiro.
 */

function csvField(value: unknown) {
  return `"${String(value ?? "").replace(/"/g, '""')}"`;
}

function formatDateTime(value?: string | null) {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  return date.toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

function formatDate(value?: string | null) {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  return date.toLocaleDateString("pt-BR");
}

function text(value?: string | number | null) {
  if (value === null || value === undefined) return "";
  return String(value).trim();
}

function contactSummary(client: ClientPartnerReportClient, includePasswords: boolean) {
  const rows = client.systems.flatMap((system) => system.contacts.map((contact) => ({ system, contact })));
  return rows.map(({ system, contact }) => {
    const parts = [
      `${contact.name}${contact.role ? ` (${contact.role})` : ""}`,
      text(contact.phone),
      contact.whatsapp ? `WhatsApp ${contact.whatsapp}` : "",
      text(contact.email),
    ].filter(Boolean);
    const secrets = includePasswords
      ? [contact.password ? `senha ${contact.password}` : "", contact.counterPassword ? `contra ${contact.counterPassword}` : "", contact.coercionPassword ? `coação ${contact.coercionPassword}` : ""].filter(Boolean)
      : [];
    const suffix = secrets.length ? ` [${secrets.join(" | ")}]` : "";
    const account = client.systems.length > 1 ? `Conta ${system.account}: ` : "";
    return `${account}${parts.join(" - ")}${suffix}`;
  }).join(" | ");
}

function zoneSummary(client: ClientPartnerReportClient) {
  return client.systems.flatMap((system) => system.zones.map((zone) => {
    const account = client.systems.length > 1 ? `Conta ${system.account}: ` : "";
    return `${account}${String(zone.zoneNumber).padStart(2, "0")} ${zone.name} (${ZONE_TYPE_LABEL[zone.type] ?? zone.type}, Part. ${zone.partition}${zone.isActive ? "" : ", inativa"})`;
  })).join(" | ");
}

function userSummary(client: ClientPartnerReportClient, includePasswords: boolean) {
  return client.systems.flatMap((system) => system.users.map((user) => {
    const number = user.userNumber === 0 ? "0" : String(user.userNumber).padStart(2, "0");
    const parts = [
      `${number} ${user.name}`,
      user.apartmentNumber ? `Apto ${user.apartmentNumber}` : "",
      text(user.phone),
    ].filter(Boolean);
    const secrets = includePasswords
      ? [user.password ? `senha ${user.password}` : "", user.counterPassword ? `contra ${user.counterPassword}` : "", user.coercionPassword ? `coação ${user.coercionPassword}` : ""].filter(Boolean)
      : [];
    const suffix = secrets.length ? ` [${secrets.join(" | ")}]` : "";
    const account = client.systems.length > 1 ? `Conta ${system.account}: ` : "";
    return `${account}${parts.join(" - ")}${suffix}${user.isActive ? "" : " (inativo)"}`;
  })).join(" | ");
}

function procedureSummary(client: ClientPartnerReportClient) {
  return client.procedures.map((procedure) => `${procedure.title} (${PROCEDURE_TYPE_LABEL[procedure.procedureType] ?? procedure.procedureType}): ${procedure.description}`).join(" | ");
}

export function buildClientPartnerReportCsv(report: ClientPartnerReport) {
  const includePasswords = report.filters.includePasswords;
  const header = [
    "Parceira",
    "CNPJ da parceira",
    "Cliente",
    "Nome fantasia",
    "Tipo",
    "Propriedade",
    "CPF/CNPJ",
    "Situação do monitoramento",
    "Cliente ativo",
    "Telefone",
    "WhatsApp",
    "E-mail",
    "Endereço",
    "CEP",
    "Conta",
    "Marca",
    "Modelo",
    "Firmware",
    "Comunicação",
    "Nº de série",
    "MAC (6 dígitos)",
    "IMEI (6 dígitos)",
    "ISEP",
    "ViaWeb",
    "Partições",
    "Instalação",
    "Bateria",
    "Situação da central",
    "On-line",
    "Última comunicação",
    "Contatos",
    "Zonas/Setores",
    "Usuários do painel",
    "Providências",
  ];

  const body: string[][] = [];
  for (const partner of report.partners) {
    for (const client of partner.clients) {
      const base = [
        partner.name,
        partner.cnpj || "",
        client.name,
        client.fantasyName || "",
        CLIENT_TYPE_LABEL[client.type] ?? client.type,
        PROPERTY_TYPE_LABEL[client.propertyType] ?? client.propertyType,
        formatClientDocument(client.document),
        MONITORING_STATUS_LABEL[client.monitoringStatus] ?? client.monitoringStatus,
        client.isActive ? "Sim" : "Não",
        client.phone || "",
        client.whatsapp || "",
        client.email || "",
        buildClientAddressLine(client),
        formatClientZipCode(client.zipCode),
      ];
      const tail = [
        contactSummary(client, includePasswords),
        zoneSummary(client),
        userSummary(client, includePasswords),
        procedureSummary(client),
      ];

      if (!client.systems.length) {
        body.push([...base, "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", ...tail]);
        continue;
      }

      for (const system of client.systems) {
        body.push([
          ...base,
          system.account,
          system.brand,
          system.model || "",
          system.firmwareVersion || "",
          COMMUNICATION_TYPE_LABEL[system.communicationType] ?? system.communicationType,
          system.serialNumber || "",
          system.macAddress || "",
          system.imeiGprs || "",
          system.isepId || "",
          system.viawebCode || "",
          String(system.partitions),
          formatDate(system.installDate),
          formatDate(system.batteryDate),
          system.isActive ? "Ativa" : "Inativa",
          system.isOnline ? "Sim" : "Não",
          formatDateTime(system.lastCommunication),
          ...tail,
        ]);
      }
    }
  }

  return "\uFEFF" + [header, ...body].map((line) => line.map(csvField).join(";")).join("\r\n");
}

export function clientPartnerReportCsvFileName(report: ClientPartnerReport) {
  const date = new Date(report.generatedAt).toISOString().slice(0, 10);
  const partnerSlug = report.filters.partnerName
    ? `-${report.filters.partnerName.normalize("NFD").replace(/[\u0300-\u036F]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}`
    : "";
  return `relatorio-clientes-por-parceira${partnerSlug}-${date}.csv`;
}

export function downloadClientPartnerReportCsv(report: ClientPartnerReport) {
  const blob = new Blob([buildClientPartnerReportCsv(report)], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = clientPartnerReportCsvFileName(report);
  link.click();
  URL.revokeObjectURL(url);
}

export function systemSummary(system: ClientPartnerReportSystem) {
  return [system.brand, system.model].filter(Boolean).join(" ");
}
