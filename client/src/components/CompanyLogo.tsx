import { useEffect, useState } from "react";
import { Building2 } from "lucide-react";
import { LOGO_DISPLAY_STYLE } from "@/lib/logoPreview";

type CompanyLogoProps = {
  src?: string | null;
  alt: string;
  className?: string;
  iconClassName?: string;
  onErrorChange?: (failed: boolean) => void;
};

export default function CompanyLogo({
  src,
  alt,
  className = "h-16 w-16",
  iconClassName = "h-6 w-6",
  onErrorChange,
}: CompanyLogoProps) {
  const [failed, setFailed] = useState(false);
  const [imageFit, setImageFit] = useState<"contain" | "cover">("contain");

  useEffect(() => {
    setFailed(false);
    setImageFit("contain");
  }, [src]);

  const baseClassName = `flex shrink-0 items-center justify-center overflow-hidden rounded-lg border border-border ${className}`;

  if (!src || failed) {
    return (
      <div
        className={`${baseClassName} bg-muted`}
        title={failed ? `A logo de ${alt} não carregou. Edite a empresa e envie novamente.` : alt}
      >
        <Building2 className={`${iconClassName} text-primary`} aria-hidden="true" />
      </div>
    );
  }

  return (
    <div className={baseClassName} style={LOGO_DISPLAY_STYLE}>
      <img
        src={src}
        alt={alt}
        className={`h-full w-full ${imageFit === "cover" ? "object-cover" : "object-contain"}`}
        style={{ filter: "drop-shadow(0 0 1px rgba(15, 23, 42, 0.9))" }}
        onLoad={(event) => {
          const image = event.currentTarget;
          const ratio = image.naturalHeight > 0 ? image.naturalWidth / image.naturalHeight : 0;
          setImageFit(ratio >= 0.82 && ratio <= 1.22 ? "cover" : "contain");
        }}
        onError={() => {
          setFailed(true);
          onErrorChange?.(true);
        }}
      />
    </div>
  );
}
