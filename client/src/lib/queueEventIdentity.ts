export type QueueIdentityEvent = {
  account?: string | null;
  brand?: string | null;
  alarmSystemId?: number | null;
  incidentSystemId?: number | null;
  clientId?: number | null;
  incidentClientId?: number | null;
  clientName?: string | null;
  incidentClientName?: string | null;
};

type SystemIdentity = {
  id: number;
  account?: string | null;
  brand?: string | null;
  clientId?: number | null;
};

type ClientIdentity = {
  id: number;
  name?: string | null;
  fantasyName?: string | null;
};

function normalizeIdentity(value?: string | null) {
  return (value || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
}

function numericIdentifier(value?: number | null) {
  return Number.isInteger(value) && Number(value) > 0 ? Number(value) : undefined;
}

/**
 * Resolve a central usando primeiro os IDs persistidos no evento/incidente.
 * Uma conta Contact ID repetida nunca pode selecionar o primeiro sistema da
 * lista: sem ID e sem candidato único, não há sistema resolvido.
 */
export function resolveQueueEventSystem<T extends SystemIdentity>(event: QueueIdentityEvent, systems: readonly T[]): T | null {
  const persistedSystemId = numericIdentifier(event.alarmSystemId) ?? numericIdentifier(event.incidentSystemId);
  if (persistedSystemId) return systems.find((system) => system.id === persistedSystemId) || null;

  const account = normalizeIdentity(event.account);
  if (!account) return null;
  const brand = normalizeIdentity(event.brand);
  const eventClientId = numericIdentifier(event.clientId) ?? numericIdentifier(event.incidentClientId);
  const accountCandidates = systems.filter((system) => {
    if (normalizeIdentity(system.account) !== account) return false;
    return !brand || normalizeIdentity(system.brand) === brand;
  });

  if (eventClientId) {
    const clientCandidates = accountCandidates.filter((system) => system.clientId === eventClientId);
    return clientCandidates.length === 1 ? clientCandidates[0] : null;
  }
  return accountCandidates.length === 1 ? accountCandidates[0] : null;
}

/** A identificação persistida do evento tem precedência sobre qualquer aproximação visual. */
export function resolveQueueEventClient<T extends ClientIdentity>(event: QueueIdentityEvent, system: SystemIdentity | null, clients: readonly T[]): T | null {
  const clientId = numericIdentifier(event.clientId)
    ?? numericIdentifier(event.incidentClientId)
    ?? numericIdentifier(system?.clientId);
  return clientId ? clients.find((client) => client.id === clientId) || null : null;
}

/**
 * Nome exibido na fila e no cabeçalho do atendimento. O nome persistido no
 * incidente é a fonte de verdade quando a lista lateral ainda não carregou ou
 * está filtrada por outro escopo. Assim a conta 0003, compartilhada por várias
 * centrais, não cai no falso aviso "CONTA NÃO CADASTRADA".
 */
export function resolveQueueClientDisplayName<T extends ClientIdentity>(
  event: QueueIdentityEvent,
  client: T | null,
): string {
  const resolvedClientName = client?.fantasyName || client?.name;
  if (resolvedClientName) return resolvedClientName;

  const persistedName = (event.incidentClientName || "").trim();
  if (persistedName) return persistedName;

  const eventName = (event.clientName || "").trim();
  if (eventName && !/^CONTA NÃO CADASTRADA/i.test(eventName)) return eventName;

  if (event.account === "0000") return "CONTA DO SISTEMA (0000)";
  return event.account ? `CONTA NÃO CADASTRADA (${event.account})` : "CONTA DO SISTEMA (0000)";
}
