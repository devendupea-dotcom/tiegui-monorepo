export type CopyVariant = "contractorFirst" | "founderPremium";

type LinkItem = {
  label: string;
  href: string;
};

type CtaItem = LinkItem;

type FaqItem = {
  question: string;
  answer: string;
};

type BuildCard = {
  title: string;
  description: string;
  bullets: string[];
};

type ProcessStep = {
  title: string;
  description: string;
};

type HeroStackItem = {
  title: string;
  detail: string;
};

type HeroShowcase = {
  eyebrow: string;
  title: string;
  accountName?: string;
  subtitle: string;
  stack: HeroStackItem[];
  stats: Array<{
    value: string;
    label: string;
  }>;
  customerViewLabel?: string;
  customerViewItems?: string[];
  note: string;
};

type SystemPillar = {
  title: string;
  description: string;
  included: string[];
  boundaries: string[];
};

export type SiteCopy = {
  seo: {
    siteName: string;
    defaultTitle: string;
    titleTemplate: string;
    description: string;
    openGraphDescription: string;
  };
  brand: {
    name: string;
    markAlt: string;
    tagline: string;
    location: string;
  };
  nav: {
    links: LinkItem[];
    primaryCta: CtaItem;
  };
  home: {
    hero: {
      eyebrow: string;
      title: string;
      highlight?: string;
      subtitle: string;
      supportLine?: string;
      chips?: string[];
      showcase?: HeroShowcase;
      primaryCta: CtaItem;
      secondaryCta: CtaItem;
    };
    proofRow: {
      title: string;
      bullets: string[];
    };
    problem: {
      title: string;
      statement: string;
      details: string[];
    };
    build: {
      title: string;
      subtitle: string;
      cards: BuildCard[];
    };
    process: {
      title: string;
      steps: ProcessStep[];
    };
    caseStudyPreview: {
      title: string;
      subtitle: string;
      cta: CtaItem;
    };
    offer: {
      title: string;
      subtitle: string;
      setup: {
        label: string;
        price: string;
        bullets: string[];
      };
      monthly: {
        label: string;
        price: string;
        bullets: string[];
      };
      note: string;
    };
    faq: {
      title: string;
      items: FaqItem[];
    };
    finalCta: {
      title: string;
      subtitle: string;
      primaryCta: CtaItem;
      secondaryCta: CtaItem;
    };
  };
  about: {
    hero: {
      eyebrow: string;
      title: string;
      subtitle: string;
      primaryCta: CtaItem;
    };
    standards: {
      title: string;
      bullets: string[];
    };
    principles: {
      title: string;
      items: Array<{
        title: string;
        description: string;
      }>;
    };
  };
  systems: {
    hero: {
      eyebrow: string;
      title: string;
      subtitle: string;
      primaryCta: CtaItem;
    };
    pillarsTitle: string;
    pillarsSubtitle: string;
    pillars: SystemPillar[];
    offer: {
      title: string;
      subtitle: string;
      setup: {
        label: string;
        price: string;
        bullets: string[];
      };
      monthly: {
        label: string;
        price: string;
        bullets: string[];
      };
    };
  };
  caseStudies: {
    hero: {
      eyebrow: string;
      title: string;
      subtitle: string;
    };
    finalCta: {
      title: string;
      subtitle: string;
      cta: CtaItem;
    };
  };
  contact: {
    hero: {
      eyebrow: string;
      title: string;
      subtitle: string;
    };
    whoItsFor: string[];
    nextSteps: string[];
    scheduling: {
      label: string;
      href: string;
      note: string;
    };
    form: {
      nameLabel: string;
      emailLabel: string;
      phoneLabel: string;
      companyLabel: string;
      challengeLabel: string;
      submitLabel: string;
      successMessage: string;
    };
  };
  footer: {
    tagline: string;
    links: LinkItem[];
    copyright: string;
  };
};

