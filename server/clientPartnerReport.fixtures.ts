import type { ClientPartnerReportRaw } from "./clientPartnerReport";

/** Massa de teste do relatório: duas parceiras, clientes com e sem central. */
export function createClientPartnerReportFixture(): ClientPartnerReportRaw {
  return {
    partners: [
      { id: 1, name: "Police Electronics LTDA", cnpj: "12.345.678/0001-90", phone: "(11) 3333-1000", whatsapp: "(11) 99999-1000", email: "contato@police.com.br", city: "São Paulo", state: "SP", isActive: true },
      { id: 2, name: "Alarme Seguro ME", cnpj: "98.765.432/0001-10", phone: "(11) 3444-2000", whatsapp: null, email: "operacao@alarmeseguro.com.br", city: "Campinas", state: "SP", isActive: true },
    ],
    clients: [
      {
        id: 10, partnerCompanyId: 1, name: "Mais Baterias Comércio LTDA", fantasyName: "Mais Baterias", type: "pj", propertyType: "company",
        document: "11.222.333/0001-44", phone: "(11) 3555-1234", whatsapp: "(11) 98888-1234", email: "financeiro@maisbaterias.com.br",
        address: "Rua das Palmeiras", number: "250", complement: "Galpão 2", neighborhood: "Vila Industrial", city: "São Paulo", state: "SP", zipCode: "04000-000",
        notes: "Chave do portão com o zelador.", isActive: true, monitoringStatus: "active", monitoringStatusReason: null, monitoringStatusUntil: null,
        createdAt: new Date("2025-03-14T12:00:00Z"),
      },
      {
        id: 11, partnerCompanyId: 1, name: "Condomínio Jardim das Flores", fantasyName: "Jardim das Flores", type: "pj", propertyType: "condominium",
        document: "22.333.444/0001-55", phone: "(11) 3666-4321", whatsapp: null, email: null,
        address: "Av. das Flores", number: "1200", complement: null, neighborhood: "Jardim Paulista", city: "São Paulo", state: "SP", zipCode: "01415-000",
        notes: null, isActive: true, monitoringStatus: "blocked", monitoringStatusReason: "Inadimplência", monitoringStatusUntil: null,
        createdAt: new Date("2024-11-02T12:00:00Z"),
      },
      {
        id: 12, partnerCompanyId: 1, name: "Maria Aparecida Souza", fantasyName: null, type: "pf", propertyType: "residence",
        document: "123.456.789-00", phone: "(11) 97777-0101", whatsapp: null, email: "maria@exemplo.com",
        address: "Rua dos Ipês", number: "77", complement: null, neighborhood: "Centro", city: "Osasco", state: "SP", zipCode: "06000-000",
        notes: null, isActive: false, monitoringStatus: "active", monitoringStatusReason: null, monitoringStatusUntil: null,
        createdAt: new Date("2026-01-20T12:00:00Z"),
      },
      {
        id: 20, partnerCompanyId: 2, name: "Padaria Pão Quente", fantasyName: "Pão Quente", type: "pj", propertyType: "company",
        document: "33.444.555/0001-66", phone: "(19) 3777-8899", whatsapp: "(19) 99999-7788", email: "padaria@exemplo.com",
        address: "Rua Sete de Setembro", number: "45", complement: null, neighborhood: "Cambuí", city: "Campinas", state: "SP", zipCode: "13000-000",
        notes: null, isActive: true, monitoringStatus: "suspended", monitoringStatusReason: "Manutenção", monitoringStatusUntil: new Date("2099-01-01T00:00:00Z"),
        createdAt: new Date("2025-08-01T12:00:00Z"),
      },
    ],
    systems: [
      {
        id: 100, clientId: 10, account: "0337", brand: "JFL", model: "Active 20", firmwareVersion: "2.1.4", communicationType: "both",
        serialNumber: "0123456789", macAddress: "A1B2C3", imeiGprs: "112233", simCardNumber: "8955 0102 1234 5678 90", simPhoneNumber: "(11) 91234-5678",
        isepId: "1234", viawebCode: "0055", partitions: 2, installDate: new Date("2025-03-20T12:00:00Z"), batteryDate: new Date("2026-03-20T12:00:00Z"),
        isActive: true, isOnline: true, lastCommunication: new Date("2026-12-06T11:45:00Z"),
      },
      {
        id: 101, clientId: 10, account: "0340", brand: "INTELBRAS", model: "AMT 4010", firmwareVersion: null, communicationType: "gprs",
        serialNumber: null, macAddress: null, imeiGprs: "445566", simCardNumber: null, simPhoneNumber: null,
        isepId: null, viawebCode: null, partitions: 1, installDate: null, batteryDate: null,
        isActive: true, isOnline: false, lastCommunication: new Date("2026-12-05T22:10:00Z"),
      },
      {
        id: 102, clientId: 10, account: "0299", brand: "VETTI", model: null, firmwareVersion: null, communicationType: "ethernet",
        serialNumber: null, macAddress: null, imeiGprs: null, simCardNumber: null, simPhoneNumber: null,
        isepId: null, viawebCode: null, partitions: 1, installDate: null, batteryDate: null,
        isActive: false, isOnline: false, lastCommunication: null,
      },
      {
        id: 200, clientId: 20, account: "0044", brand: "COMPATEC", model: "Compact", firmwareVersion: null, communicationType: "ethernet",
        serialNumber: null, macAddress: "D4E5F6", imeiGprs: null, simCardNumber: null, simPhoneNumber: null,
        isepId: null, viawebCode: null, partitions: 1, installDate: new Date("2025-08-05T12:00:00Z"), batteryDate: null,
        isActive: true, isOnline: true, lastCommunication: new Date("2026-12-06T11:50:00Z"),
      },
    ],
    contacts: [
      { id: 1, clientId: 10, alarmSystemId: 100, name: "Carlos Pereira", phone: "(11) 98888-1111", whatsapp: "(11) 98888-1111", email: "carlos@maisbaterias.com.br", role: "Proprietário", password: "1234", counterPassword: "4321", coercionPassword: "9999", priority: 1, isActive: true },
      { id: 2, clientId: 10, alarmSystemId: 100, name: "Ana Lima", phone: "(11) 97777-2222", whatsapp: null, email: null, role: "Gerente", password: "5678", counterPassword: null, coercionPassword: null, priority: 2, isActive: true },
      { id: 3, clientId: 10, alarmSystemId: 101, name: "Zelador João", phone: "(11) 96666-3333", whatsapp: null, email: null, role: "Zelador", password: null, counterPassword: null, coercionPassword: null, priority: 1, isActive: true },
      { id: 4, clientId: 20, alarmSystemId: 200, name: "Pedro Padeiro", phone: "(19) 99999-7788", whatsapp: null, email: null, role: "Proprietário", password: "2468", counterPassword: null, coercionPassword: null, priority: 1, isActive: true },
    ],
    zones: [
      { id: 1, alarmSystemId: 100, zoneNumber: 1, name: "Porta principal", type: "perimeter", partition: 1, isActive: true },
      { id: 2, alarmSystemId: 100, zoneNumber: 2, name: "Depósito", type: "internal", partition: 1, isActive: true },
      { id: 3, alarmSystemId: 100, zoneNumber: 3, name: "Botão de pânico", type: "panic", partition: 2, isActive: true },
      { id: 4, alarmSystemId: 100, zoneNumber: 4, name: "Zona antiga", type: "perimeter", partition: 2, isActive: false },
      { id: 5, alarmSystemId: 200, zoneNumber: 1, name: "Frente da loja", type: "perimeter", partition: 1, isActive: true },
    ],
    users: [
      { id: 1, alarmSystemId: 100, userNumber: 0, name: "Carlos Pereira", apartmentNumber: null, phone: "(11) 98888-1111", password: "1234", counterPassword: "4321", coercionPassword: "9999", isActive: true },
      { id: 2, alarmSystemId: 100, userNumber: 1, name: "Ana Lima", apartmentNumber: null, phone: "(11) 97777-2222", password: "5678", counterPassword: null, coercionPassword: null, isActive: true },
      { id: 3, alarmSystemId: 200, userNumber: 2, name: "Pedro Padeiro", apartmentNumber: null, phone: "(19) 99999-7788", password: "2468", counterPassword: null, coercionPassword: null, isActive: true },
    ],
    procedures: [
      { id: 1, clientId: 10, procedureType: "alarm", title: "Disparo na área comercial", description: "Ligar para Carlos, confirmar o código de senha e enviar o tático. Se não atender em 3 minutos, acionar a viatura.", priority: 1, isActive: true },
      { id: 2, clientId: 10, procedureType: "general", title: "Abertura fora do horário", description: "Solicitar a senha de coação; em caso de dúvida, não avisar no local e acionar a polícia.", priority: 2, isActive: true },
      { id: 3, clientId: 20, procedureType: "panic", title: "Pânico no balcão", description: "Acionar imediatamente a viatura mais próxima e ligar para o responsável.", priority: 1, isActive: true },
    ],
  };
}
