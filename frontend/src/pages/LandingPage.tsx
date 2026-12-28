import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import i18n, { LANGUAGES, isLanguage } from "@/i18n";
import { useLocale } from "@/i18n/useLocale";
import { CookieSettingsButton } from "@/components/consent/CookieConsentBanner";
import { useConsent } from "@/lib/consent";
import { useEmbeddedApp } from "@/lib/embedded";
import { recordLandingVisit } from "@/lib/landingEvents";
import { AppDownload } from "./landing/AppDownload";
import { Icon } from "./landing/landingIcons";
import { startHero, type HeroEngine } from "./landing/heroEngine";
import { startStudio, type StudioEngine } from "./landing/studioEngine";
import { CREATE_ROOM_HREF, LANDING_ASSETS } from "./landing/landingContext";
import { HERO_ROOM, HEIGHT_RANGE, SIDE_RANGE } from "./landing/pricing";
import "./landing/landing.css";

/**
 * The public landing (approved prototype, 2026-12-21): a rendered room that turns and takes a colour,
 * a seven-step scroll demo of the studio, before/after, three steps, plans and the footer.
 *
 * React renders the markup and its fixed text in the site's language (landing.page.* / landing.studio.*);
 * the two engines draw the canvases and fill what changes while the page is open, and are stopped when
 * the page goes. The cookie banner and page-view analytics come from RootLayout, as on every page.
 */
