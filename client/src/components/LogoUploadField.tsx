import { useEffect, useRef, useState } from "react";
import { Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { LOGO_DISPLAY_STYLE } from "@/lib/logoPreview";
import {
  LOGO_MAX_SOURCE_BYTES,
  LOGO_MAX_UPLOAD_BYTES,
  prepareLogoFile,
} from "@/lib/resizeLogoImage";

const ACCEPTED_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);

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
  const [legacyLayout, setLegacyLayout] = useState(false);
  const [imageFit, setImageFit] = useState<"contain" | "cover">("contain");

  useEffect(() => {
    setPreviewError(false);
    setLegacyLayout(false);
    setImageFit("contain");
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
          className="flex h-28 w-28 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-border shadow-sm"
          style={LOGO_DISPLAY_STYLE}
          title="Prévia do card quadrado usado na lista de empresas"
        >
          {value && !previewError ? (
            <img
              src={value}
              alt={title}
              className={`h-full w-full ${imageFit === "cover" ? "object-cover" : "object-contain"}`}
              onLoad={(event) => {
                const image = event.currentTarget;
                const ratio = image.naturalHeight > 0 ? image.naturalWidth / image.naturalHeight : 0;
                setImageFit(ratio >= 0.82 && ratio <= 1.22 ? "cover" : "contain");
                setLegacyLayout(image.naturalWidth === 640 && image.naturalHeight === 256);
              }}
              onError={() => setPreviewError(true)}
            />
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
          <p className="text-xs text-muted-foreground">A logo é ajustada para ocupar o card quadrado, sem distorcer a arte.</p>
          {value && previewError && (
            <p className="text-xs font-medium text-red-700 dark:text-red-300">
              A logo salva não carregou. Envie o arquivo novamente ou informe outra URL.
            </p>
          )}
          {value && legacyLayout && !previewError && (
            <p className="text-xs font-medium text-amber-700 dark:text-amber-300">
              Esta logo ainda está no formato antigo (640 × 256). Reenvie o arquivo para aplicar o card quadrado.
            </p>
          )}
          {uploadDisabledReason && <p className="text-xs font-medium text-amber-700 dark:text-amber-300">{uploadDisabledReason}</p>}
        </div>
      </div>
      <details className="mt-3">
        <summary className="cursor-pointer text-xs font-medium text-muted-foreground">
          Usar URL externa (opcional)
        </summary>
        <div className="mt-2">
          <Label className="text-xs text-muted-foreground">Endereço da imagem</Label>
          <Input value={value} onChange={(event) => onChange(event.target.value)} placeholder="Use o envio acima sempre que possível" className="mt-1" />
        </div>
      </details>
    </div>
  );
}
