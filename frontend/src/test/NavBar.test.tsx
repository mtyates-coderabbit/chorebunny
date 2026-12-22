import { render, screen, within } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";
import { NavBar } from "@/components/NavBar";

const navigation = vi.hoisted(() => ({ pathname: "/" }));

vi.mock("next/navigation", () => ({
  usePathname: () => navigation.pathname,
}));

function renderAt(pathname: string) {
  navigation.pathname = pathname;
  render(<NavBar />);
  return screen.getByRole("navigation", { name: "Main" });
}

describe("NavBar", () => {
  it("links to every top-level page with an accessible label", () => {
    const nav = renderAt("/metrics");
    const links = within(nav).getAllByRole("link");
    expect(links.map((l) => l.getAttribute("href"))).toEqual(["/", "/achievements", "/metrics", "/weekly", "/tasks"]);
    ["Routines", "Achievements", "Metrics", "Weekly", "Settings"].forEach((name, i) => {
      expect(links[i]).toHaveAccessibleName(name);
    });
  });

  it.each([
    ["/achievements", "Achievements"],
    ["/metrics", "Metrics"],
    ["/weekly", "Weekly"],
    ["/tasks", "Settings"],
    ["/morning", "Routines"],
    ["/evening", "Routines"],
    ["/", "Routines"],
  ])("marks only the current page at %s", (pathname, current) => {
    const nav = renderAt(pathname);
    const marked = within(nav).getAllByRole("link").filter((l) => l.getAttribute("aria-current") === "page");
    expect(marked).toHaveLength(1);
    expect(marked[0]).toHaveAccessibleName(current);
    expect(marked[0]).toHaveClass("bg-orange-500");
  });

  it("hides decorative icons from assistive tech", () => {
    const nav = renderAt("/weekly");
    expect(within(nav).getByText("📅")).toHaveAttribute("aria-hidden", "true");
  });
});
