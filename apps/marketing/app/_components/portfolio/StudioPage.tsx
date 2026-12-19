import type { ReactNode } from "react";
import SiteHeader from "../SiteHeader";
import SiteFooter from "../SiteFooter";
import StudioMotion from "./StudioMotion";
import "../../portfolio.css";
export default function StudioPage({ children }: { children: ReactNode }) {
  return <div className="tg-site pf-site"><a className="pf-skip" href="#main-content">Skip to content</a><SiteHeader /><StudioMotion /><main id="main-content">{children}<section className="pf-page-contact pf-container"><h2>Have a project in mind?</h2><a className="pf-button pf-button--dark" href="/contact">Let’s talk <span aria-hidden="true">↗</span></a></section></main><SiteFooter /></div>;
}
