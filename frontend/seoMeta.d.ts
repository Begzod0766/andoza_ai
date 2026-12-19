import type { HtmlTagDescriptor, Plugin } from "vite";
export declare function verificationTags(env: Record<string, string | undefined>): HtmlTagDescriptor[];
/** Puts the verification <meta> tags into index.html at build (vite.config.ts). */
export declare function seoMetaPlugin(env: Record<string, string | undefined>): Plugin;
