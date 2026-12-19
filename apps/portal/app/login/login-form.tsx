"use client";

import { useEffect, useState } from "react";
import { signIn } from "next-auth/react";
import Link from "next/link";
import EndeavorPortalLogo from "@/components/endeavor-portal-logo";
import type { EndeavorPortalBrand } from "@/lib/endeavor-portal";
import TieGuiBrand from "@/components/tiegui-brand";
import { useRouter } from "next/navigation";
import {
  sanitizeRedirectPath,
  sanitizeSameOriginRedirectUrl,
} from "@/lib/safe-redirect";

function getFriendlyAuthError(errorCode: string, es: boolean, branded: boolean): string {
  switch (errorCode) {
    case "Configuration":
      if (branded) return es
        ? "El acceso no está disponible. Inténtalo más tarde o contacta con tu administrador."
        : "Sign-in is unavailable. Try again later or contact your administrator.";
      return es
        ? "El inicio de sesión no está disponible. Inténtalo más tarde o contacta con TieGui."
        : "Sign-in is temporarily unavailable. Try again later or contact TieGui.";
    case "AccessDenied":
      return es
        ? "Tu cuenta no tiene acceso. Solicita acceso abajo."
        : "Your account does not have access. Request access below.";
    case "CredentialsSignin":
      return es
        ? "El correo electrónico o la contraseña no son correctos. Inténtalo de nuevo."
        : "Email or password is incorrect. Try again.";
    case "MissingFields":
      return es
        ? "Completa los campos obligatorios para continuar."
        : "Complete the required fields to continue.";
    default:
      return es
        ? "No se pudo iniciar sesión. Inténtalo de nuevo."
        : "Sign-in failed. Please try again.";
  }
}

