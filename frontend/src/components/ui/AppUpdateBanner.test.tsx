import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import i18n from "@/i18n";
import uz from "@/i18n/locales/uz.json";
import ru from "@/i18n/locales/ru.json";
import en from "@/i18n/locales/en.json";
import { appUpdate } from "@/lib/appUpdate";
import { onBeforeReload } from "@/lib/safeReload";
import { AppUpdateBanner } from "./AppUpdateBanner";

afterEach(() => act(() => appUpdate.reset()));

describe("AppUpdateBanner", () => {
  it("shows only once a new version is offered", () => {
    render(<AppUpdateBanner />);
    expect(screen.queryByRole("status")).toBeNull();
    act(() => appUpdate.offer(vi.fn()));
    expect(screen.getByRole("status")).toHaveTextContent(i18n.t("app_update.banner"));
  });

  it("reconnecting enables a retry without reloading, and unsaved work still blocks it", async () => {
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    const apply = vi.fn();
    const save = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    const off = onBeforeReload(save);
    try {
      render(<AppUpdateBanner />);
      act(() => appUpdate.offer(apply, "interrupted"));
      const button = screen.getByRole("button", { name: i18n.t("common.qayta_urinish") });
      expect(button).toBeDisabled();
      expect(screen.getByRole("status")).toHaveTextContent(i18n.t("app_update.offline"));
      online.mockReturnValue(true);
      act(() => { window.dispatchEvent(new Event("online")); });
      expect(button).toBeEnabled();
      expect(screen.getByRole("status")).toHaveTextContent(i18n.t("app_update.interrupted"));
      expect(save).not.toHaveBeenCalled();
      await act(async () => { fireEvent.click(button); });
      expect(apply).not.toHaveBeenCalled();
      expect(screen.getByRole("status")).toHaveTextContent(i18n.t("app_update.not_saved"));
      await act(async () => { fireEvent.click(button); });
      expect(apply).toHaveBeenCalledTimes(1);
    } finally {
      online.mockRestore();
      off();
    }
  });

  it("the button saves first, then updates", async () => {
    const apply = vi.fn();
    const order: string[] = [];
    const off = onBeforeReload(async () => { order.push("saved"); });
    apply.mockImplementation(() => order.push("applied"));
    render(<AppUpdateBanner />);
    act(() => appUpdate.offer(apply));
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: i18n.t("app_update.apply") })); });
    expect(order).toEqual(["saved", "applied"]);
    off();
  });

  it("does not navigate if the connection drops during the save", async () => {
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    const apply = vi.fn();
    const off = onBeforeReload(() => {
      online.mockReturnValue(false);
      window.dispatchEvent(new Event("offline"));
      return true;
    });
    try {
      render(<AppUpdateBanner />);
      act(() => appUpdate.offer(apply, "interrupted"));
      await act(async () => { fireEvent.click(screen.getByRole("button")); });
      expect(apply).not.toHaveBeenCalled();
      expect(screen.getByRole("button")).toBeDisabled();
    } finally {
      online.mockRestore();
      off();
    }
  });

  it("when the room could not be saved it does not update, and says so", async () => {
    const apply = vi.fn();
    const off = onBeforeReload(async () => false);
    render(<AppUpdateBanner />);
    act(() => appUpdate.offer(apply));
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: i18n.t("app_update.apply") })); });
    expect(apply).not.toHaveBeenCalled();
    expect(screen.getByRole("status")).toHaveTextContent(i18n.t("app_update.not_saved"));
    off();
  });

  // Phone QA 2026-11-24 (#393 #10, rasm 11): a strip across the top covered the studio's undo,
  // redo, ? and ⋮. A small pill at the bottom, over the 3D only.
  it("does not lie across the top of the page", () => {
    render(<AppUpdateBanner />);
    act(() => appUpdate.offer(vi.fn()));
    const el = screen.getByRole("status");
    expect(el.className).not.toMatch(/\btop-0\b|\binset-x-0\b/);
    expect(el.className).toMatch(/\bbottom-/);
  });

  // Phone QA 2026-11-28 (#405 #3): at 6rem over the bottom its right end lay on the studio's
  // "Rang" button (the ring of panel buttons, bottom right, reaches ~10rem up). Above that ring.
  it("sits above the ring of panel buttons at the bottom right", () => {
    render(<AppUpdateBanner />);
    act(() => appUpdate.offer(vi.fn()));
    const m = /bottom-\[calc\(env\(safe-area-inset-bottom\)\+(\d+(?:\.\d+)?)rem\)\]/.exec(screen.getByRole("status").className);
    expect(m).not.toBeNull();
    expect(Number(m![1])).toBeGreaterThanOrEqual(11);
  });

  it("has its texts in all three languages", () => {
    for (const l of [uz, ru, en] as Record<string, Record<string, string>>[]) {
      for (const k of ["banner", "apply", "not_saved", "offline", "interrupted"]) expect(l.app_update?.[k]).toBeTruthy();
    }
  });
});
