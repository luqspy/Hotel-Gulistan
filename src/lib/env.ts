/** True on a developer's machine: allows the local database, test payments and saved emails. */
export const localMode = () =>
  process.env.NODE_ENV !== "production" || process.env.LOCAL_DEMO === "true";

export const siteUrl = () => (process.env.SITE_URL || "http://localhost:3000").replace(/\/$/, "");
