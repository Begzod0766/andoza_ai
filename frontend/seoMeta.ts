import type { HtmlTagDescriptor, Plugin } from "vite";

/** Search-console ownership tags, from build-time env. An empty value adds no tag at all. */
const VERIFICATION_META: Array<[envName: string, metaName: string]> = [
  ["VITE_GOOGLE_SITE_VERIFICATION", "google-site-verification"],
  ["VITE_YANDEX_VERIFICATION", "yandex-verification"],
];

export function verificationTags(env: Record<string, string | undefined>): HtmlTagDescriptor[] {
  const tags: HtmlTagDescriptor[] = [];
  for (const [envName, metaName] of VERIFICATION_META) {
    const content = env[envName]?.trim();
    if (!content) continue;
    tags.push({ tag: "meta", attrs: { name: metaName, content }, injectTo: "head" });
  }
  return tags;
}

/** Puts the verification <meta> tags into index.html at build (vite.config.ts). */
export function seoMetaPlugin(env: Record<string, string | undefined>): Plugin {
  return {
    name: "andoza-seo-meta",
    transformIndexHtml: () => verificationTags(env),
  };
}
