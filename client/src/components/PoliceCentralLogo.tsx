import { useId } from "react";

type PoliceCentralLogoProps = {
  className?: string;
  markClassName?: string;
  wordmarkClassName?: string;
  showWordmark?: boolean;
  subtitle?: boolean;
};

/** Marca vetorial do Police Central: escudo, pulso de rádio e ponto de comando. */
export default function PoliceCentralLogo({
  className = "",
  markClassName = "",
  wordmarkClassName = "",
  showWordmark = true,
  subtitle = true,
}: PoliceCentralLogoProps) {
  const gradientId = `pc-logo-${useId().replace(/:/g, "")}`;

  const mark = (
    <svg
      viewBox="0 0 48 48"
      width="42"
      height="42"
      className={`pc-brand-mark ${markClassName}`.trim()}
      role={showWordmark ? undefined : "img"}
      aria-label={showWordmark ? undefined : "Police Central"}
      aria-hidden={showWordmark ? true : undefined}
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
    >
      <defs>
        <linearGradient id={gradientId} x1="8" y1="4" x2="40" y2="44" gradientUnits="userSpaceOnUse">
          <stop stopColor="#2563EB" />
          <stop offset="1" stopColor="#0B4EA2" />
        </linearGradient>
      </defs>
      <path
        d="M24 3.5 41 10v11.5c0 10.7-6.8 18.9-17 22.9-10.2-4-17-12.2-17-22.9V10L24 3.5Z"
        fill={`url(#${gradientId})`}
      />
      <path
        d="M24 8.2 36.5 13v8.4c0 7.6-5 13.6-12.5 16.9-7.5-3.3-12.5-9.3-12.5-16.9V13L24 8.2Z"
        stroke="white"
        strokeOpacity=".92"
        strokeWidth="1.8"
      />
      <path d="M24 14.5v10.2" stroke="white" strokeWidth="3.2" strokeLinecap="round" />
      <path d="M17.5 20.2a6.5 6.5 0 0 1 13 0" stroke="white" strokeWidth="2.6" strokeLinecap="round" />
      <path d="M13.5 24a10.5 10.5 0 0 1 21 0" stroke="white" strokeOpacity=".55" strokeWidth="2" strokeLinecap="round" />
      <circle cx="24" cy="29.5" r="2.6" fill="#F97316" />
      <path d="M15 34.5h18" stroke="#F97316" strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  );

  if (!showWordmark) return mark;

  return (
    <span className={`pc-brand-logo ${className}`.trim()}>
      {mark}
      <span className={`pc-brand-wordmark ${wordmarkClassName}`.trim()}>
        <span className="pc-brand-name">
          <span>POLICE</span>
          <strong>CENTRAL</strong>
        </span>
        {subtitle ? <span className="pc-brand-tagline">SECURITY &amp; MONITORING</span> : null}
      </span>
    </span>
  );
}
