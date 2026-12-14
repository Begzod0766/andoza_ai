/** Search-console ownership tags, from build-time env. An empty value adds no tag at all. */
var VERIFICATION_META = [
    ["VITE_GOOGLE_SITE_VERIFICATION", "google-site-verification"],
    ["VITE_YANDEX_VERIFICATION", "yandex-verification"],
];
export function verificationTags(env) {
    var _a;
    var tags = [];
    for (var _i = 0, VERIFICATION_META_1 = VERIFICATION_META; _i < VERIFICATION_META_1.length; _i++) {
        var _b = VERIFICATION_META_1[_i], envName = _b[0], metaName = _b[1];
        var content = (_a = env[envName]) === null || _a === void 0 ? void 0 : _a.trim();
        if (!content)
            continue;
        tags.push({ tag: "meta", attrs: { name: metaName, content: content }, injectTo: "head" });
    }
    return tags;
}
/** Puts the verification <meta> tags into index.html at build (vite.config.ts). */
export function seoMetaPlugin(env) {
    return {
        name: "andoza-seo-meta",
        transformIndexHtml: function () { return verificationTags(env); },
    };
}
