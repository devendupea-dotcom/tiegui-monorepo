import type { Metadata } from "next";
import StudioPage from "../_components/portfolio/StudioPage";
import ResultsSection from "../_components/portfolio/ResultsSection";
export const metadata: Metadata = {"title": "Client results", "description": "See business-reported results from Velocity Landscapes and Vern’s Transmission."};

export default function Page() { return <StudioPage><header className="pf-page-heading pf-container"><p className="pf-eyebrow">CLIENT RESULTS</p><h1 className="pf-page-title">The work.<br/><em>And what came next.</em></h1></header><ResultsSection /></StudioPage>; }
