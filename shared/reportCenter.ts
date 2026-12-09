// Contrato das tabelas da área de Relatórios.
// Cada aba devolve o mesmo formato { title, subtitle, columns, rows }, usado
// pela tabela da tela, pelo CSV no navegador e pelo PDF/e-mail no servidor.

export type ReportKind =
  | "partners"
  | "clients"
  | "events"
  | "occurrences"
  | "armed"
  | "disarmed"
  | "online"
  | "offline"
  | "users"
  | "access"
  | "systems";

export type ReportColumn = {
  key: string;
  label: string;
  /** Peso relativo da coluna no PDF; a soma é normalizada para a largura da página. */
  width?: number;
  align?: "left" | "right" | "center";
};

export type ReportRow = Record<string, string | number | null>;

export type ReportSummaryItem = { label: string; value: string };

export type AccessReportPeriod = "day" | "week" | "month" | "custom";

export type ReportTable = {
  kind: ReportKind;
  title: string;
  subtitle: string;
  generatedAt: string;
  columns: ReportColumn[];
  rows: ReportRow[];
  summary: ReportSummaryItem[];
};

export const REPORT_KIND_LABEL: Record<ReportKind, string> = {
  partners: "Parceiras",
  clients: "Clientes",
  events: "Eventos",
  occurrences: "Ocorrências",
  armed: "Armados",
  disarmed: "Desarmados",
  online: "On-line",
  offline: "Off-line",
  users: "Usuários",
  access: "Acessos de usuários",
  systems: "Sistemas",
};

export const REPORT_COLUMNS: Record<ReportKind, ReportColumn[]> = {
  partners: [
    { key: "partnerName", label: "Parceira", width: 26 },
    { key: "cnpj", label: "CNPJ", width: 15 },
    { key: "city", label: "Cidade/UF", width: 12 },
    { key: "clients", label: "Clientes", width: 7, align: "right" },
    { key: "completeClients", label: "Completos", width: 8, align: "right" },
    { key: "incompleteClients", label: "Incompletos", width: 9, align: "right" },
    { key: "systems", label: "Centrais", width: 7, align: "right" },
    { key: "registration", label: "Cadastro", width: 10 },
    { key: "missing", label: "Pendências", width: 24 },
  ],
  clients: [
    { key: "partnerName", label: "Parceira", width: 18 },
    { key: "clientName", label: "Cliente", width: 24 },
    { key: "document", label: "CPF/CNPJ", width: 13 },
    { key: "accounts", label: "Conta(s)", width: 10 },
    { key: "brands", label: "Marca(s)", width: 13 },
    { key: "phone", label: "Telefone", width: 11 },
    { key: "city", label: "Cidade/UF", width: 10 },
    { key: "systems", label: "Centrais", width: 6, align: "right" },
    { key: "contacts", label: "Contatos", width: 6, align: "right" },
    { key: "zones", label: "Zonas", width: 6, align: "right" },
    { key: "users", label: "Usuários", width: 6, align: "right" },
    { key: "registration", label: "Cadastro", width: 9 },
    { key: "missing", label: "Pendências", width: 20 },
  ],
  events: [
    { key: "receivedAt", label: "Data/hora", width: 13 },
    { key: "partnerName", label: "Parceira", width: 15 },
    { key: "clientName", label: "Cliente", width: 20 },
    { key: "account", label: "Conta", width: 7 },
    { key: "brand", label: "Marca", width: 9 },
    { key: "eventCode", label: "Código", width: 6 },
    { key: "qualifier", label: "Qual.", width: 5 },
    { key: "description", label: "Descrição", width: 30 },
    { key: "category", label: "Categoria", width: 12 },
  ],
  occurrences: [
    { key: "openedAt", label: "Aberta em", width: 12 },
    { key: "finalizedAt", label: "Finalizada em", width: 12 },
    { key: "partnerName", label: "Parceira", width: 15 },
    { key: "clientName", label: "Cliente", width: 18 },
    { key: "account", label: "Conta", width: 7 },
    { key: "description", label: "Descrição", width: 28 },
    { key: "status", label: "Situação", width: 10 },
    { key: "operatorName", label: "Operador", width: 13 },
    { key: "observations", label: "Observação", width: 24 },
  ],
  armed: [
    { key: "partnerName", label: "Parceira", width: 22 },
    { key: "clientName", label: "Cliente", width: 28 },
    { key: "account", label: "Conta", width: 8 },
    { key: "brand", label: "Marca/Modelo", width: 18 },
    { key: "state", label: "Estado", width: 9 },
    { key: "eventCode", label: "Código", width: 7 },
    { key: "lastEvent", label: "Último evento", width: 15 },
  ],
  disarmed: [
    { key: "partnerName", label: "Parceira", width: 22 },
    { key: "clientName", label: "Cliente", width: 28 },
    { key: "account", label: "Conta", width: 8 },
    { key: "brand", label: "Marca/Modelo", width: 18 },
    { key: "state", label: "Estado", width: 9 },
    { key: "eventCode", label: "Código", width: 7 },
    { key: "lastEvent", label: "Último evento", width: 15 },
  ],
  online: [
    { key: "partnerName", label: "Parceira", width: 22 },
    { key: "clientName", label: "Cliente", width: 28 },
    { key: "account", label: "Conta", width: 8 },
    { key: "brand", label: "Marca", width: 12 },
    { key: "model", label: "Modelo", width: 14 },
    { key: "connectionStatus", label: "Status", width: 8 },
    { key: "lastCommunication", label: "Última comunicação", width: 15 },
  ],
  offline: [
    { key: "partnerName", label: "Parceira", width: 22 },
    { key: "clientName", label: "Cliente", width: 28 },
    { key: "account", label: "Conta", width: 8 },
    { key: "brand", label: "Marca", width: 12 },
    { key: "model", label: "Modelo", width: 14 },
    { key: "connectionStatus", label: "Status", width: 8 },
    { key: "lastCommunication", label: "Última comunicação", width: 15 },
  ],
  users: [
    { key: "partnerName", label: "Parceira", width: 20 },
    { key: "clientName", label: "Cliente", width: 24 },
    { key: "account", label: "Conta", width: 8 },
    { key: "brand", label: "Marca", width: 11 },
    { key: "userName", label: "Usuário", width: 24 },
    { key: "userNumber", label: "Nº", width: 5, align: "right" },
    { key: "apartmentNumber", label: "Apto.", width: 8 },
    { key: "phone", label: "Telefone", width: 12 },
    { key: "monitoringStatus", label: "Situação", width: 10 },
    { key: "active", label: "Ativo", width: 7 },
  ],
  access: [
    { key: "userName", label: "Usuário", width: 24 },
    { key: "role", label: "Perfil", width: 11 },
    { key: "firstLogin", label: "Primeiro login", width: 14 },
    { key: "firstLogout", label: "Primeira saída", width: 14 },
    { key: "lastLogin", label: "Último login", width: 14 },
    { key: "lastLogout", label: "Última saída", width: 14 },
    { key: "sessions", label: "Acessos", width: 7, align: "right" },
    { key: "connectedTime", label: "Tempo conectado", width: 12, align: "right" },
    { key: "status", label: "Situação", width: 10 },
  ],
  systems: [
    { key: "partnerName", label: "Parceira", width: 20 },
    { key: "clientName", label: "Cliente", width: 22 },
    { key: "account", label: "Conta", width: 8 },
    { key: "brand", label: "Marca", width: 11 },
    { key: "model", label: "Modelo", width: 13 },
    { key: "communicationType", label: "Comunicação", width: 11 },
    { key: "homologation", label: "Homologação", width: 18 },
    { key: "remoteCommand", label: "Comando remoto", width: 10 },
    { key: "active", label: "Situação", width: 8 },
    { key: "lastCommunication", label: "Última comunicação", width: 14 },
  ],
};

