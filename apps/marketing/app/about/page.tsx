import type { Metadata } from "next";
import StudioPage from "../_components/portfolio/StudioPage";
import OwnerSection from "../_components/portfolio/OwnerSection";
export const metadata: Metadata = {"title": "Meet Deven", "description": "Meet Deven, the designer and builder behind TieGui Solutions."};
const steps = [
  {
    title: "First, your business.",
    text: "We talk about your customers, your goals, and what could work better. I learn the business before I design for it.",
  },
  {
    title: "Then, a clear direction.",
    text: "We shape the design and agree on the pages, features, scope, and price. You know what we’re building and why.",
  },
  {
    title: "Build it together.",
    text: "I handle the design and development, with your feedback along the way. We check the details before launch.",
  },
  {
    title: "Launch. Keep improving.",
    text: "Your site goes live, your team gets a handoff, and we can plan ongoing improvements as your needs change.",
  },
];

export default function Page() { return <StudioPage><header className="pf-page-heading pf-container"><p className="pf-eyebrow">MEET DEVEN</p><h1 className="pf-page-title">Your builder.<br/><em>From start to finish.</em></h1></header><OwnerSection />        <section id="playbook" className="pf-section pf-process">
          <div className="pf-container">
            <div className="pf-section-head">
              <div>
                <p className="pf-eyebrow">05 / FROM IDEA TO LAUNCH</p>
                <h2>
                  A thoughtful process.
                  <br />
                  <em>A clear next step.</em>
                </h2>
              </div>
            </div>
            <div className="pf-process-grid">
              {steps.map((step, i) => (
                <article key={step.title}>
                  <span>0{i + 1}</span>
                  <h3>{step.title}</h3>
                  <p>{step.text}</p>
                </article>
              ))}
            </div>
          </div>
        </section>
</StudioPage>; }
