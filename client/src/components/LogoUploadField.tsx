import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  LOGO_MAX_SOURCE_BYTES,
  LOGO_MAX_UPLOAD_BYTES,
  prepareLogoFile,
} from "@/lib/resizeLogoImage";

const ACCEPTED_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);

const CHECKERBOARD_STYLE: CSSProperties = {
  backgroundColor: "var(--logo-preview-bg, #f8fafc)",
  backgroundImage:
    "linear-gradient(45deg, var(--logo-preview-checker, rgba(100,116,139,0.18)) 25%, transparent 25%), " +
    "linear-gradient(-45deg, var(--logo-preview-checker, rgba(100,116,139,0.18)) 25%, transparent 25%), " +
    "linear-gradient(45deg, transparent 75%, var(--logo-preview-checker, rgba(100,116,139,0.18)) 75%), " +
    "linear-gradient(-45deg, transparent 75%, var(--logo-preview-checker, rgba(100,116,139,0.18)) 75%)",
  backgroundSize: "12px 12px",
  backgroundPosition: "0 0, 0 6px, 6px -6px, -6px 0px",
};

type LogoUploadFieldProps = {
  value: string;
  onChange: (value: string) => void;
  onUpload: (dataBase64: string, mimeType: string) => Promise<string>;
  uploadDisabled?: boolean;
  uploadDisabledReason?: string;
  title?: string;
};

export default function LogoUploadField({
  value,
  onChange,
  onUpload,
  uploadDisabled = false,
  uploadDisabledReason,
  title = "Logo da empresa",
}: LogoUploadFieldProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [previewError, setPreviewError] = useState(false);

  useEffect(() => {
    setPreviewError(false);
  }, [value]);

  async function handleFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (!ACCEPTED_TYPES.has(file.type)) {
      toast.error("Formato não aceito. Escolha uma imagem PNG, JPG ou WebP.");
      return;
    }
    if (file.size > LOGO_MAX_SOURCE_BYTES) {
      toast.error("A imagem deve ter no máximo 8 MB.");
      return;
    }

    setUploading(true);
    try {
      const prepared = await prepareLogoFile(file);
      const preparedBytes = Math.ceil((prepared.dataBase64.length * 3) / 4);
      if (preparedBytes > LOGO_MAX_UPLOAD_BYTES) {
        throw new Error("A logo ajustada ficou acima de 1 MB. Tente uma imagem menor.");
      }

      const url = await onUpload(prepared.dataBase64, prepared.mimeType);
      onChange(url);
      toast.success("Logo enviada e salva com sucesso.");
    } catch (error: any) {
      toast.error(error?.message || "Não foi possível enviar a logo.");
    } finally {
      setUploading(false);
    }
  }

  const canUpload = !uploadDisabled && !uploading;

  return (
    <div>
      <Label>{title}</Label>
      <div className="mt-1 flex flex-wrap items-center gap-4">
        <div
          className="flex h-24 w-40 shrink-0 items-center justify-center overflow-hidden rounded-md border border-border p-2"
          style={CHECKERBOARD_STYLE}
        >
          {value && !previewError ? (
            <img src={value} alt={title} className="h-full w-full object-contain" onError={() => setPreviewError(true)} />
          ) : (
            <Upload className="h-6 w-6 text-muted-foreground" aria-hidden="true" />
          )}
        </div>
        <div className="min-w-[240px] flex-1 space-y-2">
          <input ref={inputRef} type="file" accept="image/png,image/jpeg,image/webp" onChange={handleFileChange} className="sr-only" />
          <Button type="button" variant="outline" disabled={!canUpload} onClick={() => inputRef.current?.click()} className="gap-2">
            <Upload className="h-4 w-4" />
            {uploading ? "Enviando..." : "Enviar logo"}
          </Button>
          <p className="text-xs text-muted-foreground">PNG, JPG ou WebP · até 8 MB</p>
          <p className="text-xs text-muted-foreground">Ajuste automático para até 640 × 256 px, sem cortes.</p>
          {uploadDisabledReason && <p className="text-xs font-medium text-amber-700 dark:text-amber-300">{uploadDisabledReason}</p>}
        </div>
      </div>
      <div className="mt-3">
        <Label className="text-xs text-muted-foreground">URL externa alternativa (opcional)</Label>
        <Input value={value} onChange={(event) => onChange(event.target.value)} placeholder="Use o envio acima sempre que possível" className="mt-1" />
      </div>
    </div>
  );
}
