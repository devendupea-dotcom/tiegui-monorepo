"use client";

import { useState } from "react";
import { siteCopy } from "../../content/siteCopy";

type SubmissionState = "idle" | "submitting" | "submitted" | "error";

const ATTRIBUTION_STORAGE_KEY = "tiegui_attribution";

function readStoredAttribution(): Record<string, string> {
  try {
    const stored = window.sessionStorage.getItem(ATTRIBUTION_STORAGE_KEY);
    if (!stored) return {};
    const parsed = JSON.parse(stored) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};

    return Object.fromEntries(
      Object.entries(parsed as Record<string, unknown>).filter((entry): entry is [string, string] => typeof entry[1] === "string"),
    );
  } catch {
    return {};
  }
}

function readCurrentAttribution(): Record<string, string> {
  const params = new URLSearchParams(window.location.search);
  const trackedKeys = ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term", "gclid", "fbclid", "msclkid", "ttclid"];
  const attribution: Record<string, string> = {};

  for (const key of trackedKeys) {
    const value = params.get(key);
    if (value) attribution[key] = value;
  }

  return attribution;
}

export default function ContactForm() {
  const [submissionState, setSubmissionState] = useState<SubmissionState>("idle");
  const [errorMessage, setErrorMessage] = useState("");
  const formCopy = siteCopy.contact.form;

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    const form = event.currentTarget;
    if (!form.checkValidity()) {
      form.reportValidity();
      return;
    }

    setSubmissionState("submitting");
    setErrorMessage("");

    const formData = new FormData(form);
    const payload = {
      name: String(formData.get("name") || ""),
      company: String(formData.get("company") || ""),
      email: String(formData.get("email") || ""),
      phone: String(formData.get("phone") || ""),
      challenge: String(formData.get("challenge") || ""),
      smsConsent: formData.get("smsConsent") === "on",
      sourcePath: `${window.location.pathname}${window.location.search}`,
      pageTitle: document.title,
      referrer: document.referrer,
      attribution: {
        ...readStoredAttribution(),
        ...readCurrentAttribution(),
      },
    };

    try {
      const response = await fetch("/api/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      if (!response.ok) {
        throw new Error("Contact request failed.");
      }

      if (window.gtag) {
        window.gtag("event", "generate_lead", {
          form_name: "lead_path_audit",
          lead_source: "website_contact_form",
        });
        window.gtag("event", "form_submit", { form: "lead_path_audit" });
      }

      if (window.fbq) {
        window.fbq("track", "Lead", {
          content_name: "TieGui lead path audit",
        });
      }

      form.reset();
      setSubmissionState("submitted");
    } catch {
      setSubmissionState("error");
      setErrorMessage("Something went wrong. Please try again or contact TieGui directly.");
    }
  };

  return (
    <form className="contact-form" onSubmit={handleSubmit} noValidate>
      <div className="contact-form__row">
        <div className="contact-form__field">
          <label htmlFor="contact-name">{formCopy.nameLabel}</label>
          <input id="contact-name" name="name" type="text" autoComplete="name" required minLength={2} />
        </div>

        <div className="contact-form__field">
          <label htmlFor="contact-company">{formCopy.companyLabel}</label>
          <input id="contact-company" name="company" type="text" autoComplete="organization" required minLength={2} />
        </div>
      </div>

      <div className="contact-form__row">
        <div className="contact-form__field">
          <label htmlFor="contact-email">{formCopy.emailLabel}</label>
          <input id="contact-email" name="email" type="email" autoComplete="email" required />
        </div>

        <div className="contact-form__field">
          <label htmlFor="contact-phone">{formCopy.phoneLabel}</label>
          <input
            id="contact-phone"
            name="phone"
            type="tel"
            autoComplete="tel"
            inputMode="tel"
            pattern={"[0-9+\\(\\)\\s\\-]{7,20}"}
            required
            aria-describedby="contact-phone-help"
          />
          <p id="contact-phone-help">Use digits, spaces, or symbols like + ( ) -.</p>
        </div>
      </div>

      <div className="contact-form__field">
        <label htmlFor="contact-challenge">{formCopy.challengeLabel}</label>
        <textarea id="contact-challenge" name="challenge" rows={5} required minLength={20} />
      </div>

      <label className="contact-form__sms-consent" htmlFor="contact-sms-consent">
        <input id="contact-sms-consent" name="smsConsent" type="checkbox" />
        <span>
          I agree to receive customer service and appointment text messages from TieGui Solutions at the
          phone number provided. Message frequency varies. Message and data rates may apply. Reply STOP
          to opt out or HELP for help. Mobile information will not be shared with third parties for
          marketing or promotional purposes. See our <a href="/privacy">Privacy Policy</a> and{" "}
          <a href="/terms">Terms</a>.
        </span>
      </label>

      <button className="tg-btn tg-btn--primary" type="submit" disabled={submissionState === "submitting"}>
        {submissionState === "submitting" ? "Submitting..." : formCopy.submitLabel}
      </button>

      <p className="contact-form__status" aria-live="polite">
        {submissionState === "submitted" ? formCopy.successMessage : ""}
        {submissionState === "error" ? errorMessage : ""}
      </p>
    </form>
  );
}
