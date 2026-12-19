import type { Metadata } from "next";
import StudioPage from "../_components/portfolio/StudioPage";
import Planner from "./Planner";
import "./planner.css";
export const metadata: Metadata = { title: "Project Planner", description: "Turn your business goals into a personalized website and workflow plan. Review, edit, and share your project brief with Deven." };
export const dynamic = "force-dynamic";
export default function Page() { return <StudioPage><Planner enabled={true} /></StudioPage>; }