export default function LandingPage() {
  const { t } = useTranslation();
  const { language, setLanguage } = useLocale();
  const rootRef = useRef<HTMLDivElement>(null);
  const hero = useRef<HeroEngine | null>(null);
  const studio = useRef<StudioEngine | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const embedded = useEmbeddedApp();
  const { choice } = useConsent();
  const [landingAt, setLandingAt] = useState<number | null>(null);
  const drawLink = { to: CREATE_ROOM_HREF, state: landingAt === null ? null : { landingAt } };
  const p = (key: string) => t(`landing.page.${key}` as never) as string;

  useEffect(() => {
    setLandingAt(choice === "accepted" && !embedded ? recordLandingVisit() : null);
  }, [choice, embedded]);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const context = {
      root,
      tr: (key: string) => i18n.t(`landing.page.${key}` as never) as string,
      ts: (key: string) => i18n.t(`landing.studio.${key}` as never) as string,
      motion,
    };
    hero.current = startHero(context);
    studio.current = startStudio(context);
    // The browser may have resolved the fragment before this lazy page mounted.
    if (window.location.hash === "#app") root.querySelector("#app")?.scrollIntoView({ behavior: "instant" });
    return () => {
      hero.current?.dispose();
      studio.current?.dispose();
      hero.current = studio.current = null;
    };
  }, []);

  // A new language: the engines redraw what they wrote; the title and description follow.
  useEffect(() => {
    hero.current?.setLanguage();
    studio.current?.setLanguage();
    const description = document.querySelector<HTMLMetaElement>('meta[name="description"]');
    const before = { title: document.title, description: description?.content };
    document.title = p("metaTitle");
    if (description) description.content = p("metaDescription");
    return () => {
      document.title = before.title;
      if (description && before.description !== undefined) description.content = before.description;
    };
  }, [language]); // eslint-disable-line react-hooks/exhaustive-deps

  // The phone menu closes on a click anywhere else or on Escape.
  useEffect(() => {
    if (!menuOpen) return;
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !(e.target as Element).closest?.(".menu")) setMenuOpen(false);
    };
    document.addEventListener("click", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("click", close);
      document.removeEventListener("keydown", close);
    };
  }, [menuOpen]);

  const titled = (key: string) => ({ title: p(key), "aria-label": p(key) });

  return (
    <div className="lp" ref={rootRef} data-testid="landing">
      <header>
        <div className="wrap nav">
          <a className="logo" href="#top">
            <img src={LANDING_ASSETS + "brand.svg"} alt="" />
            andoza<span>.ai</span>
          </a>
          <nav id="navlinks" className={menuOpen ? "visible" : undefined}>
            <a href="#features">{p("features")}</a>
            <a href="#steps">{p("how")}</a>
            <a href="#price">{p("plans")}</a>
            {!embedded && <a href="#app">{p("appNav")}</a>}
            <Link className="mobile-start" {...drawLink}>{p("start")}</Link>
          </nav>
          <div className="actions">
            <label className="lang">
              <Icon name="globe" />
              <select
                aria-label={p("language")}
                id="lang"
                value={language}
                onChange={(e) => isLanguage(e.target.value) && setLanguage(e.target.value)}
              >
                {LANGUAGES.map(({ id }) => (
                  <option key={id} value={id}>
                    {id.toUpperCase()}
                  </option>
                ))}
              </select>
              <Icon name="down" />
            </label>
            <Link to="/login" className="login">
              {p("login")}
            </Link>
            <Link {...drawLink} className="btn sm start">
              {p("start")}
            </Link>
            <button
              type="button"
              className="menu tool"
              aria-expanded={menuOpen}
              aria-controls="navlinks"
              aria-label={p("menu")}
              onClick={() => setMenuOpen((open) => !open)}
            >
              <Icon name="menu" />
            </button>
          </div>
        </div>
      </header>

      <main id="top">
        <section className="hero">
          <div className="wrap grid">
            <div className="lead">
              <div className="eyebrow">
                <Icon name="cube" />
                <span>{p("intro")}</span>
              </div>
              <h1>
                <span>{p("head")}</span>
                <br />
                <em>
                  <span>{p("blue")}</span>
                  <svg viewBox="0 0 300 16" preserveAspectRatio="none" aria-hidden="true">
                    <path d="M3 13Q118 -6 294 9Q197 4 26 14" stroke="#518bff" strokeWidth="3" strokeLinecap="round" fill="#518bff" />
                  </svg>
                </em>
              </h1>
              <p>{p("subtitle")}</p>
              <div className="cta">
                <Link {...drawLink} className="btn start">
                  <Icon name="cube" />
                  <span>{p("draw")}</span>
                </Link>
                <button type="button" className="btn white" id="demo" onClick={() => studio.current?.jumpToDemo()}>
                  <Icon name="play" />
                  <span>{p("demo")}</span>
                </button>
              </div>
              <div className="note">
                <Icon name="check" />
                <span>{p("freeStart")}</span>
                <b />
                <Icon name="check" />
                <span>{p("noLogin")}</span>
              </div>
              <div className="quick-links">
                <button type="button" data-sheet="own" aria-haspopup="dialog">
                  <Icon name="calc" />{p("create")}
                </button>
                {!embedded && <a href="#app"><Icon name="phone" />{p("appLink")}</a>}
              </div>
            </div>
            <div className="product" id="studio">
              <div className="stage">
                <div className="soft" />
                <canvas
                  width="1450"
                  height="1247"
                  tabIndex={0}
                  id="room"
                  role="slider"
                  aria-valuemin={9}
                  aria-valuemax={69}
                  aria-valuenow={39}
                  {...titled("drag")}
                />
                <div className="pins">
                  <svg className="wires" viewBox="0 0 700 602" aria-hidden="true">
                    <path d="M138 109H150L156 185M576 467H555L536 456" />
                    <circle cx="156" cy="185" r="7" />
                    <circle cx="536" cy="456" r="7" />
                  </svg>
                  <button type="button" className="tag wall" data-open="wall">
                    <Icon name="roll" />
                    <span>
                      <b>{p("wall")}</b>
                      <small>{p("roll9")}</small>
                    </span>
                  </button>
                  <button type="button" className="tag floor" data-open="floor">
                    <Icon name="layers" />
                    <span>
                      <b>{p("floor")}</b>
                      <small>16 m²</small>
                    </span>
                  </button>
                </div>
                <button type="button" className="tool expand" id="expand" {...titled("zoom")}>
                  <Icon name="expand" />
                </button>
              </div>
              <div className="console">
                <div id="swatches" className="swatches" />
                <span className="sep" />
                <button type="button" className="tool" id="rotate" {...titled("rotate")}>
                  <Icon name="rotate" />
                </button>
                <span className="sep" />
                <button type="button" className="cost" data-open="total">
                  <small>{p("estimate")}</small>
                  <strong className="sum" aria-live="polite" />
                </button>
              </div>
            </div>
          </div>
        </section>

        {!embedded && <AppDownload landingAt={landingAt} />}

        <section id="story" aria-label="3D Studio">
          <div className="walk">
            <div className="wrap studio-grid">
              <div className="studio-nav" />
              <div className="studio-copy">
                <h2 />
                <p />
              </div>
              <div className="studio-tools" />
              <div className="studio-board">
                <div className="board-top">
                  <span>
                    <Icon name="cube" /> 3D Studio
                  </span>
                  <button type="button" className="tool again" {...titled("replay")}>
                    <Icon name="repeat" />
                  </button>
                </div>
                <div className="drawing">
                  <canvas width="1520" height="1220" id="interior" />
                </div>
                <div className="textures" />
                <div className="board-bot">
                  <span className="roomstats" />
                  <span className="pageNo" />
                </div>
              </div>
              <div className="studio-foot">
                <button type="button" id="backStage" />
                <button type="button" id="goStage">{t("landing.studio.next")}</button>
                <a href="#features" />
                <Link className="finish-demo" {...drawLink}>{p("draw")}</Link>
              </div>
            </div>
          </div>
        </section>

        <section id="features" className="wrap benefits">
          {(
            [
              ["scan", "measure"],
              ["cube", "design"],
              ["calc", "calc"],
              ["download", "download"],
            ] as const
          ).map(([icon, key]) => (
            <div key={key}>
              <Icon name={icon} />
              <div>
                <h3>{p(key)}</h3>
                <p>{p(key + "P")}</p>
              </div>
            </div>
          ))}
        </section>

        <section className="compare wrap">
          <div className="comparison">
            <img src={LANDING_ASSETS + "after.webp"} loading="lazy" alt={p("after")} />
            <img className="before" src={LANDING_ASSETS + "before.webp"} alt="" loading="lazy" />
            <span className="beforeText">{p("before")}</span>
            <span className="afterText">{p("after")}</span>
            <div className="knob">
              <Icon name="compare" />
            </div>
            <input type="range" defaultValue="38" min="0" max="100" id="split" {...titled("compare")} />
          </div>
          <div>
            <div className="eyebrow">{p("compare")}</div>
            <h2>{p("look")}</h2>
            <p>{p("lookP")}</p>
            <div className="seg">
              <button type="button" data-split="100">
                {p("before")}
              </button>
              <button type="button" className="sel" data-split="38">
                {p("compare")}
              </button>
              <button type="button" data-split="0">
                {p("after")}
              </button>
            </div>
          </div>
        </section>

        <section id="steps">
          <div className="wrap steps">
            <div>
              <div className="eyebrow">{p("how")}</div>
              <h2>{p("three")}</h2>
              <div className="stepList">
                {(
                  [
                    ["one", "oneP"],
                    ["two", "twoP"],
                    ["threeS", "threeP"],
                  ] as const
                ).map(([h, d], i) => (
                  <button type="button" data-step={i} key={h}>
                    <b>{i + 1}</b>
                    <div>
                      <h3>{p(h)}</h3>
                      <p>{p(d)}</p>
                    </div>
                  </button>
                ))}
              </div>
            </div>
            <div className="movie">
              <img id="movie" src={LANDING_ASSETS + "a0.webp"} alt="3D" />
              <strong id="caption" />
              <button type="button" className="tool" id="replay" {...titled("replay")}>
                <Icon name="repeat" />
              </button>
            </div>
          </div>
        </section>

        <section id="price" className="wrap pricing">
          <h2>{p("priceHead")}</h2>
          <div className="cards">
            <article>
              <span className="eyebrow">{p("free")}</span>
              <h2>{p("zero")}</h2>
              <ul>
                {["one", "design", "calc", "download"].map((k) => (
                  <li key={k}>{p(k)}</li>
                ))}
              </ul>
              <Link {...drawLink} className="btn start">
                {p("start")}
              </Link>
            </article>
            <article>
              <span className="eyebrow">PRO</span>
              <h2>{p("soon")}</h2>
              <ul>
                {["detailed", "unlimited", "support"].map((k) => (
                  <li key={k}>{p(k)}</li>
                ))}
              </ul>
              <p>{p("pro")}</p>
            </article>
          </div>
        </section>

        <section className="wrap banner">
          <div>
            <h2>{p("final")}</h2>
            <p>{p("finalP")}</p>
            <Link {...drawLink} className="btn white start">
              <Icon name="cube" />
              <span>{p("createRoom")}</span>
            </Link>
          </div>
          <svg viewBox="0 0 520 330" fill="none" stroke="currentColor" aria-hidden="true">
            <defs>
              <pattern id="tiles" width="24" height="24" patternUnits="userSpaceOnUse" patternTransform="skewY(27)">
                <path d="M0 0V24H24" opacity=".4" />
              </pattern>
            </defs>
            <g strokeLinejoin="round" strokeWidth="1.5">
              <path fill="url(#tiles)" d="M46 184 243 95l229 109-199 99Z" />
              <path d="M46 184V64l197-56 229 79v117M243 8V95M46 64l227 94 199-71M273 158v145" strokeDasharray="5 5" />
              <path
                d="M246 35v67l-82 37v-70zM164 87l-18 9v52l18-9M246 98l115 51-85 44-112-54M276 193v44l-112-55v-43M276 237l85-46v-42M78 186l142 70 49-25M112 165l-34 21M355 99v-33l66 25v35Z"
                strokeWidth="2"
              />
              <path d="M165 186l-55 24v-41l55-25M110 210l137 68 56-30M247 278v-42l-137-67M399 198v-35m-13-12h26l-5-21h-16zM76 232l160 81m80-10 161-83" />
            </g>
          </svg>
        </section>
      </main>

      <footer className="wrap">
        <div className="logo">
          <img src={LANDING_ASSETS + "brand.svg"} alt="" />
          andoza<span>.ai</span>
        </div>
        <a href="#features">{p("features")}</a>
        <a href="#steps">{p("how")}</a>
        <a href="#price">{p("plans")}</a>
        {!embedded && <a href="#app">{p("appLink")}</a>}
        <Link to="/login">{p("login")}</Link>
        {/* Both are public pages; they ask for an account only for an order or a message. */}
        <Link to="/dokon">{p("shop")}</Link>
        <Link to="/ustalar">{p("workers")}</Link>
        <Link to="/privacy">{t("landing.footer.privacy")}</Link>
        <Link to="/mualliflar">{t("landing.footer.credits")}</Link>
        <Link to="/delete-account">{t("landing.footer.deleteAccount")}</Link>
        <CookieSettingsButton />
        <small>© 2026 andoza.ai</small>
      </footer>

      <dialog id="view">
        <button type="button" className="tool close" {...titled("close")}>
          <Icon name="close" />
        </button>
        <div id="viewBody" />
      </dialog>
      <dialog id="sheet">
        <button type="button" className="tool close" {...titled("close")}>
          <Icon name="close" />
        </button>
        <div className="eyebrow">{p("intro")}</div>
        <h2 id="sheetTitle" />
        <form id="estimateForm">
          <fieldset id="dimensions">
            <legend>{p("sizes")}</legend>
            <div className="inputs">
              {(
                [
                  ["length", SIDE_RANGE, HERO_ROOM.length],
                  ["width", SIDE_RANGE, HERO_ROOM.width],
                  ["height", HEIGHT_RANGE, HERO_ROOM.height],
                ] as const
              ).map(([key, [min, max], value]) => (
                <label key={key}>
                  <span>{p(key)}</span>
                  <input id={key} type="number" min={min} max={max} step=".01" required defaultValue={value} />
                </label>
              ))}
            </div>
          </fieldset>
          <div className="choices" id="choices" />
          <div id="totals" aria-live="polite" />
          <details>
            <summary>{p("formula")}</summary>
            <p>{p("formulaP")}</p>
          </details>
          <button className="btn" type="submit">
            <Icon name="download" />
            <span>{p("save")}</span>
          </button>
          <Link {...drawLink} className="btn white createRoom">
            <Icon name="cube" />
            <span>{p("createRoom")}</span>
          </Link>
          <p className="createRoomP">{p("createRoomP")}</p>
        </form>
      </dialog>
    </div>
  );
}
