"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { siteCopy } from "../../content/siteCopy";
import ButtonLink from "./ui/ButtonLink";
import PageShell from "./ui/PageShell";

export default function SiteHeader() {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!menuOpen) return undefined;

    const previousFocus = document.activeElement as HTMLElement | null;
    const previousOverflow = document.documentElement.style.overflow;
    const desktop = window.matchMedia("(min-width: 921px)");
    const handleResize = () => {
      if (desktop.matches) setMenuOpen(false);
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setMenuOpen(false);
      }
      if (event.key !== "Tab") return;
      const controls = menuRef.current?.querySelectorAll<HTMLElement>(
        "a[href], button:not([disabled])",
      );
      if (!controls?.length) return;
      const first = controls[0];
      const last = controls[controls.length - 1];
      if (!menuRef.current?.contains(document.activeElement)) {
        event.preventDefault();
        (event.shiftKey ? last : first)?.focus();
      } else if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    };
    document.documentElement.style.overflow = "hidden";
    const focusTimer = window.setTimeout(() => {
      menuRef.current?.querySelector<HTMLButtonElement>("button")?.focus();
    }, 200);
    window.addEventListener("keydown", handleKey);
    desktop.addEventListener("change", handleResize);
    return () => {
      window.clearTimeout(focusTimer);
      document.documentElement.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKey);
      desktop.removeEventListener("change", handleResize);
      if (previousFocus?.isConnected && previousFocus.getClientRects().length)
        previousFocus.focus({ preventScroll: true });
    };
  }, [menuOpen]);

  return (
    <header className="site-header">
      <PageShell className="site-header__shell">
        <div className="site-header__inner">
          <Link
            href="/"
            className="site-brand"
            aria-label="TieGui Solutions home"
          >
            <span className="site-brand__artwork-frame">
              <Image
                src="/brand/tiegui-logo.png"
                alt=""
                width={1536}
                height={1024}
                sizes="160px"
                className="site-brand__artwork"
                priority
              />
            </span>
            <span className="site-brand__text">{siteCopy.brand.name}</span>
          </Link>

          <nav className="site-nav" aria-label="Primary">
            {siteCopy.nav.links.map((link) => (
              <Link key={link.href} href={link.href} className="site-nav__link">
                {link.label}
              </Link>
            ))}
          </nav>

          <div className="site-header__actions">
            <ButtonLink
              href={siteCopy.nav.primaryCta.href}
              label={siteCopy.nav.primaryCta.label}
              className="site-header__cta"
            />
            <button
              type="button"
              className="site-header__menu-toggle"
              onClick={() => setMenuOpen((current) => !current)}
              aria-expanded={menuOpen}
              aria-controls="site-mobile-menu"
              aria-haspopup="dialog"
              aria-label="Toggle navigation menu"
            >
              <span />
              <span />
              <span />
            </button>
          </div>
        </div>
      </PageShell>

      <button
        type="button"
        className={`site-mobile-backdrop${menuOpen ? " is-open" : ""}`}
        aria-label="Close navigation menu"
        aria-hidden="true"
        tabIndex={-1}
        onClick={() => setMenuOpen(false)}
      />

      <aside
        ref={menuRef}
        id="site-mobile-menu"
        role="dialog"
        aria-modal={menuOpen ? true : undefined}
        aria-label="Navigation"
        inert={!menuOpen}
        className={`site-mobile-nav${menuOpen ? " is-open" : ""}`}
        aria-hidden={!menuOpen}
        onClick={(event) => {
          if ((event.target as HTMLElement).closest("a")) setMenuOpen(false);
        }}
      >
        <div className="site-mobile-nav__top">
          <p className="site-mobile-nav__title">Navigation</p>
          <button
            type="button"
            className="site-mobile-nav__close"
            onClick={() => setMenuOpen(false)}
            aria-label="Close menu"
          >
            X
          </button>
        </div>
        <nav className="site-mobile-nav__links" aria-label="Mobile primary">
          {siteCopy.nav.links.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              onClick={() => setMenuOpen(false)}
            >
              {link.label}
            </Link>
          ))}
        </nav>
        <ButtonLink
          href={siteCopy.nav.primaryCta.href}
          label={siteCopy.nav.primaryCta.label}
          className="site-mobile-nav__cta"
        />
      </aside>
    </header>
  );
}
