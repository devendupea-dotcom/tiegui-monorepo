import Link from "next/link";
import Image from "next/image";
import { siteCopy } from "../../content/siteCopy";
import PageShell from "./ui/PageShell";

export default function SiteFooter() {
  return (
    <footer className="site-footer">
      <PageShell className="site-footer__inner">
        <Link href="/" aria-label="TieGui Solutions home" className="site-footer__brand">
          <Image src="/brand/tiegui-logo.png" alt="TieGui Solutions" width={1536} height={1024} sizes="200px" className="site-footer__logo" />
        </Link>
        <p className="site-footer__tagline">{siteCopy.footer.tagline}</p>
        <nav className="site-footer__nav" aria-label="Footer">
          {siteCopy.footer.links.map((link) => (
            <Link key={link.href} href={link.href} className="site-footer__link">
              {link.label}
            </Link>
          ))}
        </nav>
        <p className="site-footer__copyright">
          {new Date().getFullYear()} {siteCopy.footer.copyright}. {siteCopy.brand.location}
        </p>
      </PageShell>
    </footer>
  );
}
