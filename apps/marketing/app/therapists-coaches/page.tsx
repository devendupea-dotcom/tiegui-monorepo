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
  title: "Websites for Therapists & Coaches | TieGui Solutions",
  description:
    "Personal websites for therapists and coaches, with room for your approach, services, and consultation path.",
};

export default function AutoRepairPage() {
  return (
    <div className="tg-site pf-site tg-home auto-shops niche-practice">
      <a className="pf-skip" href="#main-content">
        Skip to content
      </a>
      <SiteHeader />
      <main id="main-content">
        <section className="hs-hero">
          <div className="pf-container">
            <div className="hs-topline">
              <span>WEBSITES FOR THERAPISTS & COACHES</span>
              <span>TIEGUI SOLUTIONS / BUILT BY DEVEN</span>
            </div>
            <div className="hs-hero-grid">
              <div className="hs-hero-copy">
                <p className="pf-eyebrow">YOUR PRACTICE. YOUR VOICE.</p>
                <h1>
                  A thoughtful space.
                  <br />A clearer way
                  <br />
                  <em>to connect.</em>
                </h1>
              </div>
              <div className="niche-intro">
                <p>
                  A personal website that helps people understand your approach,
                  explore your services, and feel informed about taking the
                  first step.
                </p>
                <div className="hs-actions">
                  <a className="pf-button" href="/contact#audit-request">
                    Let’s talk about your practice ↗
                  </a>
                  <a className="pf-text-link" href="#shop-work">
                    See Cherry on Top ↓
                  </a>
                </div>
                <div className="hs-signature">
                  <p>
                    Website design and development.
                    <br />
                    Built around the way you welcome new clients.
                  </p>
                </div>
              </div>
            </div>
            <div className="auto-proof">
              <p className="pf-eyebrow">FROM THE TIEGUI PORTFOLIO</p>
              <a
                href="https://www.cherryontoptherapyandcoaching.com"
                target="_blank"
                rel="noopener noreferrer"
              >
                <div className="niche-framebar" aria-hidden="true">
                  <i />
                  <span>cherryontoptherapyandcoaching.com</span>
                  <b>↗</b>
                </div>
                <Image
                  src="/images/work/cherry-website.png"
                  alt="Cherry on Top website from TieGui’s portfolio"
                  width={1280}
                  height={720}
                  sizes="(max-width: 760px) 92vw, 1280px"
                  priority
                />
                <div className="auto-caption">
                  <strong>Cherry on Top</strong>
                  <span>Explore the website ↗</span>
                </div>
              </a>
              <p>Web design · Personal brand · Consultations</p>
            </div>
            <div className="hs-bottomline">
              <span>YOUR APPROACH</span>
              <span>CLEAR SERVICES</span>
              <span>A THOUGHTFUL FIRST STEP</span>
            </div>
          </div>
        </section>
        <section id="shop-work" className="pf-section auto-band niche-case">
          <div className="pf-container auto-two">
            <div>
              <p className="pf-eyebrow">A REAL PORTFOLIO EXAMPLE</p>
              <h2>
                Cherry
                <br />
                <em>on Top.</em>
              </h2>
            </div>
            <div>
              <p className="auto-lead">
                A personal practice. A distinct presence.
              </p>
              <p>
                TieGui’s portfolio includes a warm, editorial website for
                Andrea’s therapy and coaching practice, with space for her
                story, services, and consultations.
              </p>
              <p className="auto-note">
                The example here is the website work. Admin tools and AI are
                optional projects discussed separately.
              </p>
              <a
                className="pf-text-link"
                href="https://www.cherryontoptherapyandcoaching.com"
                target="_blank"
                rel="noopener noreferrer"
              >
                View Cherry on Top’s website ↗
              </a>
            </div>
          </div>
        </section>
        <section className="pf-section niche-capabilities">
          <div className="pf-container">
            <div className="pf-section-head">
              <div>
                <p className="pf-eyebrow">
                  FROM FIRST IMPRESSION TO FIRST CONTACT
                </p>
                <h2>
                  Make room for
                  <br />
                  <em>a personal connection.</em>
                </h2>
              </div>
              <p>
                Choosing someone to work with is personal. Give visitors room to
                understand your approach and a clear, low-pressure next step.
              </p>
            </div>
            <div className="auto-grid">
              <article>
                <span>01 / YOUR APPROACH</span>
                <h3>Help people get to know you.</h3>
                <p>
                  Bring your voice, approach, and practitioner-approved
                  background into a clear, readable introduction. Build around
                  the information you want prospective clients to understand.
                </p>
              </article>
              <article>
                <span>02 / UNDERSTANDING</span>
                <h3>Explain the ways to work together.</h3>
                <p>
                  Give therapy and coaching distinct explanations where
                  relevant. Present your actual format, location or online
                  options, and first-conversation process without promising
                  outcomes.
                </p>
              </article>
              <article>
                <span>03 / FIRST CONTACT</span>
                <h3>Keep the first step simple.</h3>
                <p>
                  Guide visitors to your chosen consultation or contact channel.
                  Explain what happens next and keep a public inquiry focused on
                  basic contact details, without requesting clinical history.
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
              <p className="auto-lead">Need help with the business side?</p>
              <p>
                We can discuss public content workflows and general business
                administration. Any connection to scheduling or practice tools
                needs a separate review of the workflow, data involved, and
                provider requirements.
              </p>
              <p className="auto-note">
                This website scope does not include clinical records, clinical
                advice, or AI client support. No privacy or compliance
                suitability is implied for optional tools; those requirements
                must be assessed separately.
              </p>
            </div>
          </div>
        </section>
        <section className="pf-section auto-band niche-close">
          <div className="pf-container auto-two">
            <div>
              <p className="pf-eyebrow">LET’S TALK ABOUT YOUR PRACTICE</p>
              <h2>
                A clear first step.
                <br />
                <em>A scope that fits.</em>
              </h2>
            </div>
            <div>
              <p className="auto-lead">Tell Deven about your practice.</p>
              <p>
                Share your current website, services, and the experience you
                want prospective clients to have. We’ll discuss your voice,
                content, and consultation path, then agree on the scope.
              </p>
              <div className="hs-actions">
                <a className="pf-button" href="/contact#audit-request">
                  Let’s talk about your practice ↗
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
