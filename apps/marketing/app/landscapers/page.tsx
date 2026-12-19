import type { Metadata } from "next";
import Image from "next/image";
import SiteHeader from "../_components/SiteHeader";
import SiteFooter from "../_components/SiteFooter";
import "../portfolio.css";
import "../home-studio.css";
import "../home-premium.css";
import "../vibrant.css";
import "../industry-pages.css";

export const metadata: Metadata = {
  title: "Websites for Landscapers | TieGui Solutions",
  description:
    "Project-led websites for landscapers, with real work, clear services, and a thoughtful estimate inquiry.",
};

export default function AutoRepairPage() {
  return (
    <div className="tg-site pf-site tg-home auto-shops niche-landscape">
      <a className="pf-skip" href="#main-content">
        Skip to content
      </a>
      <SiteHeader />
      <main id="main-content">
        <section className="hs-hero">
          <div className="pf-container">
            <div className="hs-topline">
              <span>WEBSITES FOR LANDSCAPERS</span>
              <span>TIEGUI SOLUTIONS / BUILT BY DEVEN</span>
            </div>
            <div className="hs-hero-grid">
              <div className="hs-hero-copy">
                <p className="pf-eyebrow">YOUR CRAFT. CLEARLY PRESENTED.</p>
                <h1>
                  Show your work.
                  <br />
                  Inspire their
                  <br />
                  <em>next project.</em>
                </h1>
              </div>
              <div className="niche-intro">
                <p>
                  A project-led website that shows your craftsmanship, explains
                  your services, and gives homeowners a clear way to start an
                  estimate conversation.
                </p>
                <div className="hs-actions">
                  <a className="pf-button" href="/contact#audit-request">
                    Let’s talk about your business ↗
                  </a>
                  <a className="pf-text-link" href="#shop-work">
                    See Velocity’s website ↓
                  </a>
                </div>
                <div className="hs-signature">
                  <p>
                    Website design and development.
                    <br />
                    Built around the work you want to showcase.
                  </p>
                </div>
              </div>
            </div>
            <div className="auto-proof">
              <p className="pf-eyebrow">FROM THE TIEGUI PORTFOLIO</p>
              <a
                href="https://www.velocitylandscapes.com"
                target="_blank"
                rel="noopener noreferrer"
              >
                <div className="niche-framebar" aria-hidden="true">
                  <i />
                  <span>velocitylandscapes.com</span>
                  <b>↗</b>
                </div>
                <Image
                  src="/images/work/velocity-website.png"
                  alt="Velocity Landscapes website from TieGui’s portfolio"
                  width={1280}
                  height={720}
                  sizes="(max-width: 760px) 92vw, 1280px"
                  priority
                />
                <div className="auto-caption">
                  <strong>Velocity Landscapes</strong>
                  <span>Explore the website ↗</span>
                </div>
              </a>
              <p>Web design · Project portfolio · Lead capture</p>
            </div>
            <div className="hs-bottomline">
              <span>REAL PROJECTS</span>
              <span>PROJECT FIT</span>
              <span>ESTIMATE CONVERSATIONS</span>
            </div>
          </div>
        </section>
        <section id="shop-work" className="pf-section auto-band niche-case">
          <div className="pf-container auto-two">
            <div>
              <p className="pf-eyebrow">A REAL PORTFOLIO EXAMPLE</p>
              <h2>
                Velocity
                <br />
                <em>Landscapes.</em>
              </h2>
            </div>
            <div>
              <p className="auto-lead">Built to make the work stand out.</p>
              <p>
                TieGui’s portfolio includes a project-led website for Cesar’s
                landscaping business, with a project portfolio and a clear
                estimate path.
              </p>
              <p className="auto-note">
                The example here is the website work. Admin tools and AI are
                optional projects discussed separately.
              </p>
              <a
                className="pf-text-link"
                href="https://www.velocitylandscapes.com"
                target="_blank"
                rel="noopener noreferrer"
              >
                View Velocity’s website ↗
              </a>
            </div>
          </div>
        </section>
        <section className="pf-section niche-capabilities">
          <div className="pf-container">
            <div className="pf-section-head">
              <div>
                <p className="pf-eyebrow">FROM FIRST LOOK TO ESTIMATE</p>
                <h2>
                  Let your projects
                  <br />
                  <em>start the conversation.</em>
                </h2>
              </div>
              <p>
                Help a homeowner move from inspiration to a useful conversation
                about their property, priorities, and the work you take on.
              </p>
            </div>
            <div className="auto-grid">
              <article>
                <span>01 / THE WORK</span>
                <h3>Make the craftsmanship visible.</h3>
                <p>
                  Organize real project photography by service and project type,
                  with context about the work. Help homeowners see the kinds of
                  spaces you build.
                </p>
              </article>
              <article>
                <span>02 / PROJECT FIT</span>
                <h3>Explain where you can help.</h3>
                <p>
                  Present your services and service area clearly. Explain your
                  estimate process so people understand how to begin and what
                  information to prepare.
                </p>
              </article>
              <article>
                <span>03 / ESTIMATE REQUESTS</span>
                <h3>Start with the property.</h3>
                <p>
                  An inquiry can ask for location, project type, priorities, and
                  photos where useful. Your team reviews the request and
                  confirms whether a site visit makes sense.
                </p>
              </article>
            </div>
          </div>
        </section>
        <section className="pf-section niche-systems">
          <div className="pf-container auto-two">
            <div>
              <p className="pf-eyebrow">OPTIONAL / SYSTEMS & AI</p>
              <h2>
                Start with the site.
                <br />
                <em>Build from there.</em>
              </h2>
            </div>
            <div>
              <p className="auto-lead">
                Have a process that takes too much back-and-forth?
              </p>
              <p>
                We can discuss tracking inquiries and customers, organizing
                follow-up, or connecting the tools you already use. Each
                workflow needs its own scope, integration review, and agreed
                costs.
              </p>
              <p className="auto-note">
                AI can assist with routine admin and draft follow-up for your
                team to review. Site conditions, estimates, scheduling, and
                project commitments stay with your team.
              </p>
            </div>
          </div>
        </section>
        <section className="pf-section auto-band niche-close">
          <div className="pf-container auto-two">
            <div>
              <p className="pf-eyebrow">LET’S TALK ABOUT YOUR BUSINESS</p>
              <h2>
                A clear first step.
                <br />
                <em>A scope that fits.</em>
              </h2>
            </div>
            <div>
              <p className="auto-lead">Tell Deven what you build.</p>
              <p>
                Share your current website, project photos, services, and
                service area. We’ll discuss how to present your work and shape
                the estimate inquiry, then agree on the scope.
              </p>
              <div className="hs-actions">
                <a className="pf-button" href="/contact#audit-request">
                  Let’s talk about your business ↗
                </a>
                <a className="pf-text-link" href="/investment">
                  Investment ↗
                </a>
              </div>
            </div>
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
