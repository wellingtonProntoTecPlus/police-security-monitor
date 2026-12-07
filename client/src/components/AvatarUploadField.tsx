import { useEffect, useRef, useState } from "react";
import { Camera, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  AVATAR_MAX_SOURCE_BYTES,
  AVATAR_MAX_UPLOAD_BYTES,
  getAvatarInitials,
  prepareAvatarFile,
} from "@/lib/resizeAvatarImage";

const ACCEPTED_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);

type AvatarUploadFieldProps = {
  name?: string | null;
  value?: string | null;
  onUpload: (dataBase64: string, mimeType: string) => Promise<string>;
  onRemove?: () => Promise<void>;
  disabled?: boolean;
  disabledReason?: string;
  title?: string;
};

export default function AvatarUploadField({
  name,
  value,
  onUpload,
  onRemove,
  disabled = false,
  disabledReason,
  title = "Foto do atendente",
}: AvatarUploadFieldProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [previewUrl, setPreviewUrl] = useState(value || "");
  const [previewError, setPreviewError] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [removing, setRemoving] = useState(false);

  useEffect(() => {
    setPreviewUrl(value || "");
    setPreviewError(false);
  }, [value]);

  async function handleFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (!ACCEPTED_TYPES.has(file.type)) {
      toast.error("Formato não aceito. Escolha uma foto PNG, JPG ou WebP.");
      return;
    }
    if (file.size > AVATAR_MAX_SOURCE_BYTES) {
      toast.error("A foto deve ter no máximo 8 MB.");
      return;
    }

    setUploading(true);
    try {
      const prepared = await prepareAvatarFile(file);
      const preparedBytes = Math.ceil((prepared.dataBase64.length * 3) / 4);
      if (preparedBytes > AVATAR_MAX_UPLOAD_BYTES) {
        throw new Error("A foto ajustada ficou acima de 1 MB. Tente uma foto menor.");
      }

      const url = await onUpload(prepared.dataBase64, prepared.mimeType);
      setPreviewUrl(url);
      setPreviewError(false);
      toast.success("Foto do atendente atualizada.");
    } catch (error: any) {
      toast.error(error?.message || "Não foi possível enviar a foto.");
    } finally {
      setUploading(false);
    }
  }

  async function handleRemove() {
    if (!onRemove) return;
    setRemoving(true);
    try {
      await onRemove();
      setPreviewUrl("");
      setPreviewError(false);
      toast.success("Foto do atendente removida.");
    } catch (error: any) {
      toast.error(error?.message || "Não foi possível remover a foto.");
    } finally {
      setRemoving(false);
    }
  }

  const busy = uploading || removing;
  const canUpload = !disabled && !busy;
  const hasPhoto = Boolean(previewUrl) && !previewError;

  return (
    <div>
      <Label>{title}</Label>
      <div className="mt-2 flex flex-wrap items-center gap-4">
        <Avatar className="h-20 w-20 border-2 border-primary/50 shadow-md">
          {hasPhoto ? (
            <AvatarImage
              src={previewUrl}
              alt={`Foto de ${name || "atendente"}`}
              className="object-cover"
              onLoadingStatusChange={(status) => {
                if (status === "error") setPreviewError(true);
              }}
            />
          ) : null}
          <AvatarFallback className="bg-primary text-primary-foreground text-xl font-bold">
            {getAvatarInitials(name)}
          </AvatarFallback>
        </Avatar>

        <div className="min-w-[230px] flex-1 space-y-2">
          <input
            ref={inputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            onChange={handleFileChange}
            className="sr-only"
          />
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!canUpload}
              onClick={() => inputRef.current?.click()}
              className="gap-2"
            >
              <Camera className="h-4 w-4" />
              {uploading ? "Enviando foto..." : hasPhoto ? "Trocar foto" : "Enviar foto"}
            </Button>
            {hasPhoto && onRemove ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={busy}
                onClick={() => void handleRemove()}
                className="gap-2 text-destructive hover:text-destructive"
              >
                <Trash2 className="h-4 w-4" />
                {removing ? "Removendo..." : "Remover"}
              </Button>
            ) : null}
          </div>
          <p className="text-xs text-muted-foreground">
            Foto nítida do rosto. O sistema recorta no centro e ajusta para 512 × 512 px (PNG, JPG ou WebP até 8 MB).
          </p>
          {previewError ? (
            <p className="text-xs font-medium text-red-700 dark:text-red-300">
              A foto salva não carregou. Envie o arquivo novamente.
            </p>
          ) : null}
          {disabledReason ? (
            <p className="text-xs font-medium text-amber-700 dark:text-amber-300">{disabledReason}</p>
          ) : null}
        </div>
      </div>
    </div>
  );
}
