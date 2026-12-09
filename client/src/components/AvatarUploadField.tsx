import { useEffect, useRef, useState } from "react";
import { Camera, RotateCcw, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  AVATAR_MAX_SOURCE_BYTES,
  AVATAR_MAX_UPLOAD_BYTES,
  AVATAR_MAX_ZOOM,
  AVATAR_MIN_ZOOM,
  getAvatarCropLayout,
  getAvatarInitials,
  prepareAvatarFile,
} from "@/lib/resizeAvatarImage";

const ACCEPTED_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);
const CROP_PREVIEW_SIZE = 256;
const ZOOM_STEP = 0.01;

type AvatarUploadFieldProps = {
  name?: string | null;
  value?: string | null;
  onUpload: (dataBase64: string, mimeType: string) => Promise<string>;
  onRemove?: () => Promise<void>;
  disabled?: boolean;
  disabledReason?: string;
  title?: string;
};

type ImageSize = {
  width: number;
  height: number;
};

function clampUnit(value: number): number {
  return Math.min(1, Math.max(-1, value));
}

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
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    panX: number;
    panY: number;
  } | null>(null);
  const [previewUrl, setPreviewUrl] = useState(value || "");
  const [previewError, setPreviewError] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [cropFile, setCropFile] = useState<File | null>(null);
  const [cropUrl, setCropUrl] = useState("");
  const [cropImageSize, setCropImageSize] = useState<ImageSize | null>(null);
  const [zoom, setZoom] = useState(AVATAR_MIN_ZOOM);
  const [panX, setPanX] = useState(0);
  const [panY, setPanY] = useState(0);
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    setPreviewUrl(value || "");
    setPreviewError(false);
  }, [value]);

  useEffect(() => {
    if (!cropUrl) return;
    return () => {
      if (typeof URL.revokeObjectURL === "function") URL.revokeObjectURL(cropUrl);
    };
  }, [cropUrl]);

  const previewLayout = cropImageSize
    ? getAvatarCropLayout(cropImageSize.width, cropImageSize.height, CROP_PREVIEW_SIZE, {
        zoom,
        panX,
        panY,
      })
    : null;

  function resetCropSelection() {
    dragRef.current = null;
    setDragging(false);
    setCropFile(null);
    setCropUrl("");
    setCropImageSize(null);
    setZoom(AVATAR_MIN_ZOOM);
    setPanX(0);
    setPanY(0);
  }

  function cancelCrop() {
    if (uploading) return;
    resetCropSelection();
  }

  function resetCropPosition() {
    if (uploading) return;
    setZoom(AVATAR_MIN_ZOOM);
    setPanX(0);
    setPanY(0);
  }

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
    if (typeof URL.createObjectURL !== "function") {
      toast.error("Não foi possível abrir a prévia da foto. Tente novamente.");
      return;
    }

    setCropFile(file);
    setCropUrl(URL.createObjectURL(file));
    setCropImageSize(null);
    setZoom(AVATAR_MIN_ZOOM);
    setPanX(0);
    setPanY(0);
  }

  async function handleApplyCrop() {
    if (!cropFile || uploading) return;
    setUploading(true);
    try {
      const prepared = await prepareAvatarFile(cropFile, { zoom, panX, panY });
      const preparedBytes = Math.ceil((prepared.dataBase64.length * 3) / 4);
      if (preparedBytes > AVATAR_MAX_UPLOAD_BYTES) {
        throw new Error("A foto ajustada ficou acima de 1 MB. Tente uma foto menor.");
      }

      const url = await onUpload(prepared.dataBase64, prepared.mimeType);
      setPreviewUrl(url);
      setPreviewError(false);
      resetCropSelection();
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

  function handleCropPointerDown(event: React.PointerEvent<HTMLDivElement>) {
    if (!previewLayout || uploading) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      panX,
      panY,
    };
    setDragging(true);
  }

  function handleCropPointerMove(event: React.PointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId || !previewLayout) return;
    const deltaX = event.clientX - drag.startX;
    const deltaY = event.clientY - drag.startY;
    setPanX(previewLayout.maxX > 0 ? clampUnit(drag.panX + deltaX / previewLayout.maxX) : 0);
    setPanY(previewLayout.maxY > 0 ? clampUnit(drag.panY + deltaY / previewLayout.maxY) : 0);
  }

  function handleCropPointerEnd(event: React.PointerEvent<HTMLDivElement>) {
    if (dragRef.current?.pointerId !== event.pointerId) return;
    dragRef.current = null;
    setDragging(false);
    if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }

  const busy = uploading || removing;
  const canUpload = !disabled && !busy && !cropFile;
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
            Arraste a foto e use o zoom para enquadrar o rosto antes de salvar. Envie PNG, JPG ou WebP até 8 MB; a foto final fica em 512 × 512 px.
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

      {cropFile && cropUrl ? (
        <div
          className="fixed inset-0 z-[95] flex items-center justify-center bg-black/75 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="avatar-crop-title"
        >
          <div className="w-full max-w-md rounded-xl border border-border bg-card text-card-foreground shadow-2xl">
            <div className="flex items-start justify-between gap-3 border-b border-border px-5 py-4">
              <div>
                <h3 id="avatar-crop-title" className="text-base font-semibold">
                  Ajustar foto
                </h3>
                <p className="mt-1 text-xs text-muted-foreground">
                  Arraste a foto e use o zoom para deixar o rosto bem enquadrado.
                </p>
              </div>
              <button
                type="button"
                onClick={cancelCrop}
                disabled={uploading}
                className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-50"
                aria-label="Cancelar ajuste"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="p-5">
              <div
                className={`relative mx-auto h-[256px] w-[256px] touch-none overflow-hidden rounded-xl border-2 border-primary/70 bg-muted ${
                  previewLayout ? (dragging ? "cursor-grabbing" : "cursor-grab") : "cursor-wait"
                }`}
                onPointerDown={handleCropPointerDown}
                onPointerMove={handleCropPointerMove}
                onPointerUp={handleCropPointerEnd}
                onPointerCancel={handleCropPointerEnd}
                aria-label="Área de ajuste da foto"
              >
                <img
                  src={cropUrl}
                  alt="Prévia do enquadramento da foto"
                  draggable={false}
                  className="pointer-events-none absolute max-w-none select-none"
                  style={
                    previewLayout
                      ? {
                          width: `${previewLayout.displayWidth}px`,
                          height: `${previewLayout.displayHeight}px`,
                          left: `${previewLayout.left}px`,
                          top: `${previewLayout.top}px`,
                        }
                      : { visibility: "hidden" }
                  }
                  onLoad={(event) => {
                    const width = event.currentTarget.naturalWidth;
                    const height = event.currentTarget.naturalHeight;
                    if (width > 0 && height > 0) setCropImageSize({ width, height });
                  }}
                />
                {!previewLayout ? (
                  <div className="absolute inset-0 grid place-items-center text-xs font-medium text-muted-foreground">
                    Carregando prévia...
                  </div>
                ) : null}
                <div className="pointer-events-none absolute inset-0 ring-1 ring-inset ring-white/50" />
                <div className="pointer-events-none absolute inset-x-0 top-1/3 border-t border-white/30" />
                <div className="pointer-events-none absolute inset-x-0 bottom-1/3 border-t border-white/30" />
                <div className="pointer-events-none absolute inset-y-0 left-1/3 border-l border-white/30" />
                <div className="pointer-events-none absolute inset-y-0 right-1/3 border-l border-white/30" />
              </div>

              <p className="mt-2 text-center text-xs text-muted-foreground">
                Arraste para posicionar. Use o zoom para aproximar ou afastar.
              </p>

              <div className="mt-4">
                <div className="flex items-center justify-between gap-3">
                  <Label htmlFor="avatar-crop-zoom" className="text-xs font-semibold">
                    Zoom
                  </Label>
                  <span className="text-xs font-medium tabular-nums text-muted-foreground">
                    {Math.round(zoom * 100)}%
                  </span>
                </div>
                <input
                  id="avatar-crop-zoom"
                  type="range"
                  min={AVATAR_MIN_ZOOM}
                  max={AVATAR_MAX_ZOOM}
                  step={ZOOM_STEP}
                  value={zoom}
                  onChange={(event) => setZoom(Number(event.target.value))}
                  disabled={uploading}
                  aria-label="Zoom da foto"
                  className="mt-2 w-full accent-primary"
                />
              </div>

              <div className="mt-5 flex flex-wrap items-center justify-between gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={resetCropPosition}
                  disabled={uploading}
                  className="gap-2"
                >
                  <RotateCcw className="h-4 w-4" />
                  Centralizar
                </Button>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" variant="outline" size="sm" onClick={cancelCrop} disabled={uploading}>
                    Cancelar
                  </Button>
                  <Button type="button" size="sm" onClick={() => void handleApplyCrop()} disabled={uploading}>
                    {uploading ? "Enviando..." : "Salvar foto"}
                  </Button>
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
