import Image from "next/image";

export default function OwnerSection() {
  return (
<section id="owner" className="pf-section pf-about">
          <div className="pf-container pf-about-grid">
            <figure className="pf-founder-portrait">
              <Image
                src="/images/deven-portrait.jpg"
                alt="Deven, founder of TieGui Solutions"
                width={1035}
                height={1555}
                sizes="(max-width: 760px) 90vw, 45vw"
              />
              <figcaption>
                <span>THE PERSON BEHIND THE PIXELS</span>
                <strong>Hey, I’m Deven.</strong>
                <p>Designer. Builder. Soccer coach.</p>
              </figcaption>
            </figure>
            <div>
              <p className="pf-eyebrow">04 / A PERSONAL APPROACH</p>
              <h2>
                One conversation.
                <br />
                <em>
                  With the person
                  <br />
                  building it.
                </em>
              </h2>
              <p>
                I started TieGui to give businesses websites that do more than
                look good. Your site should help people understand your value,
                decide whether you’re the right fit, and arrive ready for a
                useful conversation.
              </p>
              <p>
                You work directly with me, from understanding your business to
                polishing the details. Clear communication, thoughtful design,
                and tools that make sense for your team.
              </p>
              <a className="pf-button pf-button--dark" href="/contact">
                Let’s talk about your business <span aria-hidden="true">↗</span>
              </a>
              <a
                className="pf-instagram-link"
                href="https://www.instagram.com/devenadupea/"
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Follow Deven on Instagram @devenadupea (opens in a new tab)"
              >
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
                  <rect x="3" y="3" width="18" height="18" rx="5" />
                  <circle cx="12" cy="12" r="4" />
                  <circle cx="17.5" cy="6.5" r="0.8" fill="currentColor" stroke="none" />
                </svg>
                <span><small>FOLLOW ALONG ON INSTAGRAM</small><strong>@devenadupea</strong></span>
                <span aria-hidden="true">↗</span>
              </a>
            </div>
          </div>
        </section>
  );
}
