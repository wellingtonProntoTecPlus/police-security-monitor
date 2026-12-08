import bcrypt from "bcryptjs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { appRouter } from "./routers";
import * as db from "./db";
import type { TrpcContext } from "./_core/context";
import { registerOperatorSocket, unregisterOperatorSocket } from "./_core/operatorShiftRuntime";

function loginContext() {
  const cookieCalls: Array<{ name: string; value: string; options: Record<string, unknown> }> = [];
  const ctx: TrpcContext = {
    user: null,
    req: { protocol: "http", headers: {} } as TrpcContext["req"],
    res: {
      cookie: (name: string, value: string, options: Record<string, unknown>) => cookieCalls.push({ name, value, options }),
    } as TrpcContext["res"],
  };
  return { ctx, cookieCalls };
}

async function mockOperator(password: string) {
  vi.spyOn(db, "getUserByEmail").mockResolvedValue({
    id: 15,
    openId: "login-audio",
    email: "operador@example.com",
    name: "Operador",
    loginMethod: "local",
    role: "operator",
    password: await bcrypt.hash(password, 4),
    createdAt: new Date(),
    updatedAt: new Date(),
    lastSignedIn: new Date(), avatarUrl: null,
  } as any);
  vi.spyOn(db, "updateUserLastSignedIn").mockResolvedValue(undefined as any);
}

describe("auth.login", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    unregisterOperatorSocket(99);
  });

  it("aceita a mesma senha cadastrada do usuário e atualiza a sessão", async () => {
    const password = "SenhaConfirmada123";
    const { ctx, cookieCalls } = loginContext();
    await mockOperator(password);
    vi.spyOn(db, "listActiveAuthSessionIds").mockResolvedValue([]);
    vi.spyOn(db, "replaceActiveAuthSession").mockResolvedValue({ sessionId: 123, revokedSessionIds: [] });

    const result = await appRouter.createCaller(ctx).auth.login({ email: "operador@example.com", password });

    expect(result).toMatchObject({ success: true, user: { id: 15, email: "operador@example.com" } });
    expect(cookieCalls).toHaveLength(1);
    expect(db.updateUserLastSignedIn).toHaveBeenCalledWith(15);
    expect(db.replaceActiveAuthSession).toHaveBeenCalledWith(15, expect.any(String), expect.any(Date), expect.any(Date), { forceReplace: false });
  });

  it("devolve as ocorrências à fila e entra quando a sessão anterior ficou sem conexão", async () => {
    const password = "SenhaConfirmada123";
    const { ctx } = loginContext();
    await mockOperator(password);
    vi.spyOn(db, "listActiveAuthSessionIds").mockResolvedValue([99]);
    const release = vi.spyOn(db, "releaseAbandonedOperatorSessions").mockResolvedValue({ releasedIncidentIds: [7], revokedSessionIds: [99] });
    vi.spyOn(db, "replaceActiveAuthSession").mockResolvedValue({ sessionId: 124, revokedSessionIds: [] });

    const result = await appRouter.createCaller(ctx).auth.login({ email: "operador@example.com", password });

    expect(result).toMatchObject({ success: true, user: { id: 15 } });
    expect(release).toHaveBeenCalledWith({ userId: 15, operatorName: "Operador" });
    expect(db.replaceActiveAuthSession).toHaveBeenCalled();
  });

  it("substitui imediatamente a sessão anterior do admin, mesmo com ocorrência aberta", async () => {
    const password = "SenhaConfirmada123";
    const { ctx } = loginContext();
    await mockOperator(password);
    vi.spyOn(db, "getUserByEmail").mockResolvedValue({
      id: 1, openId: "admin", email: "admin@example.com", name: "Administrador", loginMethod: "local",
      role: "admin", password: await bcrypt.hash(password, 4), createdAt: new Date(), updatedAt: new Date(), lastSignedIn: new Date(), avatarUrl: null,
    } as any);
    const list = vi.spyOn(db, "listActiveAuthSessionIds");
    vi.spyOn(db, "replaceActiveAuthSession").mockResolvedValue({ sessionId: 125, revokedSessionIds: [99] });

    const result = await appRouter.createCaller(ctx).auth.login({ email: "admin@example.com", password });

    expect(result).toMatchObject({ success: true, user: { id: 1 } });
    expect(list).not.toHaveBeenCalled();
    expect(db.replaceActiveAuthSession).toHaveBeenCalledWith(1, expect.any(String), expect.any(Date), expect.any(Date), { forceReplace: true });
  });

  it("orienta a aguardar quando a sessão anterior ainda está conectada e tem ocorrências abertas", async () => {
    const password = "SenhaConfirmada123";
    const { ctx } = loginContext();
    await mockOperator(password);
    registerOperatorSocket(99);
    vi.spyOn(db, "listActiveAuthSessionIds").mockResolvedValue([99]);
    const release = vi.spyOn(db, "releaseAbandonedOperatorSessions");
    vi.spyOn(db, "replaceActiveAuthSession").mockRejectedValue(new Error("Você tem ocorrências pendentes na sessão anterior."));

    await expect(appRouter.createCaller(ctx).auth.login({ email: "operador@example.com", password }))
      .rejects.toThrow("aguarde até 1 minuto");
    expect(release).not.toHaveBeenCalled();
  });
});