const founderPremiumCopy: SiteCopy = {
  seo: {
    siteName: "TieGui Solutions",
    defaultTitle: "TieGui Solutions | Web Design + Custom Business Systems",
    titleTemplate: "%s | TieGui Solutions",
    description:
      "Custom websites, business systems, and connected workflows designed by Deven around each company’s needs.",
    openGraphDescription:
      "Work directly with Deven to design your website and build systems around the way your company works.",
  },
  brand: {
    name: "TieGui Solutions",
    markAlt: "TieGui Solutions mark",
    tagline: "Web design and custom business systems",
    location: "Helping local businesses grow",
  },
  nav: {
    links: [
      { label: "The Work", href: "/work" },
      { label: "Results", href: "/results" },
      { label: "AI & Systems", href: "/ai-demo" },
      { label: "Project Planner", href: "/planner" },
      { label: "Meet Deven", href: "/about" },
    ],
    primaryCta: { label: "Let’s Talk ↗", href: "/contact" },
  },
  home: {
    hero: {
      eyebrow: "Contractor lead system",
      title: "From scroll to quote request.",
      highlight: "",
      subtitle:
        "TieGui builds the online path where people see your company on social, click your page, land on a sharp website, and fill out the contact form.",
      supportLine:
        "Your online presence should do more than look active. It should move homeowners from attention to quote request to follow-up without dropping the lead.",
      chips: ["Social Proof", "Profile Link Page", "Conversion Website", "Contact Forms", "Missed-Call Text Back", "TieGui App"],
      showcase: {
        eyebrow: "Example growth loop",
        title: "Lead path preview",
        accountName: "Local contractor",
        subtitle: "Lead system signals",
        stack: [
          {
            title: "Social",
            detail: "Project proof",
          },
          {
            title: "Click",
            detail: "Profile link",
          },
          {
            title: "Website",
            detail: "Contact form",
          },
          {
            title: "Follow-up",
            detail: "TieGui workspace",
          },
        ],
        stats: [
          { value: "1", label: "online lead path" },
          { value: "24/7", label: "missed-call reply" },
          { value: "1", label: "lead workspace" },
        ],
        customerViewLabel: "Path tied together",
        customerViewItems: ["Social", "Profile page", "Website", "Contact form"],
        note: "People find the company online. TieGui makes the next click turn into a captured lead.",
      },
      primaryCta: { label: "Let’s Talk", href: "/contact" },
      secondaryCta: { label: "See Live Proof", href: "#proof" },
    },
    proofRow: {
      title: "Not a template. A contractor lead path that actually moves.",
      bullets: [
        "Every site in Coding carries the TieGui fingerprint",
        "Web pages built around proof, offer, and action",
        "SEO and ads pointed at real lead paths",
        "Social content that makes the company feel alive",
        "Missed calls answered by text before the lead moves on",
      ],
    },
    problem: {
      title: "Most contractors do not have a marketing problem. They have a disconnected lead path.",
      statement:
        "A nice website, a few social posts, and a boosted ad do not help much when they are not connected. TieGui ties the customer-facing interfaces to the follow-up system behind them.",
      details: [
        "People search, click, call, and message from different places, but the business needs one lead path.",
        "Marketing spend gets wasted when calls, forms, DMs, and follow-up live in separate inboxes.",
        "A missed call can be the hottest lead of the day, but only if the response happens fast.",
      ],
    },
    build: {
      title: "What TieGui actually builds.",
      subtitle: "Public-facing marketing that creates trust, plus the backend response system that catches the lead.",
      cards: [
        {
          title: "Website creation",
          description: "Clean, fast pages built around trust, offers, calls, forms, and service-area conversion.",
          bullets: ["Homepage and service pages", "Landing pages", "Mobile conversion path"],
        },
        {
          title: "SEO and local search",
          description: "Content and page structure that match what customers search before they call.",
          bullets: ["Service keywords", "Location pages", "Search-ready site structure"],
        },
        {
          title: "Ads that point somewhere useful",
          description: "Google and social campaigns connected to landing pages, tracking, and follow-up.",
          bullets: ["Offer strategy", "Campaign setup", "Lead tracking"],
        },
        {
          title: "Social content and management",
          description: "Content creation and posting systems that make the company look current, credible, and easy to contact.",
          bullets: ["Content planning", "Post creation", "Account management"],
        },
      ],
    },
    process: {
      title: "How the whole system works.",
      steps: [
        {
          title: "Clarify the offer",
          description: "We define what you sell, who you want, and what action the site should drive.",
        },
        {
          title: "Build the interfaces",
          description: "Website pages, SEO structure, ads, and social content point people toward a clear next step.",
        },
        {
          title: "Connect the response",
          description: "Calls, forms, texts, and missed-call recovery feed the TieGui app so follow-up is visible.",
        },
        {
          title: "Improve from real leads",
          description: "We review what is creating conversations and tighten the marketing around what works.",
        },
      ],
    },
    caseStudyPreview: {
      title: "Case Study Preview",
      subtitle: "Before and after transformations from live implementation work.",
      cta: { label: "View All Case Studies", href: "/case-studies" },
    },
    offer: {
      title: "Working with me gets you the online presence and the system behind it.",
      subtitle: "TieGui is not just a website project. It is a lead system built around how contractors get noticed, clicked, contacted, and booked.",
      setup: {
        label: "Website build",
        price: "Starting at $1,000, depending on the project",
        bullets: [
          "Website and landing page creation",
          "SEO foundation and conversion copy",
          "Missed-call text-back and lead capture setup",
        ],
      },
      monthly: {
        label: "Growth packages",
        price: "Flexible monthly",
        bullets: [
          "SEO, Google Ads, and social content direction",
          "Meta, TikTok, or combined social media management",
          "TieGui app access, reporting, and workflow support",
        ],
      },
      note: "The goal is simple: more of the right people find you, contact you, and get followed up with before they choose someone else.",
    },
    faq: {
      title: "FAQ",
      items: [
        {
          question: "How much does this cost?",
          answer: "Most operators start with setup plus monthly system management. Final pricing depends on scope and complexity.",
        },
        {
          question: "How long does implementation take?",
          answer: "Typical deployment is 3 to 6 weeks depending on asset readiness and workflow complexity.",
        },
        {
          question: "Do you need access to my ad accounts and tools?",
          answer: "Yes. Access is required to connect tracking, automation, and reporting with clean ownership controls.",
        },
        {
          question: "Who owns the assets after launch?",
          answer: "You own your domains, ad accounts, and operational data. TieGui manages implementation and optimization.",
        },
        {
          question: "What happens after launch?",
          answer: "We move into monthly system management: reporting, optimization, and continuous infrastructure tuning.",
        },
      ],
    },
    finalCta: {
      title: "Ready for an online presence that brings in leads?",
      subtitle:
        "Book a TieGui visibility audit. I will look at your Google presence, reviews, listings, social path, website, contact form, calls, and follow-up path, then show what should be fixed first.",
      primaryCta: { label: "Start Getting More Leads", href: "/contact" },
      secondaryCta: { label: "See Text-Back Example", href: "#text-back-demo" },
    },
  },
  about: {
    hero: {
      eyebrow: "About Deven",
      title: "A dad, coach, and builder using AI to help local businesses grow.",
      subtitle:
        "TieGui is not a big agency. It is Deven Dupea building practical websites, lead systems, and AI tools for businesses that need simple ways to get found, get contacted, and follow up.",
      primaryCta: { label: "Let’s Talk", href: "/contact" },
    },
    standards: {
      title: "Operating standards",
      bullets: [
        "Every deliverable is tied to a defined business outcome.",
        "Scope boundaries are explicit before build begins.",
        "Data ownership and account control remain with the client.",
        "Reporting is revenue-aligned and reviewed on cadence.",
      ],
    },
    principles: {
      title: "How we execute",
      items: [
        {
          title: "Systems over hacks",
          description: "Short-term wins matter, but the architecture must hold as volume scales.",
        },
        {
          title: "Clarity over noise",
          description: "Simple, enforceable workflows beat bloated tooling every time.",
        },
        {
          title: "Accountability by data",
          description: "Decisions are made from source-to-revenue visibility, not assumptions.",
        },
      ],
    },
  },
  systems: {
    hero: {
      eyebrow: "Simple Systems",
      title: "Websites, lead capture, and AI follow-up that stay practical.",
      subtitle:
        "TieGui keeps the offer simple: make the business easier to trust, easier to contact, and easier to follow up with.",
      primaryCta: { label: "Let’s Talk", href: "/contact" },
    },
    pillarsTitle: "System Breakdown",
    pillarsSubtitle: "What is included and where scope boundaries stay firm.",
    pillars: [
      {
        title: "Website",
        description: "Conversion architecture for trust, speed, search intent, and qualified action.",
        included: ["Core pages and offer framework", "Lead capture routing", "Performance and mobile optimization"],
        boundaries: ["No open-ended content publishing", "No unmanaged plugin bloat"],
      },
      {
        title: "SEO / Ads / Social",
        description: "Demand channels tied to pages, offers, and measured lead actions.",
        included: ["SEO page structure", "Ad campaign direction", "Social content creation and management"],
        boundaries: ["No vanity-only posting plans", "No untracked ad spend"],
      },
      {
        title: "Automation / SMS",
        description: "Response-time infrastructure for inbound lead continuity.",
        included: ["Missed-call text-back flow", "Qualification prompts", "Notification and escalation rules"],
        boundaries: ["No unmanaged outbound spam workflows", "No unapproved messaging templates"],
      },
      {
        title: "CRM / Pipeline",
        description: "Lead and job pipeline structure with operational accountability.",
        included: ["Pipeline stage model", "Ownership and status conventions", "Core dashboard views"],
        boundaries: ["No bespoke ERP replacements", "No undefined custom-object sprawl"],
      },
      {
        title: "Tracking / Reporting",
        description: "Attribution and reporting mapped to revenue outcomes.",
        included: ["Source tracking implementation", "Booked-revenue reporting", "Monthly optimization review"],
        boundaries: ["No vanity dashboard projects", "No hidden black-box reporting"],
      },
    ],
    offer: {
      title: "Engagement Model",
      subtitle: "Website build + flexible growth management around search, content, ads, and the app.",
      setup: {
        label: "Website",
        price: "Starting at $1,000, depending on the project",
        bullets: ["Launch site or conversion website", "SEO foundation and offer structure", "Launch hardening"],
      },
      monthly: {
        label: "Monthly Growth",
        price: "Flexible packages",
        bullets: ["SEO, Google Ads, and social management", "Lead response monitoring", "Reporting and iteration"],
      },
    },
  },
  caseStudies: {
    hero: {
      eyebrow: "Case Studies",
      title: "Transformation work with operational outcomes.",
      subtitle: "Each study documents what changed, what was installed, and what improved.",
    },
    finalCta: {
      title: "Want this level of systems execution in your operation?",
      subtitle: "Book a local visibility and lead path audit and we will map your infrastructure priorities.",
      cta: { label: "Let’s Talk", href: "/contact" },
    },
  },
  contact: {
    hero: {
      eyebrow: "Web design + custom business systems",
      title: "Tell me about your business and what you want to build.",
      subtitle:
        "Need a new website, a redesign, or a system that makes your work easier? Share what you have in mind. I’ll help you shape the next step.",
    },
    whoItsFor: [
      "Companies that need a new website or a design that better represents their business",
      "Owners who need custom tools for estimates, projects, customers, or daily operations",
      "Teams that want to connect their tools and simplify repetitive work",
    ],
    nextSteps: [
      "You share your idea, your goals, or the problem you want to solve",
      "I review your request and follow up to learn more about your business",
      "We agree on a practical scope and quote before building begins",
    ],
    scheduling: {
      label: "Fastest path",
      href: "#audit-request",
      note:
        "Use the form to tell me about your project. I’ll review it and follow up with you directly.",
    },
    form: {
      nameLabel: "Name",
      emailLabel: "Email",
      phoneLabel: "Phone",
      companyLabel: "Company",
      challengeLabel:
        "What does your company do, and what website or system would help you most?",
      submitLabel: "Send Project Inquiry",
      successMessage: "Project inquiry received. I’ll follow up with you soon.",
    },
  },
  footer: {
    tagline: "Thoughtful websites. Useful systems. Built around you.",
    links: [
      { label: "The Work", href: "/work" },
      { label: "Results", href: "/results" },
      { label: "AI & Systems", href: "/ai-demo" },
      { label: "Project Planner", href: "/planner" },
      { label: "Meet Deven", href: "/about" },
      { label: "Contact", href: "/contact" },
      { label: "Investment", href: "/investment" },
      { label: "Privacy", href: "/privacy" },
      { label: "Terms", href: "/terms" },
    ],
    copyright: "TieGui Solutions",
  },
};

