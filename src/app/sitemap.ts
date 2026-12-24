import type { MetadataRoute } from "next";
import { siteUrl } from "@/lib/env";

export default function sitemap(): MetadataRoute.Sitemap {
  return ["", "/rooms", "/policies/cancellation", "/policies/terms", "/policies/privacy"].map((path) => ({ url: siteUrl() + path }));
}
