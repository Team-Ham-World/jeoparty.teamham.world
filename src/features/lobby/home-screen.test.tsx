// @vitest-environment jsdom
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PackSummary } from "@/features/network/protocol";
import { PACKS, SESSION_SIGNED_IN, SESSION_SIGNED_OUT } from "@/features/preview/fixtures";
import { SignInNotice } from "@/features/ui/page-chrome";
import { normalizeRoomCode } from "./code-field";
import { HomeScreen } from "./home-screen";

afterEach(() => window.history.replaceState(null, "", "/"));

function signedOutHome() {
  render(
    <HomeScreen
      session={SESSION_SIGNED_OUT}
      packs={null}
      onCreateGame={async () => {}}
      onJoin={() => {}}
      onSignOut={() => {}}
    />,
  );
}

describe("home", () => {
  it("normalizes typed room codes", () => {
    expect(normalizeRoomCode("bc d-fg")).toBe("BCDFG");
    expect(normalizeRoomCode("aeiou")).toBe("");
  });

  it("signed out: offers Sign in with HAM back to / and marks the dev fixture", () => {
    render(
      <HomeScreen
        session={SESSION_SIGNED_OUT}
        packs={null}
        onCreateGame={async () => {}}
        onJoin={() => {}}
        onSignOut={() => {}}
      />,
    );
    expect(screen.getByRole("link", { name: "Sign in with HAM" })).toHaveAttribute(
      "href",
      "/api/auth/login?return_to=%2F",
    );
    expect(screen.getAllByText("Dev sign-in fixture · not live HAM").length).toBeGreaterThan(0);
  });

  it("lets you correct a letter in the middle of the code", () => {
    render(
      <HomeScreen
        session={SESSION_SIGNED_IN}
        packs={PACKS}
        onCreateGame={async () => {}}
        onJoin={() => {}}
        onSignOut={() => {}}
      />,
    );
    const input = screen.getByLabelText<HTMLInputElement>("Room code");
    const blocks = [...input.nextElementSibling!.children];
    const next = () => blocks.findIndex((block) => block.classList.contains("is-next"));
    /** What a browser does when somebody types: the new text, with the cursor behind it. */
    const type = (value: string, cursor: number) => {
      input.focus();
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      set.call(input, value);
      input.setSelectionRange(cursor, cursor);
      fireEvent.input(input);
    };
    type("bcfg", 4);
    expect(next()).toBe(4);

    input.setSelectionRange(2, 2);
    fireEvent.select(input);
    expect(next()).toBe(2);

    type("BCdFG", 3);
    expect(input).toHaveValue("BCDFG");
    expect(input.selectionStart).toBe(3);
    expect(next()).toBe(3);

    type("BCaDFG", 3); // no vowels, so nothing was added
    expect(input).toHaveValue("BCDFG");
    expect(input.selectionStart).toBe(2);
  });

  it("signed in: joins with a valid code and explains a bad one", () => {
    const onJoin = vi.fn();
    render(
      <HomeScreen
        session={SESSION_SIGNED_IN}
        packs={PACKS}
        onCreateGame={async () => {}}
        onJoin={onJoin}
        onSignOut={() => {}}
      />,
    );
    const input = screen.getByLabelText("Room code");
    // A hint, not a placeholder, so the empty field never looks filled in.
    expect(input).not.toHaveAttribute("placeholder");
    expect(input).toHaveAccessibleDescription("5 letters, no vowels.");
    fireEvent.change(input, { target: { value: "bcd" } });
    fireEvent.click(screen.getByRole("button", { name: "Join" }));
    expect(onJoin).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent("5 letters");
    expect(input).toHaveAccessibleDescription(/no vowels\. Room codes are 5 letters/);
    const join = screen.getByRole("button", { name: "Join" });
    expect(join).not.toHaveClass("on-seat");
    fireEvent.change(input, { target: { value: "bcdfg" } });
    expect(join).toHaveClass("on-seat"); // lit, like the buzzer
    fireEvent.click(join);
    expect(onJoin).toHaveBeenCalledWith("BCDFG");
  });

  describe("hosting", () => {
    function hostRow(packs: PackSummary[] | null, onCreateGame = vi.fn(async () => {})) {
      render(
        <HomeScreen
          session={SESSION_SIGNED_IN}
          packs={packs}
          onCreateGame={onCreateGame}
          onJoin={() => {}}
          onSignOut={() => {}}
        />,
      );
      return onCreateGame;
    }
    const picker = () => screen.getByRole("combobox", { name: "Question pack" });
    const create = () =>
      act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Create game" }));
      });
    const unfinished = PACKS.find((pack) => pack.toGo > 0)!;

    it("creates a game with the chosen pack", async () => {
      const onCreateGame = hostRow(PACKS);
      fireEvent.change(picker(), { target: { value: PACKS[2].id } });
      expect(picker()).toHaveDisplayValue("Scarlet's Birthday Bash · 30 clues");
      await create();
      expect(onCreateGame).toHaveBeenCalledWith(PACKS[2].id);
    });

    it("starts with the own pack worked on last that is finished", async () => {
      const own = PACKS[2];
      const onCreateGame = hostRow([PACKS[0], unfinished, own, { ...own, id: "older" }]);
      expect(picker()).toHaveValue(own.id);
      expect(screen.getByRole("option", { name: "Kitchen Disasters · 12 to go" })).toBeDisabled();
      await create();
      expect(onCreateGame).toHaveBeenCalledWith(own.id);
    });

    it("starts with a built-in pack while no own one is finished", () => {
      hostRow([PACKS[0], PACKS[1], { ...unfinished, title: "" }]);
      expect(picker()).toHaveValue(PACKS[0].id);
      expect(screen.getByRole("option", { name: "Untitled pack · 12 to go" })).toBeDisabled();
    });

    it("leaves the pack to the server while the list isn't there", async () => {
      const onCreateGame = hostRow(null);
      expect(picker()).toBeDisabled();
      await create();
      expect(onCreateGame).toHaveBeenCalledWith(undefined);
    });

    it("goes straight to a new pack from here", () => {
      hostRow(PACKS);
      expect(screen.getByRole("link", { name: "Make your own pack" })).toHaveAttribute(
        "href",
        "/packs/new",
      );
    });
  });

  it("lets you take the floor: the page turns the color of the seat you press", () => {
    signedOutHome();
    const seats = screen.getAllByRole("radio");
    expect(seats).toHaveLength(6);
    const floor = screen.getByRole("region", { name: "Beat your friends to the buzzer." });
    const first = seats.findIndex((seat) => (seat as HTMLInputElement).checked);
    expect(floor).toHaveAttribute("data-seat", String(first + 1));

    const mine = (first + 2) % 6;
    fireEvent.click(seats[mine]);
    expect(seats[mine]).toBeChecked();
    expect(floor).toHaveAttribute("data-seat", String(mine + 1));
    expect(screen.getAllByText("First!")).toHaveLength(1);
  });

  it.each([
    ["denied", "Sign-in was cancelled."],
    ["expired", "That sign-in took too long. Try again."],
    ["state", "We couldn’t finish signing you in. Try again."],
  ])("explains a failed sign-in (%s) and clears it from the address", (code, message) => {
    window.history.replaceState(null, "", `/?auth_error=${code}&keep=1#top`);
    signedOutHome();
    expect(screen.getByRole("alert")).toHaveTextContent(message);
    expect(window.location.pathname + window.location.search + window.location.hash).toBe(
      "/?keep=1#top",
    );
  });

  it("shows no sign-in error without the parameter", () => {
    signedOutHome();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("explains a failed sign-in on the sign-in notice too", () => {
    window.history.replaceState(null, "", "/packs?auth_error=denied");
    render(<SignInNotice returnTo="/packs" authMode="live" title="Sign in" body="Body" />);
    expect(screen.getByRole("alert")).toHaveTextContent("Sign-in was cancelled.");
    expect(window.location.search).toBe("");
  });
});
