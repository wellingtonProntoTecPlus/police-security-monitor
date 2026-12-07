import { NOT_ADMIN_ERR_MSG, UNAUTHED_ERR_MSG } from '@shared/const';
import { initTRPC, TRPCError } from "@trpc/server";
import superjson from "superjson";
import type { TrpcContext } from "./context";

const TECHNICAL_DATABASE_ERROR = /Failed query|SQLSTATE|ER_[A-Z_]+|Unknown column|doesn't exist|Duplicate entry|ECONNREFUSED|ETIMEDOUT|PROTOCOL_CONNECTION_LOST|Access denied for user|getaddrinfo/i;
const FRIENDLY_DATABASE_ERROR = "Não foi possível concluir a operação no banco de dados agora. Tente novamente em instantes. Se o problema continuar, acione o suporte.";

const t = initTRPC.context<TrpcContext>().create({
  transformer: superjson,
  errorFormatter({ shape, error }) {
    const technical = TECHNICAL_DATABASE_ERROR.test(error.message)
      || TECHNICAL_DATABASE_ERROR.test(String((error.cause as any)?.message || ""));
    if (technical) {
      // O detalhe técnico fica no log do servidor; o operador recebe uma orientação clara.
      console.error("[tRPC] Falha técnica de banco sanitizada para o usuário:", error.message);
      return { ...shape, message: FRIENDLY_DATABASE_ERROR };
    }
    return shape;
  },
});

export const router = t.router;
export const publicProcedure = t.procedure;

const requireUser = t.middleware(async opts => {
  const { ctx, next } = opts;

  if (!ctx.user) {
    throw new TRPCError({
      code: "UNAUTHORIZED",
      message: ctx.authSessionInvalid ? "SESSION_REPLACED_OR_EXPIRED" : UNAUTHED_ERR_MSG,
    });
  }

  return next({
    ctx: {
      ...ctx,
      user: ctx.user,
    },
  });
});

export const protectedProcedure = t.procedure.use(requireUser);

export const adminProcedure = t.procedure.use(
  t.middleware(async opts => {
    const { ctx, next } = opts;

    if (!ctx.user || ctx.user.role !== 'admin') {
      throw new TRPCError({ code: "FORBIDDEN", message: NOT_ADMIN_ERR_MSG });
    }

    return next({
      ctx: {
        ...ctx,
        user: ctx.user,
      },
    });
  }),
);
