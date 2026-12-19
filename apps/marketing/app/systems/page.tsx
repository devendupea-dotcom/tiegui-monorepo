import type { Metadata } from "next";
import StudioPage from "../_components/portfolio/StudioPage";
import SystemsSection from "../_components/portfolio/SystemsSection";

export const metadata: Metadata = {"title": "Custom systems & AI", "description": "Custom workflows and AI-assisted tools designed around the way your business works."};

export default function Page() { return <StudioPage><header className="pf-page-heading pf-container"><p className="pf-eyebrow">CUSTOM SYSTEMS & AI</p><h1 className="pf-page-title">Less admin.<br/><em>More room to work.</em></h1><p className="pf-page-intro">Tools for the work behind the website. Explore what a connected workflow could look like for your team.</p></header><div className="pf-container pf-planner-invite"><div><p className="pf-eyebrow">START WITH YOUR BUSINESS</p><h2>What could this look like for you?</h2><p>Try eight hands-on examples, from organizing customer inquiries to preparing updates and proposal outlines.</p></div><a className="pf-button pf-button--dark" href="/ai-demo">See AI in action ↗</a></div><SystemsSection /></StudioPage>; }
