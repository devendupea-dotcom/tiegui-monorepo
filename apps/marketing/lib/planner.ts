export type Business = { company: string; industry: string; challenge: string; website: string; tools: string; volume: string; budget: string; timing: string };
export type Answer = { question: string; answer: string };
export type Questions = { understanding: string; questions: { question: string; hint: string }[] };
export type Plan = {
  title: string; summary: string; headline: string; subheading: string; callToAction: string;
  pages: { title: string; purpose: string }[];
  workflow: { title: string; detail: string; humanReview: boolean }[];
  priorities: { title: string; reason: string; phase: "First" | "Next" | "Later" }[];
  qualification: string[]; assumptions: string[]; successMeasures: string[];
};
type PlannerSchema =
  | { type: "string"; enum?: string[] }
  | { type: "boolean" }
  | { type: "array"; items: PlannerSchema; minItems: number; maxItems: number }
  | { type: "object"; properties: Record<string, PlannerSchema>; required: string[]; additionalProperties: false };
const string: PlannerSchema = { type: "string" };
function object(properties: Record<string, PlannerSchema>): PlannerSchema { return { type: "object", properties, required: Object.keys(properties), additionalProperties: false }; }
const list = (items: PlannerSchema, minItems: number, maxItems: number): PlannerSchema => ({ type: "array", items, minItems, maxItems });
export const questionSchema = object({ understanding: string, questions: list(object({ question: string, hint: string }), 3, 3) });
export const planSchema = object({
  title: string, summary: string, headline: string, subheading: string, callToAction: string,
  pages: list(object({ title: string, purpose: string }), 3, 5),
  workflow: list(object({ title: string, detail: string, humanReview: { type: "boolean" } }), 3, 5),
  priorities: list(object({ title: string, reason: string, phase: { type: "string", enum: ["First", "Next", "Later"] } }), 3, 3),
  qualification: list(string, 2, 4), assumptions: list(string, 2, 4), successMeasures: list(string, 2, 4),
});
export function validateSchema(value: unknown, schema: PlannerSchema): boolean {
  if (schema.type === "string") return typeof value === "string" && value.length > 0 && value.length <= 900 && (!schema.enum || schema.enum.includes(value));
  if (schema.type === "boolean") return typeof value === "boolean";
  if (schema.type === "array") return Array.isArray(value) && value.length >= schema.minItems && value.length <= schema.maxItems && value.every(v => validateSchema(v, schema.items));
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const obj = value as Record<string, unknown>;
  return Object.keys(obj).length === Object.keys(schema.properties).length && Object.entries(schema.properties).every(([k, child]) => validateSchema(obj[k], child));
}
export function readPlannerInput(raw: unknown): { action: "questions" | "plan"; business: Business; answers: Answer[] } {
  if (!raw || typeof raw !== "object") throw new Error("Please complete your business details.");
  const input = raw as Record<string, unknown>;
  if (input.action !== "questions" && input.action !== "plan") throw new Error("Invalid planning request.");
  if (input.websiteTrap) throw new Error("Unable to process this request.");
  const business = {} as Business;
  const b = input.business as Record<string, unknown> | undefined;
  for (const [key, max] of Object.entries({ company: 120, industry: 100, challenge: 1500, website: 200, tools: 400, volume: 100, budget: 100, timing: 100 })) {
    const val = b?.[key];
    if (typeof val !== "string" || val.length > max) throw new Error("Please check the length of your answers.");
    business[key as keyof Business] = val.trim();
  }
  if (business.company.length < 2 || business.industry.length < 2 || business.challenge.length < 20) throw new Error("Add your business name, industry, and at least 20 characters about what needs to improve.");
  const answers: Answer[] = [];
  if (input.action === "plan") {
    if (!business.budget || !business.timing || !Array.isArray(input.answers) || input.answers.length !== 3) throw new Error("Complete the follow-up questions, budget, and timing first.");
    for (const a of input.answers) {
      if (!a || typeof a.question !== "string" || typeof a.answer !== "string" || !a.answer.trim() || a.question.length > 900 || a.answer.length > 600) throw new Error("Please complete each follow-up answer (up to 600 characters).");
      answers.push({ question: a.question, answer: a.answer.trim() });
    }
  }
  return { action: input.action, business, answers };
}
export function makeBrief(b: Business, answers: Answer[], p: Plan): string {
  const short = (s: string, max: number) => s.length > max ? s.slice(0, max - 1).trimEnd() + "…" : s;
  return [
    `PROJECT BRIEF — ${short(b.company, 80)}`, `Industry: ${short(b.industry, 60)}`,
    `Goal: ${short(b.challenge, 250)}`, `Website: ${short(b.website || "Not provided", 100)}`,
    `Tools: ${short(b.tools || "Not provided", 100)} | Inquiries: ${short(b.volume || "Unknown", 40)}`,
    `Budget: ${short(b.budget, 40)} | Timing: ${short(b.timing, 40)}`,
    "BUSINESS DETAILS", ...answers.map(a => `${short(a.question, 50)} ${short(a.answer, 80)}`),
    "PLANNING DRAFT / FOR DISCUSSION", short(p.summary, 160),
    "WEBSITE", ...p.pages.map(x => short(`${x.title}: ${x.purpose}`, 70)),
    "WORKFLOW", ...p.workflow.map(x => short(`${x.title}: ${x.detail}`, 75)),
    "PRIORITIES", ...p.priorities.map(x => short(`${x.phase}: ${x.title}`, 65)),
    "CONFIRM", ...p.assumptions.slice(0, 2).map(x => short(x, 90)),
    "Planning draft only. Scope, price, timing and integration feasibility need Deven’s review.",
  ].join("\n");
}

