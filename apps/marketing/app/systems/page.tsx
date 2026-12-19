import type { Metadata } from "next";
import StudioPage from "../_components/portfolio/StudioPage";
import SystemsSection from "../_components/portfolio/SystemsSection";
import IntelligenceLab from "../_components/portfolio/IntelligenceLab";
export const metadata: Metadata = {"title": "Custom systems & AI", "description": "Custom workflows and AI-assisted tools designed around the way your business works."};

export default function Page() { return <StudioPage><header className="pf-page-heading pf-container"><p className="pf-eyebrow">CUSTOM SYSTEMS & AI</p><h1 className="pf-page-title">Less admin.<br/><em>More room to work.</em></h1><p className="pf-page-intro">Tools for the work behind the website. Explore what a connected workflow could look like for your team.</p></header><SystemsSection /><IntelligenceLab /></StudioPage>; }
