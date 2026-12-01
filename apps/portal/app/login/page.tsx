import { getRequestI18nContext } from "@/lib/i18n";
import LoginForm from "./login-form";

export default async function LoginPage() {
  const { locale } = await getRequestI18nContext();
  return <LoginForm locale={locale} />;
}
