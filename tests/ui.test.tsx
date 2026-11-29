// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { SyncButton } from "@/components/dashboard/sync-button";
import { Badge, EmptyState } from "@/components/ui/primitives";

const refresh = vi.fn();

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

describe("critical frontend interactions", () => {
  afterEach(() => cleanup());

  beforeEach(() => {
    vi.clearAllMocks();
    global.fetch = vi.fn();
  });

  it("synchronizes the catalogue and refreshes server data on success", async () => {
    vi.mocked(fetch).mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ ok: true, objectCount: 10 }),
    } as Response);
    render(<SyncButton />);
    fireEvent.click(screen.getByRole("button", { name: /synchronize catalogue/i }));
    await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
    expect(fetch).toHaveBeenCalledWith("/api/sync", { method: "POST" });
  });

  it("surfaces provider errors instead of hiding them", async () => {
    vi.mocked(fetch).mockResolvedValue({
      ok: false,
      status: 502,
      json: async () => ({ ok: false, error: "Provider unavailable" }),
    } as Response);
    render(<SyncButton />);
    fireEvent.click(screen.getByRole("button", { name: /synchronize catalogue/i }));
    expect((await screen.findByRole("alert")).textContent).toContain("Provider unavailable");
    expect(refresh).not.toHaveBeenCalled();
  });

  it("renders explicit unavailable states and badges", () => {
    const { container } = render(
      <>
        <Badge tone="signal">CATALOGUE ONLINE</Badge>
        <EmptyState title="No recorded changes" description="A baseline sync has no prior catalogue." />
      </>,
    );
    expect(container.textContent).toContain("CATALOGUE ONLINE");
    expect(container.textContent).toContain("No recorded changes");
  });
});
