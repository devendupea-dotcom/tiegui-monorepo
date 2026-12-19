import type { Metadata } from "next";
import { siteCopy } from "../../content/siteCopy";
import ContactForm from "../_components/ContactForm";
import SiteFooter from "../_components/SiteFooter";
import SiteHeader from "../_components/SiteHeader";
import ButtonLink from "../_components/ui/ButtonLink";
import Card from "../_components/ui/Card";
import Section from "../_components/ui/Section";
import "../portfolio.css";

const { contact } = siteCopy;

export const metadata: Metadata = {
  title: "Start a Website or Custom Systems Project",
  description:
    "Talk with Deven about custom web design, business systems, and workflows built around your company’s needs.",
};

export default function ContactPage() {
  return (
    <div className="tg-site pf-site pf-contact">
      <SiteHeader />

      <main className="tg-main">
        <Section>
          <div className="section-head">
            <p className="tg-eyebrow">{contact.hero.eyebrow}</p>
            <h1 className="tg-display">{contact.hero.title}</h1>
            <p className="tg-lead">{contact.hero.subtitle}</p>
          </div>
        </Section>

        <Section variant="muted">
          <div className="contact-layout">
            <div className="contact-content">
              <Card>
                <h2>Who this is for</h2>
                <ul>
                  {contact.whoItsFor.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </Card>

              <Card>
                <h2>What happens next</h2>
                <ol>
                  {contact.nextSteps.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ol>
              </Card>

              <Card>
                <h2>{contact.scheduling.label}</h2>
                <p>{contact.scheduling.note}</p>
                <ButtonLink href={contact.scheduling.href} label="Use Intake Form" variant="secondary" />
              </Card>

              <Card>
                <h2>What we can build</h2>
                <ul>
                  <li>A custom website that reflects your company and serves your customers</li>
                  <li>Business tools for inquiries, estimates, projects, and customer updates</li>
                  <li>Connected workflows and automation to make everyday tasks easier</li>
                </ul>
              </Card>
            </div>

            <Card as="div" className="contact-form-card" id="audit-request">
              <h2>Tell me about your project</h2>
              <ContactForm />
            </Card>
          </div>
        </Section>
      </main>

      <SiteFooter />
    </div>
  );
}
