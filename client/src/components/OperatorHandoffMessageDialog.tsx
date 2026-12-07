import { useState } from "react";
import { trpc } from "@/lib/trpc";
import { Button } from "./ui/button";
import { toast } from "sonner";

type RecipientType = "next" | "operator" | "group";

export default function OperatorHandoffMessageDialog({ onClose }: { onClose: () => void }) {
  const [recipientType, setRecipientType] = useState<RecipientType>("next");
  const [toUserId, setToUserId] = useState("");
  const [groupId, setGroupId] = useState("");
  const [message, setMessage] = useState("");
  const recipients = trpc.operatorShift.recipients.useQuery(undefined, { retry: false });
  const groups = trpc.operatorShift.messageGroups.useQuery(undefined, { retry: false });
  const nextShift = trpc.operatorShift.logoutPreview.useQuery(undefined, { retry: false });
  const nextOperators = nextShift.data?.nextOperators?.length
    ? nextShift.data.nextOperators
    : nextShift.data?.availableRecipients || [];
  const send = trpc.operatorShift.sendMessage.useMutation({
    onSuccess: () => { toast.success("Mensagem de passagem registrada."); onClose(); },
    onError: (error) => toast.error(error.message),
  });
  const sendGroup = trpc.operatorShift.sendGroupMessage.useMutation({
    onSuccess: (result) => { toast.success(`Mensagem enviada ao grupo (${result.recipientCount} destinatários).`); onClose(); },
    onError: (error) => toast.error(error.message),
  });
  const sending = send.isPending || sendGroup.isPending;
  const nextRecipientsError = nextShift.error;
  const recipientMissing = recipientType === "group"
    ? !groupId || Boolean(groups.error) || !groups.data?.length
    : !toUserId || (recipientType === "next" ? Boolean(nextRecipientsError) : Boolean(recipients.error));
  const canSend = !sending && !recipientMissing && message.trim().length >= 10;

  function submit() {
    if (recipientType === "group") {
      sendGroup.mutate({ groupId: Number(groupId), message });
      return;
    }
    send.mutate({ toUserId: Number(toUserId), message });
  }

  return <div className="fixed inset-0 z-[96] flex items-center justify-center bg-black/70 p-4" role="dialog" aria-modal="true" aria-label="Escrever mensagem de passagem de turno">
    <div className="w-full max-w-lg rounded-xl border border-primary/40 bg-card text-card-foreground shadow-2xl">
      <div className="border-b border-border px-5 py-4">
        <h2 className="text-lg font-semibold">Mensagem de passagem</h2>
        <p className="mt-1 text-sm text-muted-foreground">Recado interno auditado para o próximo turno. Não cria ocorrência, não envia comando e não modifica a agenda do cliente.</p>
      </div>
      <div className="space-y-4 p-5">
        <div role="tablist" aria-label="Destinatário da mensagem" className="grid grid-cols-3 gap-2">
          <Button type="button" role="tab" aria-selected={recipientType === "next"} variant={recipientType === "next" ? "default" : "outline"} onClick={() => { setRecipientType("next"); setToUserId(""); }}>Próximo turno</Button>
          <Button type="button" role="tab" aria-selected={recipientType === "operator"} variant={recipientType === "operator" ? "default" : "outline"} onClick={() => { setRecipientType("operator"); setToUserId(""); }}>Uma pessoa</Button>
          <Button type="button" role="tab" aria-selected={recipientType === "group"} variant={recipientType === "group" ? "default" : "outline"} onClick={() => { setRecipientType("group"); setGroupId(""); }}>Um grupo</Button>
        </div>

        {recipientType === "next" ? <label className="block text-sm font-semibold text-foreground">Operador do próximo turno
          <select value={toUserId} onChange={(event) => setToUserId(event.target.value)} className="mt-1 h-10 w-full rounded border border-input bg-background px-3 text-foreground" aria-label="Operador do próximo turno">
            <option value="">Selecione o operador do próximo turno</option>
            {nextOperators.map((person: any) => <option key={person.userId} value={person.userId}>{person.name}{person.shiftCode ? ` · ${person.shiftCode}` : ""}</option>)}
          </select>
          {nextShift.isLoading ? <span className="mt-1 block text-xs text-muted-foreground">Consultando a escala do próximo turno...</span> : null}
          {nextRecipientsError ? <span role="alert" className="mt-1 block text-xs text-destructive">{nextRecipientsError.message}</span> : null}
          {!nextShift.isLoading && !nextRecipientsError && nextOperators.length === 0 ? <span className="mt-1 block text-xs text-amber-700 dark:text-amber-300">Nenhum operador encontrado para o próximo turno. Use “Uma pessoa” para escolher um destinatário.</span> : null}
        </label> : recipientType === "operator" ? <label className="block text-sm font-semibold text-foreground">Destinatário
          <select value={toUserId} onChange={(event) => setToUserId(event.target.value)} className="mt-1 h-10 w-full rounded border border-input bg-background px-3 text-foreground" aria-label="Destinatário da mensagem">
            <option value="">Selecione o operador</option>{recipients.data?.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}
          </select>
        </label> : <label className="block text-sm font-semibold text-foreground">Grupo
          <select value={groupId} onChange={(event) => setGroupId(event.target.value)} className="mt-1 h-10 w-full rounded border border-input bg-background px-3 text-foreground" aria-label="Grupo destinatário da mensagem">
            <option value="">Selecione o grupo</option>{groups.data?.map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}
          </select>
          {groups.isLoading ? <span className="mt-1 block text-xs text-muted-foreground">Carregando grupos...</span> : null}
          {groups.error ? <span role="alert" className="mt-1 block text-xs text-destructive">{groups.error.message}</span> : null}
          {!groups.isLoading && !groups.error && !groups.data?.length ? <span className="mt-1 block text-xs text-muted-foreground">Você ainda não participa de grupos ativos.</span> : null}
        </label>}

        <label className="block text-sm font-semibold text-foreground">Mensagem <span className="text-red-600">*</span>
          <textarea value={message} onChange={(event) => setMessage(event.target.value)} rows={5} maxLength={4000} className="mt-1 w-full rounded border border-input bg-background p-3 text-foreground" placeholder="Ex.: Sra. Fernanda pediu fechamento às 23h. Ajuste a exceção da agenda da conta e confirme." />
        </label>
        <p className={`text-xs ${message.trim().length >= 10 ? "text-emerald-700" : "text-muted-foreground"}`}>Mínimo de 10 caracteres. O destinatário verá a mensagem no sino de mensagens.</p>
        {recipients.error && recipientType === "operator" ? <p className="text-sm text-destructive">{recipients.error.message}</p> : null}
      </div>
      <div className="flex justify-end gap-2 border-t border-border px-5 py-4">
        <Button variant="outline" onClick={onClose} disabled={sending}>Cancelar</Button>
        <Button disabled={!canSend} onClick={submit}>{sending ? "Registrando..." : "Enviar mensagem"}</Button>
      </div>
    </div>
  </div>;
}
