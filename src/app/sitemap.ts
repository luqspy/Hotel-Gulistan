import type { MetadataRoute } from "next";
import { siteUrl } from "@/lib/env";
import { policies } from "@/lib/policies";

export default function sitemap(): MetadataRoute.Sitemap {
  return ["", "/rooms", ...Object.keys(policies).map((slug) => `/policies/${slug}`)].map((path) => ({ url: siteUrl() + path }));
}
