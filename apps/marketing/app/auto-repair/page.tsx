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
  title: "Websites for Auto Repair Shops | TieGui Solutions",
  description:
    "Website design for auto repair shops: clear services, useful inquiries, and an easier next step. See Vern’s Transmission in the TieGui portfolio.",
};

export default function AutoRepairPage() {
  return (
    <div className="tg-site pf-site tg-home auto-shops niche-auto">
      <a className="pf-skip" href="#main-content">
        Skip to content
      </a>
      <SiteHeader />
      <main id="main-content">
        <section className="hs-hero">
          <div className="pf-container">
            <div className="hs-topline">
              <span>WEBSITES FOR AUTO REPAIR SHOPS</span>
              <span>TIEGUI SOLUTIONS / BUILT BY DEVEN</span>
            </div>
            <div className="hs-hero-grid">
              <div className="hs-hero-copy">
                <p className="pf-eyebrow">YOUR SHOP. CLEARLY PRESENTED.</p>
                <h1>
                  Help drivers
                  <br />
                  find your shop.
                  <br />
                  <em>And reach out.</em>
                </h1>
              </div>
              <div className="niche-intro">
                <p>
                  A website that explains what you repair, shows people who
                  they’re trusting, and makes calling or requesting service
                  straightforward.
                </p>
                <div className="hs-actions">
                  <a className="pf-button" href="/contact#audit-request">
                    Let’s talk about your shop ↗
                  </a>
                  <a className="pf-text-link" href="#shop-work">
                    See Vern’s website ↓
                  </a>
                </div>
                <div className="hs-signature">
                  <p>
                    Website design and development.
                    <br />
                    Built around the way your shop works.
                  </p>
                </div>
              </div>
            </div>
            <div className="auto-proof">
              <p className="pf-eyebrow">FROM THE TIEGUI PORTFOLIO</p>
              <a
                href="https://vernstransmissionservice.com"
                target="_blank"
                rel="noopener noreferrer"
              >
                <div className="niche-framebar" aria-hidden="true">
                  <i />
                  <span>vernstransmissionservice.com</span>
                  <b>↗</b>
                </div>
                <Image
                  src="/images/work/verns-website.png"
                  alt="Vern’s Transmission website from TieGui’s portfolio"
                  width={1280}
                  height={720}
                  sizes="(max-width: 760px) 92vw, 1280px"
                  priority
                />
                <div className="auto-caption">
                  <strong>Vern’s Transmission</strong>
                  <span>Explore the website ↗</span>
                </div>
              </a>
              <p>Website rebuild · Service pages · Inquiries</p>
            </div>
            <div className="hs-bottomline">
              <span>CLEAR SERVICES</span>
              <span>USEFUL INQUIRIES</span>
              <span>A DIRECT NEXT STEP</span>
            </div>
          </div>
        </section>
        <section id="shop-work" className="pf-section auto-band niche-case">
          <div className="pf-container auto-two">
            <div>
              <p className="pf-eyebrow">A REAL PORTFOLIO EXAMPLE</p>
              <h2>
                Vern’s
                <br />
                <em>Transmission.</em>
              </h2>
            </div>
            <div>
              <p className="auto-lead">
                An established shop. A stronger website.
              </p>
              <p>
                TieGui’s portfolio includes a website rebuild for Vern’s
                Transmission, with service pages and contact options that put
                the shop’s experience and services front and center.
              </p>
              <p className="auto-note">
                The example here is the website work. Admin tools and AI are
                optional projects discussed separately.
              </p>
              <a
                className="pf-text-link"
                href="https://vernstransmissionservice.com"
                target="_blank"
                rel="noopener noreferrer"
              >
                View Vern’s website ↗
              </a>
            </div>
          </div>
        </section>
        <section className="pf-section niche-capabilities">
          <div className="pf-container">
            <div className="pf-section-head">
              <div>
                <p className="pf-eyebrow">BUILT FOR THE SERVICE COUNTER</p>
                <h2>
                  Answer the basics.
                  <br />
                  <em>Make contact easier.</em>
                </h2>
              </div>
              <p>
                Give drivers the information they need before they pick up the
                phone—and give your team a clearer starting point when they do.
              </p>
            </div>
            <div className="auto-grid">
              <article>
                <span>01 / SERVICES</span>
                <h3>Show what you work on.</h3>
                <p>
                  Organize your actual repair services, vehicle coverage,
                  location, and hours so customers can check whether your shop
                  fits their needs.
                </p>
              </article>
              <article>
                <span>02 / INQUIRIES</span>
                <h3>Start with useful details.</h3>
                <p>
                  A service request can collect vehicle information, the issue,
                  and a preferred way to respond. Your team confirms
                  availability and the next step.
                </p>
              </article>
              <article>
                <span>03 / MOBILE</span>
                <h3>Put the next step in reach.</h3>
                <p>
                  Make calling, finding directions, or sending a request easy to
                  reach on a phone, with clear expectations about what happens
                  after contact.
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
                AI can assist with routine admin and draft responses for your
                team to review. It does not diagnose vehicles, authorize
                repairs, or promise appointment availability.
              </p>
            </div>
          </div>
        </section>
        <section className="pf-section auto-band niche-close">
          <div className="pf-container auto-two">
            <div>
              <p className="pf-eyebrow">LET’S TALK ABOUT YOUR SHOP</p>
              <h2>
                A clear first step.
                <br />
                <em>A scope that fits.</em>
              </h2>
            </div>
            <div>
              <p className="auto-lead">Tell Deven what your shop needs.</p>
              <p>
                Share your current website, services, and what customers
                struggle to find. We’ll discuss the website and inquiry flow,
                then agree on the work before building begins.
              </p>
              <div className="hs-actions">
                <a className="pf-button" href="/contact#audit-request">
                  Let’s talk about your shop ↗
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