const contractorFirstCopy: SiteCopy = {
  ...founderPremiumCopy,
  home: {
    ...founderPremiumCopy.home,
    hero: {
      ...founderPremiumCopy.home.hero,
      eyebrow: "Built for service businesses",
      title: "Turn your website, ads, and follow-up into one lead system.",
      subtitle:
        "TieGui installs the marketing and response systems that keep leads moving: website, SEO, ads, social content, SMS automation, app workflow, and reporting.",
    },
    finalCta: {
      ...founderPremiumCopy.home.finalCta,
      title: "Install the marketing system that helps more prospects turn into real conversations.",
    },
  },
  about: {
    ...founderPremiumCopy.about,
    hero: {
      ...founderPremiumCopy.about.hero,
      title: "Built by an operator for operators.",
    },
  },
};

export const SITE_COPY_VARIANTS: Record<CopyVariant, SiteCopy> = {
  contractorFirst: contractorFirstCopy,
  founderPremium: founderPremiumCopy,
};

export const DEFAULT_COPY_VARIANT: CopyVariant = "founderPremium";

export function getSiteCopy(variant: CopyVariant = DEFAULT_COPY_VARIANT): SiteCopy {
  return SITE_COPY_VARIANTS[variant];
}

export const siteCopy = getSiteCopy(DEFAULT_COPY_VARIANT);
