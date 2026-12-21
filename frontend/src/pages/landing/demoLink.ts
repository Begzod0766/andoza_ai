/**
 * «Namuna xonani sinab ko'rish»: the sample room is the landing's own scroll
 * story, so trying it needs no account and writes nothing anywhere. The button
 * scrolls to the story's wallpaper step (04/07), where the visitor picks a
 * wallpaper and the wall, the roll price and the estimate change together.
 *
 * The links are plain `#story` anchors, so without script they still land on
 * the story; with script they land on the wallpaper step itself.
 */
import type { MouseEvent } from "react";
import { storyProgress } from "./story/referenceStoryEngine";

export const DEMO_HREF = "#story";

/** The wallpaper step, just after its samples have come in and before the hand's first tap. */
const WALLPAPER_STEP = storyProgress(3, 0.08);

/** Scrolls to the wallpaper step of the story; false when the story is not on the page. */
export function scrollToDemo(): boolean {
  const story = document.getElementById("story");
  const stage = document.getElementById("stage");
  if (!story || !stage) return false;
  const top = story.getBoundingClientRect().top + window.scrollY;
  const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  window.scrollTo({
    top: top + (story.offsetHeight - stage.offsetHeight) * WALLPAPER_STEP,
    behavior: reduce ? "auto" : "smooth",
  });
  return true;
}

export function onDemoClick(event: MouseEvent<HTMLAnchorElement>): void {
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
  if (scrollToDemo()) event.preventDefault();
}

/** «O'z xonamni yaratish»: starts with the room's measurements (drawn or typed, no LiDAR
 *  needed); the account is asked for only when the drawn room is saved. */
export const CREATE_ROOM_HREF = "/scan/draw";