export const OCCURRENCE_STATUS_LABEL: Record<string, string> = {
  waiting: "Aguardando",
  attending: "Em atendimento",
  observing: "Em observação",
  dispatched: "Encaminhada",
  maintenance: "Manutenção",
  closed: "Finalizada",
};

export const CONNECTION_STATUS_LABEL: Record<string, string> = {
  online: "On-line",
  offline: "Off-line",
  not_monitored: "Sem monitoramento",
};

export const EVENT_CATEGORY_LABEL: Record<string, string> = {
  alarm: "Alarme",
  analytics: "Analítico",
  arm_disarm: "Arme/Desarme",
  test: "Teste",
  fault: "Falha",
  restore: "Restauração",
  system: "Sistema",
  access: "Acesso",
  arm: "Arme",
  disarm: "Desarme",
};

export const REPORT_STATUS_FILTER: Record<ReportKind, string[]> = {
  partners: ["all", "complete", "incomplete"],
  clients: ["all", "complete", "incomplete"],
  events: ["all", "arm", "disarm", "alarm", "failure"],
  occurrences: ["all", "finalized", "pending", "observing"],
  armed: [],
  disarmed: [],
  online: [],
  offline: [],
  users: [],
  access: [],
  systems: [],
};

export function formatReportDateTime(value?: string | Date | null) {
  if (!value) return "-";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  return date.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" });
}

export function formatReportDate(value?: string | Date | null) {
  if (!value) return "-";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  return date.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
}

/** Duração legível para o relatório de acessos (ex.: "2h 15min"). */
export function formatReportDuration(totalSeconds: number) {
  const seconds = Math.max(0, Math.floor(totalSeconds));
  const days = Math.floor(seconds / 86_400);
  const hours = Math.floor((seconds % 86_400) / 3_600);
  const minutes = Math.floor((seconds % 3_600) / 60);
  if (days > 0) return `${days}d ${hours}h ${minutes}min`;
  if (hours > 0) return `${hours}h ${minutes}min`;
  if (minutes > 0) return `${minutes}min`;
  return "menos de 1 min";
}

export function reportFileName(report: Pick<ReportTable, "title" | "generatedAt">, extension: "pdf" | "csv") {
  const date = new Date(report.generatedAt).toISOString().slice(0, 10);
  const slug = report.title
    .normalize("NFD")
    .replace(/[\u0300-\u036F]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return `${slug}-${date}.${extension}`;
}
