import { Button } from "@/components/ui/button";
import { PROCEDURE_TYPE_LABELS, type ProcedureType } from "@shared/operationalProcedures";

type Procedure = { id: number; title: string; description: string; procedureType?: string };
type Props = { eventType?: ProcedureType; procedures: Procedure[]; hasSpecificProcedure?: boolean; isLoading?: boolean; error?: unknown; clientIdentified: boolean; onRetry: () => void; onViewAll?: () => void; light?: boolean };

export default function OperationalProcedurePanel({ eventType = "general", procedures, hasSpecificProcedure, isLoading, error, clientIdentified, onRetry, onViewAll, light = false }: Props) {
  return <section aria-label="Protocolo de atendimento" className={light ? "pc-card pc-procedure-panel" : "rounded-lg border border-primary/30 bg-primary/5 p-4"}>
    <div className={light ? "pc-card-head" : "flex items-start justify-between gap-3"}>
      <div><h3 className={light ? "" : "text-base font-bold text-foreground"}>Providências operacionais</h3><p className={light ? "pc-hint mt-0.5" : "mt-0.5 text-xs text-muted-foreground"}>Orientações cadastradas para este cliente — {PROCEDURE_TYPE_LABELS[eventType]}.</p></div>
      {onViewAll && <Button variant="outline" size="sm" className="pc-procedure-view-all" onClick={onViewAll}>Ver tudo</Button>}
    </div>
    {!clientIdentified ? <p role="alert" className={light ? "pc-procedure-alert" : "mt-3 rounded-md border border-amber-500/40 p-3 text-sm text-amber-200"}>Cliente não identificado. Não é possível consultar seu protocolo de atendimento.</p>
      : isLoading ? <p role="status" className={light ? "pc-hint mt-2" : "mt-3 text-sm text-muted-foreground"}>Consultando protocolo de atendimento…</p>
      : error ? <div role="alert" className={light ? "pc-procedure-alert" : "mt-3 rounded-md border border-destructive/40 p-3 text-sm"}>Não foi possível consultar o protocolo. Não considere este atendimento como sem orientações. <Button variant="outline" size="sm" onClick={onRetry}>Tentar novamente</Button></div>
      : <div className="mt-4 space-y-3">
        {!hasSpecificProcedure && <p role="alert" className={light ? "pc-procedure-alert" : "rounded-md border border-amber-500/40 bg-amber-500/5 p-3 text-sm text-amber-200"}>Nenhum protocolo de {PROCEDURE_TYPE_LABELS[eventType].toLowerCase()} cadastrado para este cliente. Solicite as orientações ao supervisor; anotações do atendimento não substituem o protocolo.</p>}
        <div className={light ? "space-y-3" : "max-h-64 space-y-2 overflow-y-auto pr-1"}>{procedures.map(procedure => <article key={procedure.id} className={light ? "pc-procedure-item" : "rounded-md border border-primary/20 bg-black/20 p-3"}>
          <p className={light ? "pc-procedure-type" : "text-[10px] font-bold uppercase tracking-wide text-primary"}>{PROCEDURE_TYPE_LABELS[(procedure.procedureType || "general") as ProcedureType] || "Orientação cadastrada"}</p>
          <h4 className={light ? "" : "mt-1 font-semibold text-foreground"}>{procedure.title}</h4>
          <p className={light ? "" : "mt-1 whitespace-pre-wrap break-words text-sm leading-relaxed text-foreground"}>{procedure.description}</p>
        </article>)}</div>
      </div>}
  </section>;
}
