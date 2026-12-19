import Image from "next/image";

/** The original website artwork, framed around its TG mark without altering it. */
export default function TieGuiBrand({
  compact = false,
  subtitle,
}: {
  compact?: boolean;
  subtitle?: string;
}) {
  return (
    <span className={`tiegui-brand${compact ? " tiegui-brand--compact" : ""}`}>
      <span className="tiegui-brand-symbol" aria-hidden="true">
        <Image
          src="/brand/tiegui-logo.png"
          alt=""
          width={1536}
          height={1024}
          sizes={compact ? "120px" : "180px"}
          className="tiegui-brand-artwork"
          priority
        />
      </span>
      <span className="tiegui-brand-wordmark">
        <strong>
          TieGui<span>Solutions</span>
        </strong>
        {subtitle ? <small>{subtitle}</small> : null}
      </span>
    </span>
  );
}
