import type { Metadata } from "next";
import StudioPage from "../_components/portfolio/StudioPage";
import Showcase from "./Showcase";
import "./showcase.css";
import "./studio.css";
export const metadata: Metadata = { title: "What could AI do for your business?", description: "Try ten interactive examples of practical AI-assisted workflows: customer inquiries, project updates, property listings, and proposal outlines. See the input, the draft, and the human review." };
export default function Page() { return <StudioPage><Showcase /></StudioPage>; }
