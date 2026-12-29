// @vitest-environment jsdom
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { HostView } from "@/features/engine/contract";
import { ApiError } from "@/features/network/client/api";
import type { PackSummary } from "@/features/network/protocol";
import { PACKS, hostFixture } from "@/features/preview/fixtures";
import { mockConnection, type MockOptions } from "@/features/preview/mock-connection";
import { HostRoute } from "./host-route";

const LINK = "https://quiz.example/display/BCDFG#key=k1";

const mocks = vi.hoisted(() => ({
  push: vi.fn(),
  connection: null as unknown,
  listPacks: vi.fn(),
  createDisplayLink: vi.fn(),
  leaveRoom: vi.fn(),
}));

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: mocks.push }) }));
vi.mock("@/features/ui/session", () => ({
  useSession: () => ({
    status: "ready",
    session: { signedIn: true, csrfToken: "csrf-token", authMode: "fixture" },
    reload: () => {},
  }),
}));
vi.mock("@/features/network/client/use-room-connection", () => ({
  useRoomConnection: () => mocks.connection,
}));
vi.mock("@/features/network/client/api", async (actual) => ({
  ...(await actual<typeof import("@/features/network/client/api")>()),
  getRoom: async () => ({ myRole: "host", hostName: "Host" }),
  listPacks: mocks.listPacks,
  createDisplayLink: mocks.createDisplayLink,
  leaveRoom: mocks.leaveRoom,
}));

function show(view: HostView, options?: MockOptions) {
  mocks.connection = mockConnection(view, options);
}

async function openRoute(view: HostView) {
  show(view);
  const result = render(<HostRoute code="BCDFG" />);
  await screen.findByRole("banner");
  await act(async () => {});
  return result;
}

const click = (name: string | RegExp, root: Pick<typeof screen, "getByRole"> = screen) =>
  act(async () => {
    fireEvent.click(root.getByRole("button", { name }));
  });

beforeEach(() => {
  vi.clearAllMocks();
  mocks.listPacks.mockResolvedValue(PACKS);
  mocks.createDisplayLink.mockResolvedValue({ url: LINK, linkNumber: 1 });
  mocks.leaveRoom.mockResolvedValue(undefined);
});

describe("closing the room", () => {
  it.each(["lobby", "results"] as const)(
    "closes from %s after a warning, then goes home",
    async (id) => {
      await openRoute(hostFixture(id));
      await click("Close room");
      const dialog = within(screen.getByRole("dialog"));
      expect(dialog.getByText(/Everyone in the room is disconnected/)).toBeVisible();
      expect(mocks.leaveRoom).not.toHaveBeenCalled();

      await click("Close room", dialog);

      expect(mocks.leaveRoom).toHaveBeenCalledWith("csrf-token", "BCDFG");
      expect(mocks.push).toHaveBeenCalledWith("/");
    },
  );

  it("isn't offered during a game", async () => {
    await openRoute(hostFixture("board"));
    expect(screen.queryByRole("button", { name: "Close room" })).toBeNull();
  });

  it("tells the host when it fails and stays put", async () => {
    mocks.leaveRoom.mockRejectedValue(new ApiError(500, "internal", "The server hiccuped."));
    await openRoute(hostFixture("lobby"));
    await click("Close room");
    await click("Close room", within(screen.getByRole("dialog")));

    expect(screen.getByText("Couldn’t close the room. The server hiccuped.")).toBeVisible();
    expect(mocks.push).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Close room" })).toBeEnabled();
  });
});

