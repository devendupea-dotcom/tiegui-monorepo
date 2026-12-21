"use client";
import { usePathname } from "next/navigation";
import styles from "./hq.module.css";

const primary = [
  ["/hq", "Today"],
  ["/hq/inbox", "Leads"],
  ["/hq/businesses", "Companies"],
  ["/hq/calendar", "Calendar"],
] as const;

export default function HqNav() {
  const pathname = usePathname();
  return (
    <nav className={styles.nav} aria-label="HQ navigation">
      {primary.map(([href, label]) => {
        const current = pathname === href || (href !== "/hq" && pathname.startsWith(href + "/")) || (label === "Leads" && pathname.startsWith("/hq/leads/"));
        return <a data-glass="nav" key={href} href={href} aria-current={current ? "page" : undefined}>{label}</a>;
      })}
    </nav>
  );
}
