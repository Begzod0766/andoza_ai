import { describe, expect, it, vi } from "vitest";
import { act, render } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";

const analytics = vi.hoisted(() => ({
  trackPageview: vi.fn(),
  identifyUser: vi.fn(),
  resetUser: vi.fn(),
}));
vi.mock("@/lib/analytics", () => analytics);

import { AnalyticsTracker } from "@/components/layout/AnalyticsTracker";
import { useAuthStore } from "@/store/authStore";

describe("AnalyticsTracker", () => {
  it("sends a page view on each route change and follows sign-in / sign-out", async () => {
    const router = createMemoryRouter(
      [{ path: "*", element: <AnalyticsTracker /> }],
      { initialEntries: ["/dokon"] },
    );
    render(<RouterProvider router={router} />);
    await act(() => router.navigate("/ustalar?utm_source=tg"));

    const paths = analytics.trackPageview.mock.calls.map(([u]) => new URL(u as string).pathname + new URL(u as string).search);
    expect(paths).toEqual(["/dokon", "/ustalar?utm_source=tg"]);

    act(() => useAuthStore.setState({ user: { id: "u-1" } as never, isAuthenticated: true }));
    expect(analytics.identifyUser).toHaveBeenLastCalledWith("u-1");
    act(() => useAuthStore.setState({ user: null, isAuthenticated: false }));
    expect(analytics.resetUser).toHaveBeenCalled();
  });
});
