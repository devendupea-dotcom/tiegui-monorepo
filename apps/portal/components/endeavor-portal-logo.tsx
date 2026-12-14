import type { EndeavorPortalBrand } from "@/lib/endeavor-portal";
import styles from "./endeavor-portal-logo.module.css";

export default function EndeavorPortalLogo({
  brand,
}: {
  brand: EndeavorPortalBrand;
}) {
  return (
    <span className={styles.logo}>
      {/* Tenant artwork can be a private signed URL. Load it directly. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={brand.logoUrl} alt={brand.name} />
    </span>
  );
}
