import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";

const progress = vi.hoisted(() => ({ value: { active: false, progress: 0 } }));
vi.mock("@react-three/drei", () => ({ useProgress: () => progress.value }));

import { trackModel } from "@/features/studio/modelLoads";
import { SceneLoadingOverlay } from "./SceneLoadingOverlay";

beforeEach(() => {
  progress.value = { active: false, progress: 0 };
});

describe("SceneLoadingOverlay", () => {
  // The studio sat on a black canvas for several seconds while its textures
  // and environment map loaded, with nothing saying it was busy.
  it("says the scene is loading, with how far along it is", () => {
    progress.value = { active: true, progress: 42.4 };
    render(<SceneLoadingOverlay />);
    expect(screen.getByRole("status").textContent).toBe("3D sahna yuklanmoqda… 42%");
  });

  it("leaves out a 0% that would only look stuck", () => {
    // One big environment map counts as a single item: the share stays at 0
    // until it lands, which read as a hang.
    progress.value = { active: true, progress: 0 };
    render(<SceneLoadingOverlay />);
    expect(screen.getByRole("status").textContent).toBe("3D sahna yuklanmoqda…");
  });

  it("is gone once everything has loaded", () => {
    render(<SceneLoadingOverlay />);
    expect(screen.queryByRole("status")).toBeNull();
  });
  // Mobile measure 2026-12-10 (#1): the pill went away when the studio UI came up (+2.8 s), and a
  // blank viewport stood for 1.9 s until the canvas drew (+4.7 s). drei's loaders are idle in that
  // gap (the page code is parsing, WebGL is starting, the next file has not been asked for yet), so
  // the pill now stays until the scene's first frame.
  it("stays up, with no loader running, until the scene has drawn its first frame", () => {
    const { rerender } = render(<SceneLoadingOverlay drawn={false} />);
    expect(screen.getByRole("status").textContent).toBe("3D sahna yuklanmoqda…");
    rerender(<SceneLoadingOverlay drawn />);
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("is gone once drawn and loaded, but back while later files load", () => {
    const { rerender } = render(<SceneLoadingOverlay drawn />);
    expect(screen.queryByRole("status")).toBeNull();
    progress.value = { active: true, progress: 30 };
    rerender(<SceneLoadingOverlay drawn />);
    expect(screen.getByRole("status").textContent).toBe("3D sahna yuklanmoqda… 30%");
  });

  // The same measure: 93% fell back to 78% as new files joined drei's count.
  it("never counts backwards while it is up", () => {
    progress.value = { active: true, progress: 93 };
    const { rerender } = render(<SceneLoadingOverlay drawn={false} />);
    expect(screen.getByRole("status").textContent).toBe("3D sahna yuklanmoqda… 93%");
    progress.value = { active: true, progress: 78 };
    rerender(<SceneLoadingOverlay drawn={false} />);
    expect(screen.getByRole("status").textContent).toBe("3D sahna yuklanmoqda… 93%");
    // A gap between loaders, before the first frame: still up, still 93%.
    progress.value = { active: false, progress: 100 };
    rerender(<SceneLoadingOverlay drawn={false} />);
    expect(screen.getByRole("status").textContent).toBe("3D sahna yuklanmoqda… 93%");
    progress.value = { active: true, progress: 96 };
    rerender(<SceneLoadingOverlay drawn={false} />);
    expect(screen.getByRole("status").textContent).toBe("3D sahna yuklanmoqda… 96%");
  });

  it("starts from nothing again on the next load, once it was gone", () => {
    progress.value = { active: true, progress: 90 };
    const { rerender } = render(<SceneLoadingOverlay drawn />);
    progress.value = { active: false, progress: 100 };
    rerender(<SceneLoadingOverlay drawn />);
    expect(screen.queryByRole("status")).toBeNull();
    progress.value = { active: true, progress: 20 };
    rerender(<SceneLoadingOverlay drawn />);
    expect(screen.getByRole("status").textContent).toBe("3D sahna yuklanmoqda… 20%");
  });
});

describe("monotonicProgress", () => {
  it("holds the highest share while up, and forgets it once down", async () => {
    const { monotonicProgress } = await import("./SceneLoadingOverlay");
    expect(monotonicProgress(0, 40, true)).toBe(40);
    expect(monotonicProgress(40, 10, true)).toBe(40);
    expect(monotonicProgress(40, 70, true)).toBe(70);
    expect(monotonicProgress(70, 100, false)).toBe(0);
  });
});

it("counts mounted furniture, offers retry for failures only and clears the overlay", () => {
  render(<SceneLoadingOverlay drawn />);
  const retry = vi.fn();
  let finish!: () => void, unmount!: () => void;
  act(() => {
    finish = trackModel();
    unmount = trackModel(retry);
  });
  expect(screen.getByRole('status')).toHaveTextContent('1 ta buyum yuklanmoqda');
  expect(screen.queryByRole('button')).toBeNull();
  act(() => finish());
  expect(screen.getByRole('status')).toHaveTextContent('1 ta buyum yuklanmadi');
  fireEvent.click(screen.getByRole('button', { name: 'Qayta urinish' }));
  expect(retry).toHaveBeenCalledOnce();
  act(() => unmount());
  expect(screen.queryByRole('status')).toBeNull();
});

it('does not show completion before the first frame is ready', () => {
  progress.value = { active: true, progress: 99.9 };
  render(<SceneLoadingOverlay drawn={false} />);
  expect(screen.getByRole('status')).toHaveTextContent('99%');
});
