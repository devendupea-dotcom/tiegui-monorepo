import { isValidTimeZone } from "@/lib/calendar/dates";

export const LEGACY_PROFILE_PATH = "/app/onboarding/profile";

export function canSetUpLegacyProfile(actor: {
  orgId: string;
  internalUser: boolean;
  calendarAccessRole: string;
}): boolean {
  return actor.orgId === "legacy-united" && !actor.internalUser &&
    (actor.calendarAccessRole === "OWNER" || actor.calendarAccessRole === "ADMIN");
}

type ProfileInput = {
  name: string;
  businessName: string;
  email: string | null;
  phone: string | null;
  website: string | null;
  timezone: string;
};

export function readLegacyProfile(form: FormData): { error: string } | { data: ProfileInput } {
  const field = (key: string) => {
    const value = form.get(key);
    return typeof value === "string" ? value.trim() : "";
  };
  const name = field("name");
  const businessName = field("businessName");
  const phone = field("phone");
  const email = field("businessEmail");
  const website = field("website");
  const timezone = field("calendarTimezone");
  if (!name || name.length > 100 || !businessName || businessName.length > 140) {
    return { error: "Enter your name and your business name." };
  }
  if (phone.length > 40 || (phone && !/^[\d+ ().-]{7,40}$/.test(phone))) {
    return { error: "Enter a valid business phone, or leave it blank." };
  }
  if (email.length > 120 || (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) {
    return { error: "Enter a valid public business email, or leave it blank." };
  }
  let safeWebsite: string | null = null;
  if (website) {
    try {
      const url = new URL(website);
      if (!["https:", "http:"].includes(url.protocol) || url.username || url.password ||
        !url.hostname.includes(".") || url.href.length > 160) throw new Error("Invalid website");
      safeWebsite = url.href;
    } catch {
      return { error: "Enter a full website address starting with https://, or leave it blank." };
    }
  }
  if (timezone.length > 64 || !isValidTimeZone(timezone)) {
    return { error: "Choose a valid calendar time zone." };
  }
  return { data: { name, businessName, phone: phone || null, email: email || null, website: safeWebsite, timezone } };
}
