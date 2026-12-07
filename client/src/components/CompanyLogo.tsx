import { useEffect, useState } from "react";
import { Building2 } from "lucide-react";
import { LOGO_CHECKERBOARD_STYLE } from "@/lib/logoPreview";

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
  className = "h-10 w-24",
  iconClassName = "h-5 w-5",
  onErrorChange,
}: CompanyLogoProps) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  const baseClassName = `flex shrink-0 items-center justify-center overflow-hidden rounded-md border border-border p-1 ${className}`;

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
    <div className={baseClassName} style={LOGO_CHECKERBOARD_STYLE}>
      <img
        src={src}
        alt={alt}
        className="h-full w-full object-contain"
        style={{ filter: "drop-shadow(0 0 1px rgba(15, 23, 42, 0.9))" }}
        onError={() => {
          setFailed(true);
          onErrorChange?.(true);
        }}
      />
    </div>
  );
}
