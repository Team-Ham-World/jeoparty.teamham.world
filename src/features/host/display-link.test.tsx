// @vitest-environment jsdom
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BigScreen, useTvLink } from "./display-link";

const LINK = "https://quiz.example/display/BCDFG#key=k";
const NEWER = "https://quiz.example/display/BCDFG#key=k2";
const first = { url: LINK, linkNumber: 1 };
const second = { url: NEWER, linkNumber: 2 };

afterEach(() => vi.restoreAllMocks());

/** `newest` and `connected` are what the server tells every page of the host's that isn't `stale`. */
function renderPanel(connected = 0) {
  const create = vi.fn(async () => first);
  function Panel({ newest, connected, stale }: typeof server) {
    const link = useTvLink({ displayLinkNumber: newest, stale }, create);
    return <BigScreen link={link} connected={connected} />;
  }
  let server = { newest: 0, connected, stale: false };
  const { rerender } = render(<Panel {...server} />);
  const hear = (news: Partial<typeof server>) => {
    server = { ...server, ...news };
    rerender(<Panel {...server} />);
  };
  return {
    create,
    nowConnected: (count: number) => hear({ connected: count }),
    nowNewest: (linkNumber: number) => hear({ newest: linkNumber }),
    loseTouch: () => hear({ stale: true }),
    reconnect: (news: { newest: number; connected: number }) => hear({ ...news, stale: false }),
  };
}

/** What the browser hands back for window.open: a window, or null when it blocks them. */
function browserOpens(allowed = true) {
  const opened = {
    opener: window as Window | null,
    location: { replace: vi.fn() },
    close: vi.fn(),
  };
  const open = vi
    .spyOn(window, "open")
    .mockReturnValue(allowed ? (opened as unknown as Window) : null);
  return { open, opened };
}

const click = (name: string) =>
  act(async () => {
    fireEvent.click(screen.getByRole("button", { name }));
  });
const button = (name: string) => screen.getByRole("button", { name });
const isOff = (name: string) => button(name).getAttribute("aria-disabled") === "true";
const linkField = () => screen.queryByRole("textbox", { name: "Big screen link" });
const question = () => screen.queryByText("Make a new link?");

describe("the big screen on this device", () => {
  it("opens in a new window with one click", async () => {
    const { create } = renderPanel();
    const { open, opened } = browserOpens();
    await click("Open on this device");
    expect(open).toHaveBeenCalledTimes(1);
    expect(create).toHaveBeenCalledTimes(1);
    expect(opened.location.replace).toHaveBeenCalledWith(LINK);
    expect(opened.opener).toBeNull(); // the big screen can't reach back into the host's page
    expect(linkField()).toBeNull();
  });

  it("shows the link instead when the browser blocks the window", async () => {
    renderPanel();
    browserOpens(false);
    await click("Open on this device");
    expect(linkField()).toHaveValue(LINK);
    expect(screen.getByRole("link", { name: "Open on this device" })).toHaveAttribute("href", LINK);
  });

  it("closes the empty window again and says so when there is no link", async () => {
    const { create } = renderPanel();
    create.mockRejectedValue(new Error("No luck."));
    const { opened } = browserOpens();
    await click("Open on this device");
    expect(opened.close).toHaveBeenCalled();
    expect(opened.location.replace).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent("No luck.");
  });

  it("closes it too when another tab has replaced the link by then", async () => {
    const { create, nowNewest } = renderPanel();
    const { promise, resolve } = Promise.withResolvers<typeof first>();
    create.mockReturnValueOnce(promise);
    const { opened } = browserOpens();
    await click("Open on this device");
    nowNewest(2);
    await act(async () => resolve(first));
    expect(opened.close).toHaveBeenCalled();
    expect(opened.location.replace).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent("A newer link was made in another tab.");
  });

  it("closes it even when the news came only just before the answer", async () => {
    const { create, nowNewest } = renderPanel();
    const { promise, resolve } = Promise.withResolvers<typeof first>();
    create.mockReturnValueOnce(promise);
    const { opened } = browserOpens();
    await click("Open on this device");
    await act(async () => {
      nowNewest(2); // The page has heard it, but not drawn it yet.
      resolve(first);
    });
    expect(opened.close).toHaveBeenCalled();
    expect(opened.location.replace).not.toHaveBeenCalled();
  });
});

