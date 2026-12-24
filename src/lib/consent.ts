/** What the visitor allows. "unset" means they haven't chosen, which counts as no. */
export type Consent = "unset" | "none" | "map";

export const CONSENT_COOKIE = "gulistan_consent";
export const CONSENT_DAYS = 180;
// Raise this when a new kind of optional cookie is added, so everyone is asked again.
const VERSION = "1";

export function readConsent(cookies: string): Consent {
  const value = cookies.split(/;\s*/).find((c) => c.startsWith(`${CONSENT_COOKIE}=`))?.slice(CONSENT_COOKIE.length + 1);
  if (value === `${VERSION}.map`) return "map";
  return value === `${VERSION}.none` ? "none" : "unset";
}

export const consentCookie = (choice: "none" | "map", secure: boolean) =>
  `${CONSENT_COOKIE}=${VERSION}.${choice}; Path=/; Max-Age=${CONSENT_DAYS * 86_400}; SameSite=Lax${secure ? "; Secure" : ""}`;