type Playbook = { service: string; proof: string; cta: string; questions: string[]; hints: string[]; qualify: string[] };
const playbooks: Record<string, Playbook> = {
  "Landscaping & trades": { service: "Services & service area", proof: "Completed projects", cta: "Request a project review", questions: ["Which services or projects do you want more of?", "What areas do you serve, and what makes a project a good fit?", "What happens between an inquiry and an approved estimate?"], hints: ["Patios, maintenance, remodels…", "Cities, project size, minimum scope…", "Site visit, photos, owner review…"], qualify: ["Which service do you need, and where is the project?", "What is the scope, budget range, and desired start date?"] },
  "Auto services": { service: "Repairs & vehicle specialties", proof: "Shop & customer experience", cta: "Request a service appointment", questions: ["Which repairs and vehicle types do you want to focus on?", "What should customers know before requesting an appointment?", "Who reviews requests and confirms shop availability?"], hints: ["Transmission repair, diagnostics, specific makes…", "Hours, service area, diagnostic process…", "Service advisor, phone callback, shop calendar…"], qualify: ["What is the vehicle year, make, and model?", "What service is needed, and when can you bring the vehicle in?"] },
  "Real estate": { service: "Buying, selling & local expertise", proof: "Properties & client stories", cta: "Discuss your next move", questions: ["Which clients and property services are your focus?", "Which markets do you serve?", "How do you qualify and follow up with a new inquiry?"], hints: ["Buyers, sellers, investment property…", "Cities, neighborhoods, property types…", "Consultation, financing readiness, CRM tasks…"], qualify: ["Are you buying, selling, or exploring your options?", "Which area, price range, and moving timeline are you considering?"] },
  "Therapy & coaching": { service: "Services & approach", proof: "Meet the practitioner", cta: "Request a consultation", questions: ["Which services should the website explain?", "What practical details help someone decide whether to reach out?", "How are consultation requests reviewed and scheduled?"], hints: ["Service names only; no client or medical details.", "Location, virtual options, fees, availability…", "Staff review and an approved scheduling tool…"], qualify: ["Are you looking for an in-person or virtual consultation?", "What availability and payment arrangements do you need? Do not include medical details."] },
  "Professional services": { service: "Services & engagement options", proof: "Experience & case studies", cta: "Discuss your project", questions: ["Which services or engagements do you want more of?", "What scope makes a client a good fit?", "How do you move from an inquiry to a proposal?"], hints: ["Consulting, recurring support, one-off projects…", "Deliverables, business needs, minimum engagement…", "Discovery call, review, written proposal…"], qualify: ["What outcome and deliverables do you need?", "What is your budget range and decision timeline?"] },
  "Retail & hospitality": { service: "Offerings & visiting information", proof: "The experience", cta: "Plan your visit", questions: ["What do you most want visitors to discover or book?", "What practical information do customers ask for most?", "How are orders, reservations, or special requests handled?"], hints: ["Products, appointments, dining, events…", "Hours, location, menu, accessibility…", "Booking platform, phone, staff review…"], qualify: ["What product, visit, or event are you interested in?", "What date, quantity, or group size should staff review?"] },
};
const fallback = playbooks["Professional services"];
export function buildQuestions(b: Business): Questions {
  const book = playbooks[b.industry] || fallback;
  return { understanding: `Let’s map the services, customer fit, and inquiry process for ${b.company}. These three details will be included in your project brief.`, questions: book.questions.map((question, i) => ({ question, hint: book.hints[i] })) };
}
export function buildPlan(b: Business, answers: Answer[]): Plan {
  const book = playbooks[b.industry] || fallback;
  const lean = ["Under $1,000", "$1,000–$3,000"].includes(b.budget);
  const highVolume = ["50–200 per month", "More than 200 per month"].includes(b.volume);
  const sensitive = b.industry === "Therapy & coaching";
  const exploring = b.timing === "Just exploring";
  const excerpt = (s: string, max = 180) => s.length > max ? s.slice(0, max - 1).trimEnd() + "…" : s;
  const focus = excerpt(answers[0]?.answer || "Confirm the core services with Deven.");
  const fit = excerpt(answers[1]?.answer || "Confirm the service area and project requirements.");
  const process = excerpt(answers[2]?.answer || "Confirm who handles new inquiries.");
  const tracking = highVolume ? "A shared inquiry queue" : "A simple inquiry tracker";
  return {
    title: `${b.company}: a clearer path from interest to inquiry`,
    summary: `Start with ${lean ? "a focused website and a clear inquiry form" : "clear service pages and a structured inquiry process"}. Your stated goal: “${excerpt(b.challenge, 240)}” The plan below uses your industry, budget, inquiry volume, and timing; your written answers give Deven the detail to refine it.`,
    headline: b.company,
    subheading: `Make your services easy to understand and the next step easy to take. Service focus to shape the copy: ${focus}`,
    callToAction: book.cta,
    pages: [
      { title: "Home", purpose: "Introduce the business, show credible proof, and lead visitors to one clear action." },
      { title: book.service, purpose: `Explain the services you want to grow: ${focus}` },
      { title: book.proof, purpose: sensitive ? "Present your approach and qualifications with permission; keep private client information out." : "Use real photographs, approved client feedback, and specific examples of the work." },
      { title: "Contact & fit", purpose: `Clarify who you can help before asking for contact details. Your fit criteria: ${fit}` },
    ],
    workflow: [
      { title: "Capture the right details", detail: sensitive ? "Use a minimal consultation form for contact and scheduling preferences, without medical history." : `A short form collects the relevant details. ${book.qualify[0]}`, humanReview: false },
      { title: tracking, detail: b.tools ? `First check whether your existing tools (${excerpt(b.tools, 180)}) can track status and ownership. Compatibility needs review.` : "Track new, reviewing, contacted, and closed inquiries in one place. Choose the simplest tool that fits.", humanReview: false },
      { title: "Review fit before making promises", detail: `Keep your team in charge of availability, estimates, and acceptance. Current process to map: ${process}`, humanReview: true },
      { title: "Give every inquiry a next step", detail: highVolume ? "Assign an owner and a due date. Add a view of unanswered requests so the team can follow up." : "Record the next action and a follow-up date after each conversation. Start manually before automating.", humanReview: true },
    ],
    priorities: [
      { phase: "First", title: exploring ? "Validate the scope" : lean ? "Launch the essentials" : "Build a clear service-to-inquiry path", reason: exploring ? "Use this brief to decide what is worth building before committing to a schedule." : `${b.website ? "Review the existing site with Deven" : "Define the first website"}. ${lean ? "Use sections on one focused page first; the page ideas above can expand later." : "Connect service information, proof, and a relevant inquiry form."} Budget preference: ${b.budget}; this is not a quote.` },
      { phase: "Next", title: tracking, reason: highVolume ? "With 50+ monthly inquiries, clear ownership and a view of unanswered requests can help prevent missed follow-ups." : "Record inquiry quality and follow-up time before adding complexity. Keep the process manageable for the team." },
      { phase: "Later", title: "Automate a proven repeat task", reason: "After the process is working, assess reminders, status updates, or scheduling links. Confirm tool support and ongoing costs before adding an integration." },
    ],
    qualification: book.qualify,
    assumptions: [
      `Requested timing: ${b.timing}. Scope, price, and availability require Deven’s review.`,
      "Existing-tool compatibility and any third-party costs need confirmation. This plan does not activate integrations.",
      b.website ? "Your website has not been scanned or audited by this planner." : "Services, approved photos, and final website copy still need confirmation.",
      sensitive ? "Consultation handling needs an appropriate privacy review. This plan covers administrative steps only." : "Your service and fit descriptions are planning inputs, not verified business claims.",
    ],
    successMeasures: ["Qualified inquiries compared with total inquiries", "Time from an inquiry to the first personal response", sensitive ? "Consultations requested and confirmed" : "Inquiries that move to a booked appointment or approved project", "Requests left without a recorded next step"],
  };
}
