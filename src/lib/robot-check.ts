/** Cloudflare Turnstile. Without both keys the check is off, and only the limits on attempts protect the rooms. */
export const robotCheckOn = () => Boolean(process.env.TURNSTILE_SITE_KEY && process.env.TURNSTILE_SECRET_KEY);

/** Asks Cloudflare whether this answer from the booking page is real. Each one works once, for five minutes. */
export async function isPerson(token: string | undefined) {
  if (!robotCheckOn()) return true;
  if (!token || token.length > 2048) return false;
  try {
    const response = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ secret: process.env.TURNSTILE_SECRET_KEY, response: token }),
      signal: AbortSignal.timeout(8_000),
      cache: "no-store",
    });
    if (response.status >= 500) throw new Error(`Cloudflare answered ${response.status}`);
    const result = (await response.json()) as { success: boolean; "error-codes"?: string[] };
    if (!result.success) console.warn("Robot check refused", result["error-codes"]);
    return result.success === true;
  } catch (error) {
    // A fault at Cloudflare shouldn't close the hotel. The limits on attempts still apply.
    console.error("Could not reach the robot check, so it was skipped", error);
    return true;
  }
}