export default function LoginForm({
  locale,
  brand,
  languageSwitch,
}: {
  locale: string;
  brand?: EndeavorPortalBrand | null;
  languageSwitch?: React.ReactNode;
}) {
  const es = locale.startsWith("es");
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordSubmitting, setPasswordSubmitting] = useState(false);
  const defaultPath = brand ? "/app/builder" : "/";
  const [nextPath, setNextPath] = useState(defaultPath);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [showRequestAccess, setShowRequestAccess] = useState(false);
  const [requestName, setRequestName] = useState("");
  const [requestCompany, setRequestCompany] = useState("");
  const [requestPhone, setRequestPhone] = useState("");
  const [requestNote, setRequestNote] = useState("");

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    setNextPath(sanitizeRedirectPath(params.get("next"), defaultPath));
    setErrorCode(params.get("error"));
  }, [defaultPath]);

  const credentialRejected = errorCode === "CredentialsSignin";
  const authError = errorCode ? getFriendlyAuthError(errorCode, es, Boolean(brand)) : null;

  const handleRequestAccess = () => {
    const to = "admin@tieguisolutions.com";
    const subject = "Portal access request";
    const bodyLines = [
      "Please grant portal access for:",
      "",
      `Email: ${email || "(enter email above)"}`,
      requestName ? `Name: ${requestName}` : null,
      requestCompany ? `Company: ${requestCompany}` : null,
      requestPhone ? `Phone: ${requestPhone}` : null,
      requestNote ? `Notes: ${requestNote}` : null,
      "",
      `Requested from: ${typeof window !== "undefined" ? window.location.href : ""}`,
    ].filter(Boolean);
    const body = bodyLines.join("\n");

    window.location.href = `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  };

  const handlePasswordSignIn = async (
    event: React.FormEvent<HTMLFormElement>,
  ) => {
    event.preventDefault();
    if (passwordSubmitting) return;

    const trimmedEmail = email.trim();
    const badEmail = Boolean(brand && trimmedEmail && !/^[^\s@]+@[^\s@]+$/.test(trimmedEmail));
    const nextEmailError = trimmedEmail
      ? badEmail ? (es ? "Introduce un correo electrónico válido." : "Enter a valid email address.") : null
      : es
        ? "Introduce tu correo electrónico."
        : "Enter your email.";
    const nextPasswordError = password
      ? null
      : es
        ? "Introduce tu contraseña."
        : "Enter your password.";
    setEmailError(nextEmailError);
    setPasswordError(nextPasswordError);
    if (nextEmailError || nextPasswordError) {
      setErrorCode("MissingFields");
      return;
    }

    setPasswordSubmitting(true);
    setErrorCode(null);

    try {
      const result = await signIn("credentials", {
        email: trimmedEmail,
        password,
        redirect: false,
        callbackUrl: nextPath,
      });

      if (result?.error) {
        setErrorCode(result.error);
        return;
      }

      if (!result?.ok) {
        setErrorCode("Unknown");
        return;
      }
      router.push(
        sanitizeSameOriginRedirectUrl(
          result?.url,
          window.location.origin,
          nextPath,
        ),
      );
    } catch {
      setErrorCode("Unknown");
    } finally {
      setPasswordSubmitting(false);
    }
  };

  return (
    <main
      className={brand ? "page auth-surface" : "page auth-surface daily-login"}
      data-endeavor-portal={brand ? "" : undefined}
      lang={brand ? locale : undefined}
    >
      <section className="auth-card">
        <div className="tiegui-auth-brand endeavor-auth-header">
          {brand ? (
            <EndeavorPortalLogo brand={brand} />
          ) : (
            <TieGuiBrand
              subtitle={
                es
                  ? "Tu negocio. Bajo control."
                  : "Your business. Under control."
              }
            />
          )}
          {languageSwitch}
        </div>
        <h1>
          {brand
            ? es
              ? "Acceso del equipo"
              : "Staff sign-in"
            : es
              ? "Panel de clientes"
              : "Client Command Center"}
        </h1>
        <p className="muted">
          {brand
            ? es
              ? "Inicia sesión con tu cuenta del equipo."
              : "Sign in to manage buyer inquiries and home deliveries."
            : es
              ? "Acceso por invitación para clientes activos de TieGui."
              : "Invite-only access for active TieGui clients."}
        </p>
        <form onSubmit={handlePasswordSignIn} className="auth-form" noValidate={Boolean(brand)}>
          <label>
            {es ? "Correo electrónico" : "Email"}
            <input
              type="email"
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              value={email}
              onChange={(event) => {
                setEmail(event.target.value);
                if (emailError) setEmailError(null);
                if (credentialRejected) setErrorCode(null);
              }}
              placeholder={brand && es ? "tu@empresa.com" : "you@business.com"}
              required
              disabled={passwordSubmitting}
              aria-invalid={Boolean(emailError) || credentialRejected}
              aria-describedby={credentialRejected ? "login-error" : undefined}
            />
            {emailError ? (
              <span className="form-status">{emailError}</span>
            ) : null}
          </label>
          <label>
            {es ? "Contraseña" : "Password"}
            <div className="auth-password-field">
              <input
                type={showPassword ? "text" : "password"}
                value={password}
                onChange={(event) => {
                  setPassword(event.target.value);
                  if (passwordError) setPasswordError(null);
                  if (credentialRejected) setErrorCode(null);
                }}
                placeholder={es ? "Tu contraseña" : "Your password"}
                autoComplete="current-password"
                required
                disabled={passwordSubmitting}
                aria-invalid={Boolean(passwordError) || credentialRejected}
                aria-describedby={
                  credentialRejected ? "login-error" : undefined
                }
              />
              <button
                type="button"
                className="auth-password-toggle"
                onClick={() => setShowPassword((current) => !current)}
                aria-label={
                  showPassword
                    ? es
                      ? "Ocultar contraseña"
                      : "Hide password"
                    : es
                      ? "Mostrar contraseña"
                      : "Show password"
                }
                aria-pressed={showPassword}
                disabled={passwordSubmitting}
              >
                {showPassword
                  ? es
                    ? "Ocultar"
                    : "Hide"
                  : es
                    ? "Mostrar"
                    : "Show"}
              </button>
            </div>
            {passwordError ? (
              <span className="form-status">{passwordError}</span>
            ) : null}
          </label>

          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              gap: 10,
            }}
          >
            <Link
              className="muted"
              href={`/forgot-password?email=${encodeURIComponent(email)}`}
            >
              {es ? "¿Olvidaste tu contraseña?" : "Forgot password?"}
            </Link>
          </div>

          {authError ? (
            <p id="login-error" className="auth-login-error" role="alert">
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                width="20"
                height="20"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
              >
                <circle cx="12" cy="12" r="9" />
                <path d="m9 9 6 6m0-6-6 6" />
              </svg>
              <span>{authError}</span>
            </p>
          ) : null}

          <button
            className="btn primary"
            type="submit"
            disabled={passwordSubmitting}
          >
            {passwordSubmitting
              ? es
                ? "Iniciando sesión…"
                : "Signing in…"
              : es
                ? "Entrar al panel"
                : brand
                  ? "Sign in"
                  : "Access Dashboard"}
          </button>
          {!brand && (
            <p className="form-status">
              {es
                ? "Te enviaremos una contraseña temporal al crear tu cuenta. Podrás cambiarla después de iniciar sesión."
                : "We’ll send you a temporary password when your account is created. You can change it after your first login."}
            </p>
          )}
          {passwordSubmitting ? (
            <p className="form-status" role="status">
              {es ? "Iniciando sesión…" : "Signing in…"}
            </p>
          ) : null}
        </form>

        {brand ? (
          <p className="muted auth-secondary">
            {es
              ? "Para ver tu proyecto, abre el enlace privado de Endeavor."
              : "Buying a home? Open the private project link from your Endeavor team."}
          </p>
        ) : (
          <div className="auth-secondary">
            <div className="auth-secondary-head">
              <h2>{es ? "¿No tienes acceso?" : "Don’t have access?"}</h2>
              <p className="muted">
                {es
                  ? "Solicita acceso y te ayudaremos a empezar."
                  : "Request access and we’ll get you set up."}
              </p>
            </div>

            {!showRequestAccess ? (
              <button
                type="button"
                className="btn secondary"
                onClick={() => setShowRequestAccess(true)}
              >
                {es ? "Solicitar acceso" : "Request access"}
              </button>
            ) : (
              <div className="auth-form" style={{ marginTop: 12 }}>
                <label>
                  {es ? "Nombre (opcional)" : "Name (optional)"}
                  <input
                    value={requestName}
                    onChange={(event) => setRequestName(event.target.value)}
                    placeholder={es ? "Tu nombre" : "Your name"}
                  />
                </label>
                <label>
                  {es ? "Empresa (opcional)" : "Company (optional)"}
                  <input
                    value={requestCompany}
                    onChange={(event) => setRequestCompany(event.target.value)}
                    placeholder={es ? "Nombre de la empresa" : "Business name"}
                  />
                </label>
                <label>
                  {es ? "Teléfono (opcional)" : "Phone (optional)"}
                  <input
                    type="tel"
                    autoComplete="tel"
                    value={requestPhone}
                    onChange={(event) => setRequestPhone(event.target.value)}
                    placeholder="(555) 555-5555"
                  />
                </label>
                <label>
                  {es ? "Notas (opcional)" : "Notes (optional)"}
                  <textarea
                    value={requestNote}
                    onChange={(event) => setRequestNote(event.target.value)}
                    placeholder={
                      es
                        ? "¿Hay algo que debamos saber?"
                        : "Anything we should know?"
                    }
                    rows={3}
                  />
                </label>

                <div className="auth-secondary-actions">
                  <button
                    type="button"
                    className="btn secondary"
                    onClick={() => setShowRequestAccess(false)}
                  >
                    {es ? "Cancelar" : "Cancel"}
                  </button>
                  <button
                    type="button"
                    className="btn primary"
                    onClick={handleRequestAccess}
                    disabled={!email}
                  >
                    {es ? "Solicitar por correo" : "Email request"}
                  </button>
                </div>

                <p className="form-status">
                  {es
                    ? "Se abrirá tu aplicación de correo para enviar una solicitud a "
                    : "This opens your email app to send a request to "}
                  <strong>admin@tieguisolutions.com</strong>.
                </p>
              </div>
            )}
          </div>
        )}
      </section>
    </main>
  );
}