describe("the big screen on another device", () => {
  it("shows a link and a QR code to open there", async () => {
    renderPanel();
    await click("Open on another device");
    expect(linkField()).toHaveValue(LINK);
    expect(screen.getByRole("img", { name: "QR code for the big screen link" })).toBeVisible();
  });

  it("uses the link that is already there, which keeps the first screen on", async () => {
    const { create, nowConnected } = renderPanel();
    browserOpens();
    await click("Open on this device");
    nowConnected(1);
    await click("Open on another device");
    expect(question()).toBeNull();
    expect(linkField()).toHaveValue(LINK);
    expect(create).toHaveBeenCalledTimes(1);
  });
});

describe("a new big screen link", () => {
  it("is made without a question while no screen would go dark", async () => {
    const { create } = renderPanel();
    await click("Open on another device");
    create.mockResolvedValue(second);
    await click("Replace link");
    expect(question()).toBeNull();
    expect(linkField()).toHaveValue(NEWER);
  });

  // The page was reloaded, say: the screen is on, but its link isn't known here any more.
  it.each(["Open on this device", "Open on another device"])(
    "asks first when a screen is on: %s",
    async (name) => {
      const { create } = renderPanel(1);
      const { open } = browserOpens();
      await click(name);
      expect(question()).toBeVisible();
      expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();
      expect(open).not.toHaveBeenCalled();
      expect(create).not.toHaveBeenCalled();

      await click("Make a new link");
      expect(question()).toBeNull();
      expect(create).toHaveBeenCalledTimes(1);
    },
  );

  it("isn't made when the host cancels", async () => {
    const { create, nowConnected } = renderPanel();
    await click("Open on another device");
    nowConnected(1);
    await click("Replace link");
    await click("Cancel");
    expect(question()).toBeNull();
    expect(screen.getByRole("button", { name: "Replace link" })).toHaveFocus();
    expect(linkField()).toHaveValue(LINK);
    expect(create).toHaveBeenCalledTimes(1);
  });

  it("takes the one before off the page, also when it was made in another tab", async () => {
    const { create, nowNewest } = renderPanel();
    await click("Open on another device");
    nowNewest(1); // The server says so a moment after its answer.
    expect(linkField()).toHaveValue(LINK);
    nowNewest(2);
    expect(linkField()).toBeNull();
    create.mockResolvedValue({ url: NEWER, linkNumber: 3 });
    await click("Open on another device");
    expect(linkField()).toHaveValue(NEWER);
  });

  it("is known to be dead when its answer comes after the news of a newer one", async () => {
    const { create, nowNewest } = renderPanel();
    const { promise, resolve } = Promise.withResolvers<typeof first>();
    create.mockReturnValueOnce(promise);
    await click("Open on another device");
    nowNewest(2);
    await act(async () => resolve(first));
    expect(linkField()).toBeNull();
    expect(screen.getByRole("alert")).toHaveTextContent("A newer link was made in another tab.");
    expect(isOff("Open on another device")).toBe(false);
  });

  it("waits while the page is out of touch, because a screen could be on by now", async () => {
    const { create, loseTouch, reconnect } = renderPanel();
    await click("Open on another device");
    expect(isOff("Replace link")).toBe(false);
    loseTouch();
    expect(isOff("Replace link")).toBe(true);
    // Still up: this is also what happens for a moment each time the host comes back to this tab.
    expect(linkField()).toHaveValue(LINK);

    reconnect({ newest: 2, connected: 1 });
    expect(linkField()).toBeNull();
    await click("Open on another device");
    expect(question()).toBeVisible();
    loseTouch();
    create.mockClear();
    for (const name of ["Make a new link", "Open on this device", "Open on another device"]) {
      expect(isOff(name)).toBe(true);
      await click(name);
    }
    expect(create).not.toHaveBeenCalled();
  });

  it("can be confirmed with the keyboard after a moment out of touch", async () => {
    const { create, loseTouch, reconnect } = renderPanel(1);
    await click("Open on another device");
    button("Make a new link").focus();
    loseTouch();
    expect(button("Make a new link")).toBeEnabled(); // `disabled` would take the focus from it.
    reconnect({ newest: 0, connected: 1 });
    expect(button("Make a new link")).toHaveFocus();
    await click("Make a new link");
    expect(create).toHaveBeenCalledTimes(1);
  });

  it("leaves the known one up when it fails", async () => {
    const { create } = renderPanel();
    await click("Open on another device");
    create.mockRejectedValue(new Error("No luck."));
    await click("Replace link");
    expect(screen.getByRole("alert")).toHaveTextContent("No luck.");
    expect(linkField()).toHaveValue(LINK);
  });
});
