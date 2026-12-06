import { useEffect, useState } from "react";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { AlertTriangle, Loader2, Mail } from "lucide-react";
import type { ReportKind } from "@shared/reportCenter";

type ReportEmailDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  kind: ReportKind;
  filters?: Record<string, unknown>;
  reportTitle: string;
  disabled?: boolean;
};

export default function ReportEmailDialog({ open, onOpenChange, kind, filters, reportTitle, disabled }: ReportEmailDialogProps) {
  const [to, setTo] = useState("");
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [format, setFormat] = useState<"pdf" | "csv">("pdf");
  const { data: emailStatus } = trpc.reportExport.emailStatus.useQuery(undefined, { enabled: open });
  const emailMutation = trpc.reportExport.email.useMutation({
    onSuccess: (result) => {
      toast.success(`Relatório enviado para ${result.to}.`);
      onOpenChange(false);
      setMessage("");
    },
    onError: (error) => toast.error(error.message),
  });

  useEffect(() => {
    if (!open) return;
    setSubject(reportTitle ? `${reportTitle} — Police Central` : "Relatório — Police Central");
  }, [open, reportTitle]);

  function handleSend() {
    if (!to.trim()) {
      toast.error("Informe o e-mail do destinatário.");
      return;
    }
    emailMutation.mutate({
      kind,
      filters: filters as any,
      format,
      to: to.trim(),
      subject: subject.trim() || undefined,
      message: message.trim() || undefined,
    });
  }

  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="max-w-lg">
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2"><Mail className="h-5 w-5" /> Enviar relatório por e-mail</DialogTitle>
        <DialogDescription>
          O arquivo é gerado no servidor e anexado à mensagem. O destinatário recebe exatamente os filtros aplicados neste relatório.
        </DialogDescription>
      </DialogHeader>

      {emailStatus && !emailStatus.configured ? <div className="flex items-start gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-300">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
        <span>{emailStatus.message}</span>
      </div> : null}

      <div className="space-y-3">
        <div className="space-y-1.5">
          <Label htmlFor="report-email-to">Destinatário</Label>
          <Input id="report-email-to" type="email" placeholder="cliente@empresa.com.br" value={to} onChange={(event) => setTo(event.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="report-email-subject">Assunto</Label>
          <Input id="report-email-subject" value={subject} onChange={(event) => setSubject(event.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label>Formato do anexo</Label>
          <Select value={format} onValueChange={(value) => setFormat(value as "pdf" | "csv")}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="pdf">PDF</SelectItem>
              <SelectItem value="csv">CSV (Excel)</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="report-email-message">Mensagem (opcional)</Label>
          <Textarea id="report-email-message" rows={3} placeholder="Observações para o destinatário…" value={message} onChange={(event) => setMessage(event.target.value)} />
        </div>
      </div>

      <DialogFooter>
        <Button variant="outline" onClick={() => onOpenChange(false)}>Cancelar</Button>
        <Button onClick={handleSend} disabled={disabled || emailMutation.isPending || (emailStatus ? !emailStatus.configured : false)}>
          {emailMutation.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Mail className="mr-2 h-4 w-4" />}
          {emailMutation.isPending ? "Enviando…" : "Enviar"}
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}
