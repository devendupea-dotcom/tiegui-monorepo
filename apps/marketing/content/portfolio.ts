export const portfolioSections = [
  { id: "retail", label: "Retail & community", title: "Retail & community", description: "Distinctive websites that bring local shops, collections, and community spaces to life." },
  {
    id: "landscapes",
    label: "Landscapes",
    title: "Landscapes & outdoor living",
    description:
      "Project-led websites that bring craftsmanship, outdoor spaces, and the next estimate into focus.",
  },
  {
    id: "real-estate",
    label: "Real estate",
    title: "Real estate & homes",
    description:
      "Personal websites for agents DL Robinson and Daniel Koens, plus a complete home-buying experience for Endeavor.",
  },
  {
    id: "therapy",
    label: "Therapy",
    title: "Therapy & coaching",
    description:
      "Warm, personal websites that create room for a practitioner’s story and make the first conversation feel easier.",
  },
  {
    id: "auto",
    label: "Car shops",
    title: "Car shops & auto services",
    description:
      "Clear, credible websites for the businesses that keep people moving, from transmission work to glass repair.",
  },
  {
    id: "local-services",
    label: "Local services",
    title: "Local services",
    description:
      "Practical websites that explain the service, answer the important questions, and make requesting help simple.",
  },
] as const;

export const portfolioFilters = [
  "All work",
  ...portfolioSections.map((section) => section.label),
] as const;
export type PortfolioFilter = (typeof portfolioFilters)[number];

export const portfolioProjects = [
  {
    slug: "comiks", name: "Comiks The Gathering", category: "Retail & community",
    specialty: "A local shop. A world to explore.", domain: "comiks-the-gathering.vercel.app",
    url: "https://comiks-the-gathering.vercel.app", image: "/images/work/comiks-website.png", color: "sand",
    description: "An immersive website for Lakewood’s comics, cards, and collectibles shop, with dedicated rooms to explore and clear visit information.",
    tags: ["Web design", "Interactive experience", "Shop galleries"],
  },
  {
    slug: "endeavor",
    name: "Endeavor Homes NW",
    category: "Real estate",
    specialty: "Homes, made more accessible.",
    domain: "endeavorhomesnw.com",
    url: "https://endeavorhomesnw.com",
    image: "/images/work/endeavor-website.png",
    color: "sand",
    description:
      "A considered home-buying experience, from exploring floor plans and pricing to finding the right next step.",
    tags: ["Web design", "Home catalog", "Buyer journey"],
  },
  {
    slug: "cherry",
    name: "Cherry on Top",
    category: "Therapy",
    specialty: "A personal practice. A distinct presence.",
    domain: "www.cherryontoptherapyandcoaching.com",
    url: "https://www.cherryontoptherapyandcoaching.com",
    image: "/images/work/cherry-website.png",
    color: "rose",
    description:
      "A warm, editorial website for therapy and coaching, with space for Andrea’s story, services, and consultations.",
    tags: ["Web design", "Personal brand", "Consultations"],
  },
  {
    slug: "dl-robinson",
    name: "DL Robinson",
    category: "Real estate",
    specialty: "A personal connection to the next move.",
    domain: "dl-robinson-exp-realty.vercel.app",
    url: "https://dl-robinson-exp-realty.vercel.app",
    image: "/images/work/dl-robinson-website.png",
    color: "stone",
    description:
      "A polished real estate presence for DL Robinson at eXp Realty, with clear paths for buyers, sellers, and local connections.",
    tags: ["Web design", "Real estate", "Contact tools"],
  },
  {
    slug: "velocity",
    name: "Velocity Landscapes",
    category: "Landscapes",
    specialty: "Built to make the work stand out.",
    domain: "velocitylandscapes.com",
    url: "https://www.velocitylandscapes.com",
    image: "/images/work/velocity-website.png",
    color: "sage",
    description:
      "Project-led design and a clear estimate path for Cesar’s landscaping business. Explore the client story on our Results page.",
    tags: ["Web design", "Project portfolio", "Lead capture"],
  },
  {
    slug: "pach",
    name: "PACH NW / At Home Oasis",
    category: "Landscapes",
    specialty: "Outdoor living, thoughtfully presented.",
    domain: "pachnw-athomeoasis.com",
    url: "https://pachnw-athomeoasis.com",
    image: "/images/work/pach-website.png",
    color: "stone",
    description:
      "A visual showcase for landscape construction, retaining walls, and outdoor spaces, with an estimator to start the conversation.",
    tags: ["Web design", "Project gallery", "Estimator"],
  },
  {
    slug: "verns",
    name: "Vern’s Transmission",
    category: "Car shops",
    specialty: "An established shop. A stronger website.",
    domain: "vernstransmissionservice.com",
    url: "https://vernstransmissionservice.com",
    image: "/images/work/verns-website.png",
    color: "blue",
    description:
      "A clear, credible website that puts the shop’s experience, services, and contact options front and center.",
    tags: ["Website rebuild", "Service pages", "Inquiries"],
  },
  {
    slug: "first-choice",
    name: "1st Choice Junk Hauling",
    category: "Local services",
    specialty: "A quicker path from clutter to a quote.",
    domain: "1stchoicejunkhauling.com",
    url: "https://1stchoicejunkhauling.com",
    image: "/images/work/first-choice-website.png",
    color: "sage",
    description:
      "Straightforward service information, pricing, and a simple way to request a local pickup.",
    tags: ["Web design", "Pricing", "Quote requests"],
  },
  {
    slug: "mendex",
    name: "Mendex Glass Repair",
    category: "Car shops",
    specialty: "Small repairs. A sharp first impression.",
    domain: "mendexglassrepair.com",
    url: "https://www.mendexglassrepair.com",
    image: "/images/work/mendex-website.png",
    color: "blue",
    description:
      "A focused mobile glass repair website, with real work, reviews, and an easy way to get in touch.",
    tags: ["Web design", "Local services", "Mobile experience"],
  },
  {
    slug: "daniel",
    name: "Daniel Koens Real Estate",
    category: "Real estate",
    specialty: "A thoughtful presence for every next move.",
    domain: "daniel-koens-real-estate.vercel.app",
    url: "https://daniel-koens-real-estate.vercel.app",
    image: "/images/work/daniel-website.png",
    color: "sand",
    description:
      "A personal real estate website for Daniel Koens, with dedicated paths for buyers, sellers, landowners, and development opportunities.",
    tags: ["Web design", "Real estate", "Buyer & seller paths"],
  },
] as const;
