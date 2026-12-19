import type { Metadata } from "next";
import StudioPage from "../_components/portfolio/StudioPage";
import WorkGallery from "../_components/portfolio/WorkGallery";
export const metadata: Metadata = {"title": "Selected work", "description": "Explore custom websites across landscapes, real estate, therapy, auto services, and local businesses."};

export default function Page() { return <StudioPage><section className="pf-section pf-work"><div className="pf-container"><p className="pf-eyebrow">THE PORTFOLIO</p><h1 className="pf-page-title">Different businesses.<br/><em>Distinctly their own.</em></h1><p className="pf-page-intro">Nine websites. Five industries. Explore the design and tools built around each business.</p><WorkGallery /></div></section></StudioPage>; }
