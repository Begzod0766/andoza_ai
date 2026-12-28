import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { render, screen } from "@testing-library/react";
import { StudioSceneFallback } from "@/pages/studio/three-d/SceneLoadingPill";

// The Studio's first open on a phone: 15 s to a working 3D, ~5 s of it with nothing saying it was busy
// (mobile measure 2026-12-10).
const root = resolve(__dirname, "../..");

describe("StudioSceneFallback", () => {
  it("says the 3D scene is loading while the 3D page's code downloads", () => {
    render(<StudioSceneFallback />);
    expect(screen.getByRole("status").textContent).toBe("3D sahna yuklanmoqda…");
  });
});

describe("nginx.conf", () => {
  const conf = readFileSync(resolve(root, "nginx.conf"), "utf8");
  const block = (start: string) => {
    const i = conf.indexOf(start);
    expect(i, start).toBeGreaterThan(-1);
    return conf.slice(i, conf.indexOf("\n    }\n", i));
  };

  it("caches the unhashed 3D files briefly, then serves them while it asks in the background", () => {
    const studio = block("location ~ ^/(hdri|hdr|textures|models|floor|wall|trim|draco|ies)/");
    expect(studio).toContain('Cache-Control "public, max-age=3600, stale-while-revalidate=604800"');
    expect(studio).not.toContain("immutable");
  });

  it("gzips the sky maps, also when the host nginx asks over HTTP/1.0", () => {
    const studio = block("location ~ ^/(hdri|hdr|textures|models|floor|wall|trim|draco|ies)/");
    expect(studio).toMatch(/image\/vnd\.radiance hdr;/);
    expect(studio).toMatch(/gzip_static on;/);
    expect(studio).toMatch(/gzip_http_version 1\.0;/);
    expect(studio).toMatch(/gzip_types[^;]*image\/vnd\.radiance/);
  });

  it("still revalidates the page and the service worker on every load", () => {
    expect(block("location = /index.html")).toContain('Cache-Control "no-cache"');
    expect(block("location ~ ^/(sw\\.js")).toContain('Cache-Control "no-cache"');
    expect(block("location / {")).toContain('Cache-Control "no-cache"');
  });

  it("serves the landing route and its trailing slash as HTML while missing frames stay 404", () => {
    const page = block("location ~ ^/landing/?$");
    expect(page).toContain("try_files /index.html =404;");
    expect(page).toContain('Cache-Control "no-cache"');
    expect(block("location /landing/")).toContain("try_files $uri =404;");
  });

  it("has the Dockerfile write the .gz copies gzip_static serves", () => {
    const dockerfile = readFileSync(resolve(root, "Dockerfile"), "utf8");
    expect(dockerfile).toMatch(/-name '\*\.hdr'.*gzip -9 -k/);
  });
});

describe("index.html fonts", () => {
  const html = readFileSync(resolve(root, "index.html"), "utf8");

  it("does not hold the first paint for the Google Fonts stylesheet", () => {
    const outsideNoscript = html.replace(/<noscript>[\s\S]*?<\/noscript>/g, "");
    const sheets = [...outsideNoscript.matchAll(/<link[^>]*fonts\.googleapis\.com\/css2[^>]*>/g)].map((m) => m[0]);
    const stylesheets = sheets.filter((s) => /rel="stylesheet"/.test(s));
    expect(stylesheets).toHaveLength(1);
    expect(stylesheets[0]).toContain('media="print"');
    expect(stylesheets[0]).toContain("onload=\"this.media='all'\"");
  });

  it("keeps display=swap and a no-JS fallback", () => {
    expect(html).toMatch(/<noscript><link href="https:\/\/fonts\.googleapis\.com\/css2[^"]*display=swap" rel="stylesheet" \/><\/noscript>/);
  });
});

// Mobile measure 2026-12-10 (#1): one pill from the route to the first frame. The router's fallback
// covers the 3D page's code; the canvas overlay must then stay until the scene has drawn.
describe("3D loading pill wiring", () => {
  const src = (p: string) => readFileSync(resolve(root, "src", p), "utf8");

  it("the 3D page hands the scene's first-frame state to the canvas overlay", () => {
    expect(src("pages/studio/ThreeDPage.tsx")).toMatch(/sceneDrawn=\{sceneDrawn\}/);
    expect(src("pages/studio/three-d/ThreeDCanvasScene.tsx")).toMatch(/<SceneLoadingOverlay drawn=\{sceneDrawn \|\| glFailedAt === glAttempt\} \/>/);
  });

  it("the 3D tabs' Suspense fallback is the same pill", () => {
    expect(src("router.tsx")).toMatch(/fallback=\{<StudioSceneFallback \/>\}/);
  });
});