describe("the big screen link", () => {
  const link = () => screen.getByRole("textbox", { name: "Big screen link" });

  it("keeps a link made in the lobby once the game starts", async () => {
    const { rerender } = await openRoute(hostFixture("lobby"));
    await click("Open on another device");
    expect(link()).toHaveValue(LINK);

    show(hostFixture("board"), { displays: 1, displayLinkNumber: 1 });
    rerender(<HostRoute code="BCDFG" />);
    await click("Big screen");
    expect(within(screen.getByRole("dialog")).getByText("Connected")).toBeVisible();
    await click("Open on another device");

    expect(link()).toHaveValue(LINK);
    expect(mocks.createDisplayLink).toHaveBeenCalledTimes(1);

    // Replaced from another device: this one would only open a dead page.
    show(hostFixture("board"), { displays: 1, displayLinkNumber: 2 });
    rerender(<HostRoute code="BCDFG" />);
    expect(screen.queryByRole("textbox", { name: "Big screen link" })).toBeNull();
  });

  it("keeps the link when the in-game dialog closes and reopens", async () => {
    await openRoute(hostFixture("board"));
    for (let time = 0; time < 2; time++) {
      await click("Big screen off");
      await click("Open on another device");
      expect(link()).toHaveValue(LINK);
      await click("Done");
    }
    expect(mocks.createDisplayLink).toHaveBeenCalledTimes(1);
  });

  it("makes one link at a time, wherever the host asks for it", async () => {
    const { promise, resolve } = Promise.withResolvers<{ url: string; linkNumber: number }>();
    mocks.createDisplayLink.mockReturnValue(promise);
    const { rerender } = await openRoute(hostFixture("lobby"));
    await click("Open on another device");

    show(hostFixture("board"));
    rerender(<HostRoute code="BCDFG" />);
    await click("Big screen off");
    for (const name of ["Open on this device", "Open on another device"]) {
      expect(screen.getByRole("button", { name })).toHaveAttribute("aria-disabled", "true");
      await click(name);
    }

    await act(async () => resolve({ url: LINK, linkNumber: 1 }));
    await click("Open on another device");
    expect(link()).toHaveValue(LINK);
    expect(mocks.createDisplayLink).toHaveBeenCalledTimes(1);
  });

  it("never writes the link to browser storage", async () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    await openRoute(hostFixture("lobby"));
    await click("Open on another device");
    expect(link()).toHaveValue(LINK);
    expect(setItem).not.toHaveBeenCalled();
    setItem.mockRestore();
  });
});

describe("the pack list", () => {
  it("refreshes when the tab regains focus", async () => {
    await openRoute(hostFixture("lobby"));
    expect(mocks.listPacks).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("option", { name: /Renamed Pack/ })).toBeNull();

    mocks.listPacks.mockResolvedValue([
      ...PACKS,
      { ...PACKS[2], id: "new", title: "Renamed Pack" },
    ]);
    await act(async () => {
      window.dispatchEvent(new Event("focus"));
    });

    expect(mocks.listPacks).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("option", { name: /Renamed Pack/ })).toBeInTheDocument();
  });

  it("isn't put back by an older answer that comes in late", async () => {
    const [early, late] = [0, 1].map(() => Promise.withResolvers<PackSummary[]>());
    mocks.listPacks.mockReturnValueOnce(early.promise).mockReturnValueOnce(late.promise);
    await openRoute(hostFixture("lobby"));
    window.dispatchEvent(new Event("focus"));
    const renamed = PACKS.map((pack) => ({ ...pack, title: `New ${pack.title}` }));
    await act(async () => late.resolve(renamed));
    await act(async () => early.resolve(PACKS));
    expect(screen.getByRole("option", { name: /New Scarlet's/ })).toBeInTheDocument();
  });

  it("does with an older answer when the newer one fails", async () => {
    const early = Promise.withResolvers<PackSummary[]>();
    mocks.listPacks
      .mockReturnValueOnce(early.promise)
      .mockRejectedValueOnce(new ApiError(500, "internal", "The server hiccuped."));
    await openRoute(hostFixture("lobby"));
    await act(async () => void window.dispatchEvent(new Event("focus")));
    await act(async () => early.resolve(PACKS));
    expect(screen.getByRole("option", { name: /Scarlet's/ })).toBeInTheDocument();
  });
});
