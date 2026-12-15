import type { MetadataRoute } from "next";

/** I motori di ricerca non devono guardare l'area riservata né le API. */
export default function robots(): MetadataRoute.Robots {
  return { rules: { userAgent: "*", allow: "/", disallow: ["/admin", "/account", "/api"] } };
}
