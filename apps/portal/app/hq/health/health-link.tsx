"use client";

import { useLocale } from "next-intl";
import { usePathname } from "next/navigation";
import { useHealth } from "./use-health";
import styles from "../hq.module.css";

function parseSummary(value: { count: number }) {
  if (!Number.isSafeInteger(value?.count) || value.count < 0) throw Error();
  return value;
}

export default function HealthLink() {
  const es = useLocale().startsWith("es");
  const current = usePathname() === "/hq/health";
  const { data, error } = useHealth(current ? null : "/api/hq/health?summary=1", parseSummary);
  const count = current || error ? 0 : data?.count ?? 0;
  return (
    <a href="/hq/health" data-glass="nav" aria-current={current ? "page" : undefined}
      className={styles.healthLink}>
      <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" fill="none"
        stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M2 12h5l3.5-9 4.5 18 3-9h4" />
      </svg>
      <span>{es ? <>Estado<span className={styles.healthLong}> del sistema</span></> : <><span className={styles.healthPrefix}>System </span>health</>}</span>
      {count > 0 && <span className={styles.healthCount} aria-hidden="true">{count > 99 ? "99+" : count}</span>}
      <span className={styles.healthAnnouncement} role="status">{count > 0 ? (es ? count + " por revisar" : count + (count === 1 ? " needs attention" : " need attention")) : ""}</span>
    </a>
  );
}
