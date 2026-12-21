/** What the landing's two engines share: the page root, its text lookups and the motion preference. */
export type LandingContext = {
  /** The page's root element; every lookup stays inside it. */
  root: HTMLElement;
  /** Text of `landing.page.<key>` in the current language. */
  tr: (key: string) => string;
  /** Text of `landing.studio.<key>` in the current language. */
  ts: (key: string) => string;
  motion: MediaQueryList;
};

/** The prototype's rendered frames, masks and SVGs (public/landing). */
export const LANDING_ASSETS = "/landing/";

/** «O'z xonamni yaratish» / «Bepul boshlash»: the room is drawn or typed first (no LiDAR needed);
 *  an account is asked for only when the room is saved. */
export const CREATE_ROOM_HREF = "/scan/draw";
