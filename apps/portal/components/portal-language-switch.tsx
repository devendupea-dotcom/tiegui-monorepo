import { NextIntlClientProvider } from "next-intl";
import LocaleToggle from "@/app/app/locale-toggle";
import { getRequestI18nContext } from "@/lib/i18n";

export default async function PortalLanguageSwitch() {
  const { locale, messages } = await getRequestI18nContext();
  return (
    <NextIntlClientProvider locale={locale} messages={{ localeToggle: messages.localeToggle }}>
      <LocaleToggle fullNames />
    </NextIntlClientProvider>
  );
}
