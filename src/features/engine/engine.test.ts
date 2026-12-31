import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  parseQuestionPackJson,
  parsePictureId,
  pictureSrc,
  type QuestionPack,
} from "@/features/content";
import { olderPack, writtenPack } from "@/test/packs";
import { engine } from "./engine";
import type { Actor, Command, RejectionCode, SettingsPatch } from "./contract";

/** Rooms from before their settings were upper limits. */
const OLDER_ROOM = "ham-quiz/game@1";

function pack(name = "sample-pack-3x3"): QuestionPack {
  const result = parseQuestionPackJson(
    readFileSync(new URL(`../content/samples/${name}.json`, import.meta.url), "utf8"),
  );
  if (!result.ok) throw new Error(JSON.stringify(result.errors));
  return result.data;
}
const host: Actor = { kind: "host" };
const system: Actor = { kind: "system" };
const alice: Actor = { kind: "player", playerId: "a" };
const bob: Actor = { kind: "player", playerId: "b" };
function game(seed = 123) {
  let s = engine.createGame({ roomCode: "HAM123", seed, now: 0 });
  const buzzCommand = (clueId: string): Extract<Command, { type: "buzz" }> => ({
    type: "buzz",
    clueId,
    openingId: s.clue?.openingId ?? 0,
    reactionMs: 0,
    falseStart: false,
    arrivalMs: 0,
    uplinkBoundMs: 150,
    maxOtherUplinkMs: 150,
  });
  const run = (command: Command, actor = host, now = s.updatedAt) => {
    const before = structuredClone(s);
    const result = engine.apply(s, actor, command, now);
    expect(s).toEqual(before);
    if (!result.ok) throw new Error(`${command.type}: ${result.rejection.code}`);
    expect(result.state.revision).toBe(s.revision + 1);
    s = result.state;
    for (const view of [
      engine.hostView(s, now),
      engine.displayView(s, now),
      ...s.players.map((p) => engine.playerView(s, p.id, now)),
    ]) {
      for (const shown of [view?.clue, view?.final]) {
        if (shown?.prompt === null) expect(shown.picture).toBeNull();
      }
    }
    expect(
      engine.restore(JSON.parse(JSON.stringify(s))),
      `restore after ${command.type}`,
    ).not.toBeNull();
    return s;
  };
  const reject = (command: Command, code: RejectionCode, actor = host, now = s.updatedAt) => {
    const before = structuredClone(s);
    const result = engine.apply(s, actor, command, now);
    expect(result).toEqual({ ok: false, rejection: { code, message: expect.any(String) } });
    expect(s).toEqual(before);
  };
  const lobby = (p = pack(), patch: SettingsPatch = {}) => {
    run({ type: "setPack", pack: p });
    for (const [playerId, name] of [
      ["a", "Alice"],
      ["b", "Bob"],
    ])
      run({ type: "addPlayer", playerId, name }, system);
    run({ type: "updateSettings", patch: { fairBuzzing: false, ...patch } });
  };
  const start = (p = pack(), patch: SettingsPatch = {}) => {
    lobby(p, patch);
    run({ type: "startGame" });
    run({ type: "continue" });
  };
  const cells = () => engine.hostView(s, 100).board!.categories.flatMap((c) => c.cells);
  const select = (wager = false) => {
    const cell = cells().find((c) => c.wager === wager && c.state === "available")!;
    run({ type: "selectClue", clueId: cell.clueId });
    return cell.clueId;
  };
  const judge = (correct = true) =>
    run({ type: "judge", clueId: s.clue!.clueId, attemptId: s.clue!.attempts.at(-1)!.id, correct });
  const finishClue = () => {
    const clueId = s.clue!.clueId;
    if (s.clue!.stage === "wager") run({ type: "endAttempts", clueId });
    if (s.clue!.stage !== "revealed") run({ type: "reveal", clueId });
    run({ type: "returnToBoard", clueId });
  };
  return {
    get s() {
      return s;
    },
    buzzCommand,
    run,
    reject,
    lobby,
    start,
    cells,
    select,
    judge,
    finishClue,
  };
}

describe("lobby, settings and permissions", () => {
  it("creates a JSON state with safe empty views and blockers", () => {
    const g = game();
    expect(g.s.revision).toBe(0);
    expect(engine.nextDeadline(g.s)).toBeNull();
    expect(engine.hostView(g.s, 42)).toMatchObject({
      serverNow: 42,
      board: null,
      startBlockers: ["Choose a pack.", "At least two players must join."],
      allowedCommands: ["setPack"],
    });
    expect(engine.playerView(g.s, "absent", 42)).toBeNull();
    expect(engine.restore(JSON.parse(JSON.stringify(g.s)))).not.toBeNull();
    g.reject({ type: "startGame" }, "noPack");
    g.reject({ type: "updateSettings", patch: {} }, "noPack");
    g.reject({ type: "resume" }, "notPaused");
    g.reject({ type: "endGame" }, "wrongPhase");
    g.reject({ type: "adjustScore", playerId: "a", delta: 1, reason: "x" }, "wrongPhase");
  });
  it("keeps the host's settings, whatever the size of the pack", () => {
    const g = game();
    const settings = {
      rounds: 2,
      categoriesPerRound: 6,
      wagerClues: [1, 2],
      finalRound: true,
      fairBuzzing: false,
      falseStartLockout: true,
      timers: { enabled: true, buzzWindowMs: 10000, answerWindowMs: 10000, finalAnswerMs: 45000 },
    };
    g.lobby();
    expect(g.s.settings).toEqual(settings);
    const own: SettingsPatch = { finalRound: false, categoriesPerRound: 5, wagerClues: [3, 0] };
    g.run({ type: "updateSettings", patch: own });
    for (const p of [writtenPack([1, 1]), writtenPack([4, 5], [6, 3]), olderPack(8)]) {
      g.run({ type: "setPack", pack: p });
      expect(g.s.settings).toEqual({ ...settings, ...own });
    }
  });
  it("tells the host how big each round of the pack is", () => {
    const g = game();
    const size = (categories: number, cluesPerCategory: number) => ({
      categories,
      cluesPerCategory,
    });
    g.lobby(writtenPack([5, 4], [6, 5]), { rounds: 1, categoriesPerRound: 2 });
    expect(engine.hostView(g.s, 0).pack).toEqual({
      id: "pack-1",
      title: "Test pack",
      rounds: [size(5, 4), size(6, 5)],
    });
    g.run({ type: "setPack", pack: olderPack(8) });
    expect(engine.hostView(g.s, 0).pack!.rounds).toEqual([size(6, 5), size(2, 5)]);
    for (const view of [engine.displayView(g.s, 0), engine.playerView(g.s, "a", 0)!])
      expect(view.pack).toEqual({ id: "pack-1", title: "Test pack" });
  });
  it.each<SettingsPatch>([
    { rounds: 3 as 2 }, // Whatever the types say, this comes from a client.
    { categoriesPerRound: 0 },
    { categoriesPerRound: 7 },
    { categoriesPerRound: 1.5 },
    { wagerClues: [-1, 0] },
    { wagerClues: [4, 0] },
    { wagerClues: [0, 1.5] },
    { wagerClues: [null, 4] },
    { timers: { buzzWindowMs: 2999 } },
    { timers: { buzzWindowMs: 60001 } },
    { timers: { answerWindowMs: 2999 } },
    { timers: { answerWindowMs: 60001 } },
    { timers: { finalAnswerMs: 9999 } },
    { timers: { finalAnswerMs: 180001 } },
  ])("rejects invalid settings %j without mutation", (patch) => {
    const g = game();
    g.lobby();
    g.reject({ type: "updateSettings", patch }, "invalidSettings");
  });
  it("changes the wager clues of one round and leaves the other's", () => {
    const g = game();
    g.lobby();
    g.run({ type: "updateSettings", patch: { wagerClues: [null, 3] } });
    expect(g.s.settings.wagerClues).toEqual([1, 3]);
    g.run({ type: "updateSettings", patch: { wagerClues: [0, null] } });
    expect(g.s.settings.wagerClues).toEqual([0, 3]);
  });
  it("accepts the settings at their bounds", () => {
    const g = game();
    g.lobby();
    for (const patch of [
      {
        rounds: 1,
        categoriesPerRound: 1,
        wagerClues: [0, 0],
        timers: { buzzWindowMs: 3000, answerWindowMs: 3000, finalAnswerMs: 10000 },
      },
      {
        rounds: 2,
        categoriesPerRound: 6,
        wagerClues: [3, 3],
        timers: { buzzWindowMs: 60000, answerWindowMs: 60000, finalAnswerMs: 180000 },
      },
    ] satisfies SettingsPatch[]) {
      g.run({ type: "updateSettings", patch });
      expect(g.s.settings).toMatchObject(patch);
    }
  });
  it("validates names, duplicates, seats, renames, lobby removals and presence", () => {
    const g = game();
    for (const name of ["", " ", "x".repeat(33)])
      g.reject({ type: "addPlayer", playerId: "a", name }, "invalidName", system);
    g.run({ type: "addPlayer", playerId: "a", name: " Alice " }, system);
    g.run({ type: "renamePlayer", playerId: "a", name: "Ali" }, system);
    g.reject({ type: "renamePlayer", playerId: "a", name: "" }, "invalidName", system);
    g.reject({ type: "renamePlayer", playerId: "missing", name: "X" }, "unknownPlayer", system);
    g.reject({ type: "removePlayer", playerId: "missing" }, "unknownPlayer");
    g.reject({ type: "removeMember", playerId: "missing" }, "unknownPlayer", system);
    g.reject({ type: "addPlayer", playerId: "a", name: "A" }, "alreadyJoined", system);
    for (let i = 0; i < 5; i++)
      g.run({ type: "addPlayer", playerId: `p${i}`, name: `P${i}` }, system);
    g.reject({ type: "addPlayer", playerId: "extra", name: "Extra" }, "gameFull", system);
    g.run(
      { type: "setPresence", target: { role: "player", playerId: "a" }, connected: false },
      system,
    );
    expect(g.s.players[0]).toMatchObject({ name: "Ali", connected: false });
    g.reject(
      { type: "setPresence", target: { role: "player", playerId: "missing" }, connected: false },
      "unknownPlayer",
      system,
    );
    g.run({ type: "removePlayer", playerId: "a" });
    g.run({ type: "removeMember", playerId: "p0" }, system);
    expect(g.s.players).toHaveLength(4);
  });
  it("needs two players; protects host, player and system command boundaries", () => {
    const g = game();
    g.run({ type: "setPack", pack: pack() });
    g.reject({ type: "startGame" }, "notEnoughPlayers");
    g.run({ type: "addPlayer", playerId: "a", name: "A" }, system);
    g.reject({ type: "startGame" }, "notEnoughPlayers");
    g.reject({ type: "startGame" }, "forbidden", alice);
    g.reject({ type: "startGame" }, "forbidden", system);
    g.reject({ type: "addPlayer", playerId: "b", name: "B" }, "forbidden");
    g.reject(g.buzzCommand("x"), "forbidden");
    g.reject(g.buzzCommand("x"), "unknownPlayer", bob);
    g.reject({ type: "submitFinalWager", amount: 0 }, "forbidden");
    const invalid = { ...pack(), schemaVersion: "2.0.0" };
    // Deliberately bypass the compile-time command boundary to test bad external data.
    const result = engine.apply(
      g.s,
      host,
      { type: "setPack", pack: invalid } as unknown as Command,
      100,
    );
    expect(result).toMatchObject({ ok: false, rejection: { code: "invalidSettings" } });
  });
});

describe("boards, control, ordinary clues and wagers", () => {
  it("is deterministic, uses pack tiers and protects the running pack from edits", () => {
    const a = game(17);
    const b = game(17);
    const p = pack("ham-starter-pack");
    a.start(p);
    b.start(p);
    expect(a.s).toEqual(b.s);
    expect(
      a.s.boards.map(
        (board) => board.categories.flatMap((c) => c.cells).filter((c) => c.wager).length,
      ),
    ).toEqual([1, 2]);
    for (const board of a.s.boards) {
      for (const c of board.categories) {
        expect(c.cells.map((cell) => cell.value)).toEqual(
          board.roundIndex ? [200, 400, 600, 800, 1000] : [100, 200, 300, 400, 500],
        );
        expect(c.cells[0].wager).toBe(false);
      }
    }
    p.categories[0].clues[0].answer = "Mutated saved pack";
    expect(a.s.pack!.categories[0].clues[0].answer).not.toBe("Mutated saved pack");
    const outcomes = new Set(
      Array.from({ length: 10 }, (_, seed) => {
        const g = game(seed);
        g.start();
        return JSON.stringify([g.s.controllerId, g.s.boards]);
      }),
    );
    expect(outcomes.size).toBeGreaterThan(1);
  });
  it("sorts clues by tier with stable ties and doubles the default when no other round exists", () => {
    const p = writtenPack([1, 3], [1, 3]);
    p.categories[0].clues.reverse();
    p.categories[0].clues[1].tier = p.categories[0].clues[2].tier;
    const g = game();
    g.start(p, { wagerClues: [3, 3] });
    expect(g.s.boards[0].categories[0].cells.map((c) => c.clueId)).toEqual([
      p.categories[0].clues[1].id,
      p.categories[0].clues[2].id,
      p.categories[0].clues[0].id,
    ]);
    expect(g.s.boards[0].categories[0].cells.every((c) => c.wager)).toBe(true);
    expect(g.s.boards[1].categories[0].cells.map((c) => c.value)).toEqual([400, 800, 1200]);
  });
  describe("the size of the boards", () => {
    /** Each board's categories by number, and its rows. */
    function boards(p: QuestionPack, patch: SettingsPatch = {}) {
      const g = game();
      g.start(p, patch);
      return g.s.boards.map(({ categories }) => ({
        topics: categories.map(({ id }) => Number(id.replace("category-", ""))),
        rows: [...new Set(categories.map(({ cells }) => cells.length))],
      }));
    }

    it("is the size of each round in the pack", () => {
      expect(boards(writtenPack([5, 4], [6, 5]))).toEqual([
        { topics: [1, 2, 3, 4, 5], rows: [4] },
        { topics: [6, 7, 8, 9, 10, 11], rows: [5] },
      ]);
      expect(boards(writtenPack([1, 1]))).toEqual([{ topics: [1], rows: [1] }]);
      expect(boards(writtenPack([2, 5], [1, 2]))).toEqual([
        { topics: [1, 2], rows: [5] },
        { topics: [3], rows: [2] },
      ]);
    });
    it("stops at the host's limits, in each round for itself", () => {
      const p = writtenPack([2, 4], [6, 5]);
      expect(boards(p, { categoriesPerRound: 4 })).toEqual([
        { topics: [1, 2], rows: [4] },
        { topics: [3, 4, 5, 6], rows: [5] },
      ]);
      expect(boards(p, { categoriesPerRound: 1 })).toEqual([
        { topics: [1], rows: [4] },
        { topics: [3], rows: [5] },
      ]);
      expect(boards(p, { rounds: 1 })).toEqual([{ topics: [1, 2], rows: [4] }]);
    });
    it("has six categories in the first round of an older pack, and the rest in the second", () => {
      expect(boards(olderPack(3))).toEqual([{ topics: [1, 2, 3], rows: [5] }]);
      expect(boards(olderPack(8))).toEqual([
        { topics: [1, 2, 3, 4, 5, 6], rows: [5] },
        { topics: [7, 8], rows: [5] },
      ]);
    });
    it("never has more wager clues than clues", () => {
      const g = game();
      g.start(writtenPack([1, 2], [2, 1]), { wagerClues: [3, 1] });
      expect(
        g.s.boards.map(({ categories }) =>
          categories.flatMap(({ cells }) => cells.map(({ wager }) => wager)),
        ),
      ).toEqual([[true, true], expect.arrayContaining([true, false])]);
    });
    it("counts only the rounds that are played", () => {
      const total = (p: QuestionPack, patch: SettingsPatch = {}) => {
        const g = game();
        g.start(p, patch);
        return engine.displayView(g.s, 0).round!.total;
      };
      expect(total(writtenPack(2))).toBe(1);
      expect(total(writtenPack(2, 1))).toBe(2);
      expect(total(writtenPack(2, 1), { rounds: 1 })).toBe(1);
    });
  });
  it("runs reading, buzzing, incorrect lockout, reopening, correct control and completion", () => {
    const g = game();
    g.start();
    const original = g.s.controllerId;
    const id = g.select();
    g.reject(g.buzzCommand(id), "buzzersClosed", alice);
    g.reject({ type: "reveal", clueId: "old" }, "staleClue");
    g.run({ type: "openBuzzers", clueId: id, leadMs: 0 });
    g.reject(g.buzzCommand("old"), "staleClue", alice);
    g.run(g.buzzCommand(id), alice);
    g.reject(g.buzzCommand(id), "buzzersClosed", bob);
    g.reject({ type: "judge", clueId: id, attemptId: "old", correct: true }, "staleAttempt");
    g.reject({ type: "endAttempts", clueId: id }, "mustJudgeFirst");
    g.reject({ type: "reveal", clueId: id }, "mustJudgeFirst");
    g.judge(false);
    expect(g.s.players[0].score).toBe(-g.s.clue!.value);
    expect(g.s.controllerId).toBe(original);
    g.run({ type: "openBuzzers", clueId: id, leadMs: 0 });
    g.reject(g.buzzCommand(id), "alreadyAttempted", alice);
    g.run(g.buzzCommand(id), bob);
    g.judge();
    expect(g.s.controllerId).toBe("b");
    expect(g.s.players[1].score).toBe(g.s.clue!.value);
    g.reject({ type: "openBuzzers", clueId: id, leadMs: 0 }, "wrongPhase");
    g.finishClue();
    g.reject({ type: "selectClue", clueId: id }, "clueCompleted");
    g.reject({ type: "selectClue", clueId: "missing" }, "unknownClue");
    expect(g.s.scoreLog.map((e) => e.kind)).toEqual(["clue", "clue"]);
  });
  it("reveals the answer in the same step as a right one, but leaves a miss to the host", () => {
    const g = game();
    g.start();
    const publicAnswers = () => [
      engine.displayView(g.s, 100).clue!.answer,
      engine.playerView(g.s, "a", 100)!.clue!.answer,
      engine.playerView(g.s, "b", 100)!.clue!.answer,
    ];
    const id = g.select();
    const { answer } = g.s.clue!;
    g.run({ type: "openBuzzers", clueId: id, leadMs: 0 });
    g.run(g.buzzCommand(id), alice);
    g.judge(false);
    expect(g.s.clue!.stage).toBe("closed");
    expect(publicAnswers()).toEqual([null, null, null]);

    g.run({ type: "openBuzzers", clueId: id, leadMs: 0 });
    g.run(g.buzzCommand(id), bob);
    const attemptId = g.s.clue!.attempts[1].id;
    const judge = { type: "judge", clueId: id, attemptId, correct: true } as const;
    const result = engine.apply(g.s, host, judge, g.s.updatedAt);
    // One event: a second one would hide the verdict from screens, which only see the last.
    expect(result).toMatchObject({
      ok: true,
      events: [{ kind: "judged", playerId: "b", correct: true }],
    });
    g.run(judge);
    expect(g.s.clue!.stage).toBe("revealed");
    expect(publicAnswers()).toEqual([answer, answer, answer]);
    expect(engine.hostView(g.s, 100).allowedCommands).toContain("returnToBoard");
    g.reject({ type: "reveal", clueId: id }, "wrongPhase");
    g.reject({ type: "endAttempts", clueId: id }, "wrongPhase");
  });
  it("exhausts eligible players and can end attempts or reveal without a buzz", () => {
    const g = game();
    g.start();
    const id = g.select();
    for (const actor of [alice, bob]) {
      g.run({ type: "openBuzzers", clueId: id, leadMs: 0 });
      g.run(g.buzzCommand(id), actor);
      g.judge(false);
    }
    g.reject({ type: "openBuzzers", clueId: id, leadMs: 0 }, "noEligiblePlayers");
    g.finishClue();
    const next = g.select();
    g.run({ type: "endAttempts", clueId: next });
    g.reject({ type: "openBuzzers", clueId: next, leadMs: 0 }, "wrongPhase");
    g.finishClue();
  });
  it("limits wagers to the controller, handles negative scores, judging and cancel", () => {
    const g = game();
    g.start();
    const controller = g.s.controllerId!;
    g.run({ type: "adjustScore", playerId: controller, delta: -100, reason: "Correction" });
    const id = g.select(true);
    const bounds = engine.hostView(g.s, 100).wagerBounds!;
    expect(bounds).toEqual({ min: 5, max: 600 });
    g.reject({ type: "submitWager", clueId: id, amount: 5 }, "notController", {
      kind: "player",
      playerId: controller === "a" ? "b" : "a",
    });
    for (const amount of [4, 601, 5.5, NaN])
      g.reject({ type: "submitWager", clueId: id, amount }, "invalidWager");
    g.run(
      { type: "submitWager", clueId: id, amount: 600 },
      { kind: "player", playerId: controller },
    );
    expect(g.s.clue!.attempts).toHaveLength(1);
    g.judge(false);
    expect(g.s.players.find((p) => p.id === controller)!.score).toBe(-700);
    expect(g.s.controllerId).toBe(controller);
    expect(g.s.clue!.stage).toBe("closed");
    expect(engine.displayView(g.s, 100).clue!.answer).toBeNull();
    g.finishClue();
    const p = pack();
    const h = game();
    h.start(p, { wagerClues: [2, 0] });
    const cancel = h.select(true);
    h.run({ type: "endAttempts", clueId: cancel });
    h.finishClue();
    expect(h.s.scoreLog).toHaveLength(0);
    const another = h.select(true);
    h.run({ type: "submitWager", clueId: another, amount: 5 });
    h.judge(true);
    expect(h.s.clue!.stage).toBe("revealed");
    expect(engine.displayView(h.s, 100).clue!.answer).toBe(h.s.clue!.answer);
    h.finishClue();
    expect(h.s.players.some((p) => p.score === 5)).toBe(true);
  });
});

function toFinal(g: ReturnType<typeof game>, p = pack(), scores: [number, number] = [1000, 1000]) {
  g.start(p, { wagerClues: [0, 0] });
  for (const [i, playerId] of ["a", "b"].entries())
    if (scores[i])
      g.run({ type: "adjustScore", playerId, delta: scores[i], reason: "Setup scores" });
  while (g.s.phase === "board" || g.s.phase === "roundIntro") {
    if (g.s.phase === "roundIntro") g.run({ type: "continue" });
    g.select();
    g.finishClue();
  }
}

describe("final round, results and complete games", () => {
  it.each(["sample-pack-3x3", "ham-starter-pack"])(
    "completes %s including every clue, rounds and final",
    (name) => {
      const g = game();
      const p = pack(name);
      toFinal(g, p, [500, 1500]);
      expect(g.s.phase).toBe("final");
      expect(
        g.s.boards
          .flatMap((b) => b.categories.flatMap((c) => c.cells))
          .filter((c) => c.state === "completed"),
      ).toHaveLength(name === "ham-starter-pack" ? 60 : 9);
      expect(g.s.final!.eligiblePlayerIds).toEqual(["a", "b"]);
      g.run({ type: "submitFinalWager", amount: 500 }, alice);
      g.run({ type: "submitFinalWager", amount: 500 }, bob);
      g.run({ type: "showFinalClue" });
      g.run({ type: "submitFinalAnswer", text: "Alice final response" }, alice);
      g.run({ type: "submitFinalAnswer", text: "Bob final response" }, bob);
      g.run({ type: "lockFinalAnswers" });
      expect(g.s.final!.responses.map((r) => r.playerId)).toEqual(["a", "b"]);
      g.reject({ type: "judgeFinal", playerId: "a", correct: true }, "outOfOrder");
      g.reject({ type: "revealFinalResponse", playerId: "b" }, "outOfOrder");
      g.run({ type: "revealFinalResponse", playerId: "a" });
      g.reject({ type: "revealFinalResponse", playerId: "a" }, "outOfOrder");
      g.run({ type: "judgeFinal", playerId: "a", correct: true });
      g.run({ type: "revealFinalResponse", playerId: "b" });
      g.run({ type: "judgeFinal", playerId: "b", correct: false });
      expect(g.s.final!.stage).toBe("done");
      expect(engine.displayView(g.s, 100).final!.answer).toBe(g.s.final!.answer);
      g.run({ type: "finishGame" });
      expect(engine.displayView(g.s, 100).results).toEqual({
        standings: [
          { playerId: "a", name: "Alice", score: 1000, rank: 1 },
          { playerId: "b", name: "Bob", score: 1000, rank: 1 },
        ],
        winnerIds: ["a", "b"],
      });
      expect(g.s.scoreLog.filter((e) => e.kind === "final")).toHaveLength(2);
      expect(engine.restore(JSON.parse(JSON.stringify(g.s)))).not.toBeNull();
    },
  );
  it("later rounds start with the lowest score and earliest join wins ties", () => {
    for (const delta of [0, -5]) {
      const g = game();
      g.start(pack("ham-starter-pack"), { wagerClues: [0, 0] });
      if (delta) g.run({ type: "adjustScore", playerId: "b", delta, reason: "Correction" });
      while (g.s.phase === "board") {
        g.select();
        g.finishClue();
      }
      expect(g.s.phase).toBe("roundIntro");
      expect(g.s.controllerId).toBe(delta ? "b" : "a");
    }
  });
  it("uses the first unused category final clue, with deterministic fallback when all are used", () => {
    const g = game();
    const p = pack();
    g.start(p, { categoriesPerRound: 1, wagerClues: [0, 0] });
    g.run({ type: "adjustScore", playerId: "a", delta: 10, reason: "Correction" });
    while (g.s.phase === "board") {
      g.select();
      g.finishClue();
    }
    expect(g.s.final!.prompt).toBe(p.categories[1].finalClue!.prompt);
    const a = game(888);
    const b = game(888);
    toFinal(a);
    toFinal(b);
    expect(a.s.final).toEqual(b.s.final);
  });
  it("finds the final clue wherever the pack has one", () => {
    const withFinalOnly = (index: number) => {
      const p = pack();
      p.categories.forEach((category, i) => {
        if (i !== index) delete category.finalClue;
      });
      return p;
    };
    // Every category is on the board, and only the second one has a final clue.
    for (const seed of [1, 2, 3]) {
      const g = game(seed);
      const p = withFinalOnly(1);
      toFinal(g, p);
      expect(g.s.final).toMatchObject({
        categoryTitle: p.categories[1].title,
        prompt: p.categories[1].finalClue!.prompt,
      });
    }
    // One category on the board: the first unused one has none, so the next one's is used.
    const g = game();
    const p = withFinalOnly(2);
    g.start(p, { categoriesPerRound: 1, wagerClues: [0, 0] });
    g.run({ type: "adjustScore", playerId: "a", delta: 10, reason: "Correction" });
    while (g.s.phase === "board") {
      g.select();
      g.finishClue();
    }
    expect(g.s.final!.prompt).toBe(p.categories[2].finalClue!.prompt);
  });
  it("prefers a final clue from a category that isn't played, also from the other round", () => {
    const withFinals = (...topics: number[]) => {
      const p = writtenPack([2, 1], [2, 1]);
      const [{ finalClue }] = p.categories;
      delete p.categories[0].finalClue;
      for (const topic of topics)
        p.categories[topic - 1].finalClue = { ...finalClue!, id: `f${topic}` };
      return p;
    };
    const played = (p: QuestionPack, patch: SettingsPatch) => {
      const g = game();
      g.start(p, { wagerClues: [0, 0], ...patch });
      g.run({ type: "adjustScore", playerId: "a", delta: 10, reason: "Correction" });
      while (g.s.phase !== "final") {
        if (g.s.phase === "roundIntro") g.run({ type: "continue" });
        g.select();
        g.finishClue();
      }
      return g.s.final!.categoryTitle;
    };
    // Topics 1 and 3 are on the boards, so 2 comes before them and before 4.
    expect(played(withFinals(1, 2, 3, 4), { categoriesPerRound: 1 })).toBe("Topic 2");
    expect(played(withFinals(1, 3, 4), { categoriesPerRound: 1 })).toBe("Topic 4");
    expect(played(withFinals(3), { categoriesPerRound: 1 })).toBe("Topic 3");
    expect(played(withFinals(1, 3), { rounds: 1 })).toBe("Topic 3");
  });
  it("only starts with a finished pack", () => {
    const g = game();
    const p = pack();
    p.categories[1].clues[2].answer = "";
    g.reject({ type: "setPack", pack: p }, "invalidSettings");
  });
  it("eligibility is fixed; submissions are editable; locks use zero and empty defaults; tied scores reveal later join first", () => {
    const g = game();
    toFinal(g);
    g.run({ type: "addPlayer", playerId: "wait", name: "Waiting" }, system);
    g.reject({ type: "submitFinalWager", amount: 0 }, "unknownPlayer", {
      kind: "player",
      playerId: "wait",
    });
    for (const amount of [-1, 1001, 1.5])
      g.reject({ type: "submitFinalWager", amount }, "invalidWager", alice);
    g.run({ type: "submitFinalWager", amount: 333 }, alice);
    g.run({ type: "submitFinalWager", amount: 222 }, alice);
    g.run({
      type: "adjustScore",
      playerId: "a",
      delta: -2000,
      reason: "Correction after eligibility",
    });
    expect(engine.playerView(g.s, "a", 100)!.can.finalWager).toEqual({ min: 0, max: 1000 });
    g.run({ type: "showFinalClue" });
    g.reject({ type: "submitFinalWager", amount: 0 }, "submissionsLocked", alice);
    g.reject({ type: "submitFinalAnswer", text: "x".repeat(201) }, "forbidden", alice);
    g.run({ type: "submitFinalAnswer", text: "x".repeat(200) }, alice);
    g.run({ type: "submitFinalAnswer", text: "Edited" }, alice);
    g.run({ type: "lockFinalAnswers" });
    g.reject({ type: "submitFinalAnswer", text: "Late" }, "submissionsLocked", alice);
    expect(g.s.final!.responses.map((r) => [r.playerId, r.wager, r.answer])).toEqual([
      ["b", 0, ""],
      ["a", 222, "Edited"],
    ]);
    g.run({ type: "revealFinalResponse", playerId: "b" });
    g.run({ type: "judgeFinal", playerId: "b", correct: false });
    g.run({ type: "revealFinalResponse", playerId: "a" });
    g.run({ type: "judgeFinal", playerId: "a", correct: true });
  });
  it("excludes non-positive scores and skips final when no one is eligible or it is disabled", () => {
    const g = game();
    toFinal(g, pack(), [100, -1]);
    expect(g.s.final!.eligiblePlayerIds).toEqual(["a"]);
    g.reject({ type: "submitFinalWager", amount: 0 }, "notEligible", bob);
    const h = game();
    toFinal(h, pack(), [0, -1]);
    expect(h.s.phase).toBe("results");
    const k = game();
    k.start(pack(), { finalRound: false, wagerClues: [0, 0] });
    k.run({ type: "adjustScore", playerId: "a", delta: 10, reason: "Correction" });
    while (k.s.phase === "board") {
      k.select();
      k.finishClue();
    }
    expect(k.s.phase).toBe("results");
  });
  it("uses shared competition ranks and permits zero or negative shared winners and results corrections", () => {
    const g = game();
    g.start();
    g.run({ type: "endGame" });
    expect(engine.displayView(g.s, 100).results!.winnerIds).toEqual(["a", "b"]);
    for (const playerId of ["a", "b"])
      g.run({ type: "adjustScore", playerId, delta: -100, reason: "Correction" });
    expect(engine.displayView(g.s, 100).results!.winnerIds).toEqual(["a", "b"]);
    g.run({ type: "playAgain" });
    g.run({ type: "addPlayer", playerId: "c", name: "C" }, system);
    g.run({ type: "startGame" });
    g.run({ type: "adjustScore", playerId: "a", delta: 10, reason: "Correction" });
    g.run({ type: "adjustScore", playerId: "b", delta: 10, reason: "Correction" });
    g.run({ type: "endGame" });
    expect(engine.displayView(g.s, 100).results!.standings.map((p) => p.rank)).toEqual([1, 1, 3]);
  });
  it("accepts waiting accounts, removes waiting members, and promotes only available seats on play again", () => {
    const g = game();
    g.start();
    for (let i = 0; i < 6; i++)
      g.run({ type: "addPlayer", playerId: `w${i}`, name: `Wait ${i}` }, system);
    g.run({ type: "renamePlayer", playerId: "w0", name: "New name" }, system);
    g.run(
      { type: "setPresence", target: { role: "player", playerId: "w0" }, connected: false },
      system,
    );
    const v = engine.playerView(g.s, "w0", 100)!;
    expect(v.me).toMatchObject({ name: "New name", status: "waiting" });
    expect(v.can).toEqual({ buzz: false, wager: null, finalWager: null, finalAnswer: false });
    g.run({ type: "removeMember", playerId: "w5" }, system);
    expect(engine.playerView(g.s, "w5", 100)).toBeNull();
    g.run({ type: "adjustScore", playerId: "a", delta: 99, reason: "Correction" });
    g.run({ type: "endGame" });
    g.run({ type: "playAgain" });
    expect(g.s.players).toHaveLength(6);
    expect(g.s.players.every((p) => p.score === 0)).toBe(true);
    expect(g.s.waitingPlayers.map((p) => p.id)).toEqual(["w4"]);
    expect(g.s.scoreLog).toEqual([]);
    expect(g.s.boards).toEqual([]);
    expect(engine.restore(JSON.parse(JSON.stringify(g.s)))).not.toBeNull();
  });
});

describe("timers, pause, presence and recovery", () => {
  it("starts buzz and answer timers, rejects stale or early expiry and leaves timeout judging to the host", () => {
    const g = game();
    g.start();
    const id = g.select();
    expect(engine.nextDeadline(g.s)).toBeNull();
    g.run({ type: "openBuzzers", clueId: id, leadMs: 0 }, host, 1000);
    const buzz = engine.nextDeadline(g.s)!;
    expect(buzz.at).toBe(11000);
    expect(engine.displayView(g.s, 2000).timer!.remainingMs).toBe(9000);
    g.reject({ type: "timerExpired", timerId: buzz.timerId }, "staleTimer", system, 10999);
    g.run({ type: "timerExpired", timerId: buzz.timerId }, system, 11000);
    expect(g.s.clue!.stage).toBe("closed");
    g.reject({ type: "timerExpired", timerId: buzz.timerId }, "staleTimer", system, 12000);
    g.run({ type: "openBuzzers", clueId: id, leadMs: 0 }, host, 12000);
    g.run(g.buzzCommand(id), alice, 13000);
    const answer = engine.nextDeadline(g.s)!;
    expect(answer.at).toBe(23000);
    g.reject({ type: "timerExpired", timerId: buzz.timerId }, "staleTimer", system, 23000);
    g.run({ type: "timerExpired", timerId: answer.timerId }, system, 23000);
    expect(g.s.clue!.attempts[0].timedOut).toBe(true);
    expect(g.s.clue!.stage).toBe("answering");
    g.judge(false);
    expect(engine.nextDeadline(g.s)).toBeNull();
  });
  it("freezes timers, rotates timer ids on resume, allows maintenance and corrections during pause", () => {
    const g = game();
    g.start();
    const id = g.select();
    g.run({ type: "openBuzzers", clueId: id, leadMs: 0 }, host, 1000);
    const old = engine.nextDeadline(g.s)!;
    const oldBuzz = g.buzzCommand(id);
    g.run({ type: "pause" }, host, 4000);
    expect(engine.nextDeadline(g.s)).toBeNull();
    expect(engine.displayView(g.s, 50000).timer).toMatchObject({ endsAt: null, remainingMs: 7000 });
    g.reject({ type: "openBuzzers", clueId: id, leadMs: 0 }, "paused");
    g.reject({ type: "timerExpired", timerId: old.timerId }, "paused", system);
    expect(engine.playerView(g.s, "a", 100)!.can.buzz).toBe(false);
    g.run(
      { type: "setPresence", target: { role: "player", playerId: "a" }, connected: false },
      system,
      5000,
    );
    g.run({ type: "renamePlayer", playerId: "a", name: "New Alice" }, system, 5000);
    g.run({ type: "adjustScore", playerId: "a", delta: 5, reason: "Manual" }, host, 5000);
    g.run({ type: "resume" }, host, 50000);
    g.reject(oldBuzz, "staleOpening", bob);
    expect(engine.nextDeadline(g.s)!.at).toBe(57000);
    expect(engine.nextDeadline(g.s)!.timerId).not.toBe(old.timerId);
    g.reject({ type: "timerExpired", timerId: old.timerId }, "staleTimer", system, 60000);
    g.run({ type: "pause" });
    g.run({ type: "endGame" });
    expect(g.s.phase).toBe("results");
    expect(g.s.paused).toBeNull();
  });
  it("auto-pauses on host loss and never auto-resumes on reconnect; preserves progress when players leave", () => {
    const g = game();
    g.start();
    const id = g.select();
    g.run({ type: "openBuzzers", clueId: id, leadMs: 0 });
    g.run(g.buzzCommand(id), alice);
    g.run({ type: "removeMember", playerId: "a" }, system);
    expect(g.s.players[0].connected).toBe(false);
    g.run({ type: "setPresence", target: { role: "host" }, connected: false }, system, 2000);
    expect(g.s.paused!.reason).toBe("hostOffline");
    g.run({ type: "setPresence", target: { role: "host" }, connected: true }, system, 3000);
    expect(g.s.paused!.reason).toBe("hostOffline");
    g.run({ type: "resume" }, host, 4000);
    g.judge(false);
    const h = game();
    h.run({ type: "setPresence", target: { role: "host" }, connected: false }, system);
    expect(h.s.paused).toBeNull();
  });
  it("disables every timer when configured and enables the wager and final timers at the right stages", () => {
    const g = game();
    g.start(pack(), { timers: { enabled: false } });
    const id = g.select();
    g.run({ type: "openBuzzers", clueId: id, leadMs: 0 });
    expect(engine.nextDeadline(g.s)).toBeNull();
    g.run(g.buzzCommand(id), alice);
    expect(engine.nextDeadline(g.s)).toBeNull();
    const h = game();
    h.start();
    const wager = h.select(true);
    expect(engine.nextDeadline(h.s)).toBeNull();
    h.run({ type: "submitWager", clueId: wager, amount: 5 }, host, 1000);
    expect(engine.nextDeadline(h.s)!.at).toBe(11000);
    const f = game();
    toFinal(f);
    expect(engine.nextDeadline(f.s)).toBeNull();
    f.run({ type: "showFinalClue" }, host, 2000);
    const t = engine.nextDeadline(f.s)!;
    expect(t.at).toBe(47000);
    f.run({ type: "timerExpired", timerId: t.timerId }, system, 47000);
    expect(f.s.final!.stage).toBe("judging");
  });
  it("reveals a right answer that an older save left waiting for the host, and no other", () => {
    const g = game();
    g.start();
    const id = g.select();
    const judgeAs = (actor: Actor, correct: boolean) => {
      g.run({ type: "openBuzzers", clueId: id, leadMs: 0 });
      g.run(g.buzzCommand(id), actor);
      g.judge(correct);
    };
    judgeAs(alice, false);
    expect(engine.restore(JSON.parse(JSON.stringify(g.s)))!.clue!.stage).toBe("closed");
    judgeAs(bob, true);
    const old = JSON.parse(JSON.stringify(g.s));
    old.clue.stage = "closed"; // As this moment was saved before 2026-12-28.
    const restored = engine.restore(old)!;
    expect(restored.clue!.stage).toBe("revealed");
    expect(restored.players).toMatchObject(g.s.players.map(({ id, score }) => ({ id, score })));
    const resumed = engine.apply(restored, host, { type: "resume" }, 50000);
    if (!resumed.ok) throw new Error("Resume failed");
    const back = { type: "returnToBoard", clueId: id } as const;
    expect(engine.apply(resumed.state, host, back, 50000).ok).toBe(true);
  });
  it("round-trips JSON into a paused state and preserves remaining time, rng, scores and clue progress", () => {
    const g = game();
    g.start();
    const id = g.select();
    g.run({ type: "openBuzzers", clueId: id, leadMs: 0 }, host, 1000);
    g.run({ type: "renamePlayer", playerId: "a", name: "A" }, system, 2500);
    const raw = JSON.parse(JSON.stringify(g.s));
    const restored = engine.restore(raw)!;
    expect(restored).not.toBeNull();
    expect(raw).toEqual(g.s);
    expect(restored.rng).toBe(g.s.rng);
    expect(restored.paused).toEqual({ reason: "restored", since: 2500 });
    expect(restored.timer).toMatchObject({ endsAt: null, remainingMs: 8500 });
    expect(restored.revision).toBe(g.s.revision);
    expect(restored.boards).toEqual(g.s.boards);
    expect(restored.players.every((p) => !p.connected)).toBe(true);
    const result = engine.apply(restored, host, { type: "resume" }, 50000);
    if (!result.ok) throw new Error("Resume failed");
    expect(engine.nextDeadline(result.state)!.at).toBe(58500);
    g.run({ type: "restored" }, system, 90000);
    expect(g.s.timer).toMatchObject({ endsAt: null, remainingMs: 8500 });
    expect(g.s.paused!.reason).toBe("restored");
  });
  it("continues a game from before rounds had sizes of their own", () => {
    // Eight categories in one list: the host played them as two rounds of three.
    const g = game();
    g.start(writtenPack(3, 5), { categoriesPerRound: 3, wagerClues: [0, 0] });
    const pack = olderPack(8);
    for (const topic of [5, 7, 8])
      pack.categories[topic - 1].finalClue = {
        id: `final-${topic}`,
        tier: "final",
        type: "text",
        prompt: `Final of ${topic}`,
        answer: "Final answer",
      };
    const restored = engine.restore({ ...g.s, schema: OLDER_ROOM, pack })!;
    expect(restored.boards).toEqual(g.s.boards);
    expect(restored.boards.flatMap((b) => b.categories.map((c) => c.id))).toEqual(
      [1, 2, 3, 4, 5, 6].map((topic) => `category-${topic}`),
    );
    expect(restored.settings).toEqual(g.s.settings);
    let s = restored;
    const run = (command: Command) => {
      const result = engine.apply(s, host, command, 100);
      if (!result.ok) throw new Error(`${command.type}: ${result.rejection.code}`);
      s = result.state;
    };
    run({ type: "resume" });
    run({ type: "adjustScore", playerId: "a", delta: 10, reason: "Correction" });
    while (s.phase !== "final") {
      if (s.phase === "roundIntro") run({ type: "continue" });
      const { clueId } = s.boards[s.roundIndex].categories
        .flatMap((c) => c.cells)
        .find((c) => c.state === "available")!;
      run({ type: "selectClue", clueId });
      run({ type: "reveal", clueId });
      run({ type: "returnToBoard", clueId });
    }
    expect(s.final!.prompt).toBe("Final of 7"); // The first one that wasn't on a board.
  });
  /** What a lobby saved with these settings comes back with: [rounds, categories per round]. */
  function restoredLimits(
    schema: string,
    p: QuestionPack | null,
    rounds: 1 | 2,
    categoriesPerRound: number,
  ) {
    const g = game();
    if (p) g.run({ type: "setPack", pack: p });
    const settings = { ...g.s.settings, rounds, categoriesPerRound };
    const restored = engine.restore({ ...g.s, schema, settings })!;
    return [restored.settings.rounds, restored.settings.categoriesPerRound];
  }
  it("takes an older room's limits that leave nothing out of its pack for no limits at all", () => {
    // Its settings had the size of its pack, and one round before the first pack.
    const saved = (p: QuestionPack | null, rounds: 1 | 2, categories: number) =>
      restoredLimits(OLDER_ROOM, p, rounds, categories);
    expect(saved(null, 1, 6)).toEqual([2, 6]);
    expect(saved(olderPack(3), 1, 3)).toEqual([2, 6]);
    expect(saved(olderPack(3), 1, 2)).toEqual([2, 2]);
    expect(saved(olderPack(12), 1, 6)).toEqual([1, 6]);
    expect(saved(writtenPack(4, 5), 1, 4)).toEqual([1, 4]);
    expect(saved(writtenPack(4, 5), 2, 5)).toEqual([2, 6]);
  });
  it("keeps a room's limits, also those that leave nothing out of the pack it has now", () => {
    const { schema } = game().s;
    expect(schema).not.toBe(OLDER_ROOM);
    for (const p of [null, olderPack(3), olderPack(12), writtenPack(2), writtenPack(4, 5)])
      for (const rounds of [1, 2] as const)
        for (const categories of [1, 2, 3, 4, 5, 6])
          expect(restoredLimits(schema, p, rounds, categories)).toEqual([rounds, categories]);
  });
  it("rejects unusable saved structures and mismatched references", () => {
    const g = game();
    g.start();
    g.select();
    const variants: unknown[] = [
      null,
      {},
      [],
      "json",
      { ...g.s, schema: "old" },
      { ...g.s, revision: -1 },
      { ...g.s, phase: "nonsense" },
      { ...g.s, clue: null },
      { ...g.s, players: [] },
      { ...g.s, controllerId: "missing" },
      { ...g.s, rng: -1 },
      { ...g.s, pack: {} },
      { ...g.s, timer: { id: "t" } },
      { ...g.s, lastEvent: { revision: 1, event: { kind: "resumed", leakedAnswer: "secret" } } },
      { ...g.s, players: [{ ...g.s.players[0], answer: "leak" }, g.s.players[1]] },
      { ...g.s, settings: { ...g.s.settings, rounds: 3 } },
      { ...g.s, settings: { ...g.s.settings, categoriesPerRound: 7 } },
      { ...g.s, boards: [] },
      { ...g.s, boards: [{ ...g.s.boards[0], categories: [] }] },
      { ...g.s, boards: [...g.s.boards, { ...g.s.boards[0], roundIndex: 1 }] }, // The same again.
      { ...g.s, boards: [{ ...g.s.boards[0], roundIndex: 1 }] },
      { ...g.s, players: [g.s.players[0], g.s.players[0]] },
    ];
    for (const value of variants) expect(engine.restore(value), JSON.stringify(value)).toBeNull();
    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    expect(engine.restore(cyclic)).toBeNull();
  });
});

describe("privacy, views, and defensive input handling", () => {
  function publicViews(g: ReturnType<typeof game>) {
    return [
      engine.displayView(g.s, 100),
      engine.playerView(g.s, "a", 100)!,
      engine.playerView(g.s, "b", 100)!,
    ];
  }
  it("omits answer-bearing pack fields and wager-cell flags from public payloads", () => {
    const g = game();
    g.start();
    for (const v of publicViews(g)) {
      const json = JSON.stringify(v);
      for (const c of g.s.pack!.categories)
        for (const clue of [...c.clues, c.finalClue!]) expect(json).not.toContain(clue.answer);
      for (const category of v.board!.categories)
        for (const cell of category.cells)
          expect(Object.keys(cell)).toEqual(["clueId", "value", "state"]);
      expect(json).not.toContain("pointsByTier");
      expect(json).not.toContain("finalClue");
    }
    const id = g.select(true);
    const prompt = g.s.clue!.prompt;
    const answer = g.s.clue!.answer;
    for (const v of publicViews(g)) {
      expect(v.clue!.prompt).toBeNull();
      expect(JSON.stringify(v)).not.toContain(prompt);
      expect(JSON.stringify(v)).not.toContain(answer);
    }
    expect(engine.hostView(g.s, 100).clue).toMatchObject({ prompt, answer });
    const controller = g.s.controllerId!;
    expect(engine.playerView(g.s, controller, 100)!.can.wager).toEqual({ min: 5, max: 600 });
    g.run({ type: "submitWager", clueId: id, amount: 5 });
    for (const v of publicViews(g)) {
      expect(v.clue!.prompt).toBe(prompt);
      expect(v.clue!.wager).toBe(5);
      expect(JSON.stringify(v)).not.toContain(answer);
    }
    g.judge();
    for (const v of publicViews(g)) expect(v.clue!.answer).toBe(answer);
  });
  it("keeps other final submissions private until reveal and wagers private until judgment", () => {
    const g = game();
    toFinal(g, pack(), [1000, 2000]);
    const prompt = g.s.final!.prompt;
    const answer = g.s.final!.answer;
    g.run({ type: "submitFinalWager", amount: 137 }, alice);
    g.run({ type: "submitFinalWager", amount: 263 }, bob);
    for (const v of publicViews(g)) {
      expect(v.final!.responses).toEqual([]);
      expect(v.final!.wagerSubmittedIds).toEqual(["a", "b"]);
      const json = JSON.stringify(v);
      expect(json).not.toContain(prompt);
      expect(json).not.toContain(answer);
      if (v.audience !== "player" || v.me.id !== "a") expect(json).not.toContain("137");
      if (v.audience !== "player" || v.me.id !== "b") expect(json).not.toContain("263");
    }
    expect(engine.hostView(g.s, 100).final!.responses.map((r) => r.wager)).toEqual([137, 263]);
    g.run({ type: "showFinalClue" });
    g.run({ type: "submitFinalAnswer", text: "PRIVATE_ALICE_RESPONSE" }, alice);
    g.run({ type: "submitFinalAnswer", text: "PRIVATE_BOB_RESPONSE" }, bob);
    expect(engine.hostView(g.s, 100).final!.responses[0].answer).toBe("PRIVATE_ALICE_RESPONSE");
    g.run({ type: "lockFinalAnswers" });
    expect(engine.hostView(g.s, 100).final!.responses.map((r) => r.answer)).toEqual([
      "PRIVATE_ALICE_RESPONSE",
      "PRIVATE_BOB_RESPONSE",
    ]);
    expect(engine.playerView(g.s, "a", 100)!.myFinal).toEqual({
      wager: 137,
      answer: "PRIVATE_ALICE_RESPONSE",
    });
    for (const v of publicViews(g)) {
      for (const r of v.final!.responses)
        expect(r).toMatchObject({ status: "hidden", answer: null, wager: null });
      const json = JSON.stringify(v);
      if (v.audience !== "player" || v.me.id !== "a")
        expect(json).not.toContain("PRIVATE_ALICE_RESPONSE");
      if (v.audience !== "player" || v.me.id !== "b")
        expect(json).not.toContain("PRIVATE_BOB_RESPONSE");
      expect(json).not.toContain(answer);
    }
    g.run({ type: "revealFinalResponse", playerId: "a" });
    for (const v of publicViews(g))
      expect(v.final!.responses[0]).toMatchObject({
        answer: "PRIVATE_ALICE_RESPONSE",
        wager: null,
      });
    g.run({ type: "judgeFinal", playerId: "a", correct: true });
    for (const v of publicViews(g))
      expect(v.final!.responses[0]).toMatchObject({ wager: 137, correct: true, delta: 137 });
    expect(engine.restore(JSON.parse(JSON.stringify(g.s)))).not.toBeNull();
  });
  it("returns detached views with exact can flags and allowed host commands", () => {
    const g = game();
    g.lobby();
    expect(engine.hostView(g.s, 100).startBlockers).toEqual([]);
    expect(engine.hostView(g.s, 100).allowedCommands).toContain("startGame");
    g.run({ type: "startGame" });
    expect(engine.hostView(g.s, 100).allowedCommands).toContain("continue");
    g.run({ type: "continue" });
    const id = g.select();
    expect(engine.hostView(g.s, 100).allowedCommands).toContain("openBuzzers");
    expect(engine.playerView(g.s, "a", 100)!.can.buzz).toBe(false);
    g.run({ type: "openBuzzers", clueId: id, leadMs: 0 });
    expect(engine.playerView(g.s, "a", 100)!.can.buzz).toBe(true);
    g.run(g.buzzCommand(id), alice);
    const v = engine.hostView(g.s, 100);
    expect(v.allowedCommands).toContain("judge");
    expect(v.allowedCommands).not.toContain("reveal");
    v.players[0].score = 12345;
    v.clue!.attempts[0].playerId = "corrupt";
    expect(g.s.players[0].score).toBe(0);
    expect(g.s.clue!.attempts[0].playerId).toBe("a");
    g.judge(false);
    g.run({ type: "openBuzzers", clueId: id, leadMs: 0 });
    expect(engine.playerView(g.s, "a", 100)!.can.buzz).toBe(false);
    expect(engine.playerView(g.s, "b", 100)!.can.buzz).toBe(true);
    expect(engine.displayView(g.s, 100).lastEvent).toMatchObject({
      revision: g.s.revision,
      event: { kind: "buzzersOpened" },
    });
  });
  it.each([0, 0.5, 100001, -100001, NaN, Infinity])("rejects invalid score delta %s", (delta) => {
    const g = game();
    g.start();
    g.reject({ type: "adjustScore", playerId: "a", delta, reason: "Reason" }, "invalidAdjustment");
  });
  it.each(["", " ", "x".repeat(121)])("rejects invalid adjustment reasons", (reason) => {
    const g = game();
    g.start();
    g.reject({ type: "adjustScore", playerId: "a", delta: 1, reason }, "invalidAdjustment");
  });
  it("requires a playing score target and logs boundary adjustments without undoing progress", () => {
    const g = game();
    g.start();
    const id = g.select();
    g.finishClue();
    g.reject({ type: "adjustScore", playerId: "missing", delta: 1, reason: "X" }, "unknownPlayer");
    g.run({ type: "adjustScore", playerId: "a", delta: 100000, reason: "x".repeat(120) });
    g.run({ type: "adjustScore", playerId: "a", delta: -100000, reason: "Correction" });
    expect(engine.hostView(g.s, 100).scoreLog).toHaveLength(2);
    g.reject({ type: "selectClue", clueId: id }, "clueCompleted");
  });
  it("rejects malformed runtime commands without mutation or exceptions", () => {
    const g = game();
    g.start();
    const before = structuredClone(g.s);
    for (const command of [
      null,
      {},
      { type: "invented" },
      { type: "updateSettings", patch: null },
      { type: "setPresence" },
      { type: "addPlayer", name: null },
      { type: "submitFinalAnswer", text: {} },
    ]) {
      expect(engine.apply(g.s, system, command as Command, 100).ok).toBe(false);
      expect(g.s).toEqual(before);
    }
    expect(engine.apply(g.s, host, { type: "pause" }, NaN).ok).toBe(false);
  });
  it("rejects stage-sensitive host commands in the wrong phase", () => {
    const g = game();
    for (const command of [
      { type: "continue" },
      { type: "selectClue", clueId: "x" },
      { type: "pause" },
      { type: "playAgain" },
      { type: "showFinalClue" },
      { type: "lockFinalAnswers" },
      { type: "finishGame" },
      { type: "judgeFinal", playerId: "a", correct: true },
      { type: "revealFinalResponse", playerId: "a" },
    ] satisfies Command[])
      g.reject(command, "wrongPhase");
    g.start();
    g.reject({ type: "setPack", pack: pack() }, "wrongPhase");
    g.reject({ type: "updateSettings", patch: {} }, "wrongPhase");
    g.reject({ type: "removePlayer", playerId: "a" }, "wrongPhase");
    g.reject({ type: "startGame" }, "wrongPhase");
    g.reject({ type: "submitFinalWager", amount: 0 }, "wrongPhase", alice);
    const id = g.select();
    g.reject({ type: "returnToBoard", clueId: id }, "wrongPhase");
    g.reject({ type: "submitWager", clueId: id, amount: 5 }, "wrongPhase");
    g.reject({ type: "judge", clueId: id, attemptId: "x", correct: true }, "wrongPhase");
    g.run({ type: "reveal", clueId: id });
    g.reject({ type: "reveal", clueId: id }, "wrongPhase");
    g.reject({ type: "endAttempts", clueId: id }, "wrongPhase");
  });
});

describe("forms during a pause", () => {
  const waiter = { type: "addPlayer", playerId: "w", name: "Waiter" } as const;

  it("keeps the wager form for the controller only, and still rejects the wager", () => {
    const g = game();
    g.start();
    g.run(waiter, system);
    const clueId = g.select(true);
    const controller = g.s.controllerId!;
    const other = controller === "a" ? "b" : "a";
    const bounds = engine.hostView(g.s, 100).wagerBounds;
    g.run({ type: "pause" });
    const view = engine.playerView(g.s, controller, 100)!;
    expect(view.paused).not.toBeNull();
    expect(view.can.wager).toEqual(bounds);
    expect(view.can.buzz).toBe(false);
    expect(engine.playerView(g.s, other, 100)!.can.wager).toBeNull();
    expect(engine.playerView(g.s, "w", 100)!.can.wager).toBeNull();
    g.reject({ type: "submitWager", clueId, amount: 5 }, "paused", {
      kind: "player",
      playerId: controller,
    });
    g.reject({ type: "submitWager", clueId, amount: 5 }, "paused");
  });

  it("keeps final-round forms for eligible players only, and still rejects submissions", () => {
    const g = game();
    toFinal(g, pack(), [1000, 0]);
    g.run(waiter, system);
    g.run({ type: "pause" });
    expect(engine.playerView(g.s, "a", 100)!.can.finalWager).toEqual({ min: 0, max: 1000 });
    expect(engine.playerView(g.s, "b", 100)!.can.finalWager).toBeNull();
    expect(engine.playerView(g.s, "w", 100)!.can.finalWager).toBeNull();
    g.reject({ type: "submitFinalWager", amount: 10 }, "paused", alice);
    g.run({ type: "resume" });
    g.run({ type: "showFinalClue" });
    g.run({ type: "pause" });
    expect(engine.playerView(g.s, "a", 100)!.can.finalAnswer).toBe(true);
    expect(engine.playerView(g.s, "a", 100)!.can.finalWager).toBeNull();
    expect(engine.playerView(g.s, "b", 100)!.can.finalAnswer).toBe(false);
    expect(engine.playerView(g.s, "w", 100)!.can.finalAnswer).toBe(false);
    g.reject({ type: "submitFinalAnswer", text: "typed" }, "paused", alice);
  });
});

describe("membership and submission edge cases", () => {
  it("gives a board of tiny values a legal wager of 5", () => {
    const g = game();
    const small = pack();
    for (const round of small.scoring.rounds) round.pointsByTier = { 1: 1, 2: 2, 3: 3, 4: 4, 5: 4 };
    g.start(small);
    const clueId = g.select(true);
    expect(engine.hostView(g.s, 100).wagerBounds).toEqual({ min: 5, max: 5 });
    g.run({ type: "submitWager", clueId, amount: 5 });
    expect(g.s.clue!.wager).toBe(5);
  });

  function fullLobbyWithWaiters() {
    const g = game();
    g.lobby();
    for (const playerId of ["c", "d", "e", "f"])
      g.run({ type: "addPlayer", playerId, name: playerId }, system);
    g.run({ type: "startGame" });
    for (const playerId of ["w1", "w2"])
      g.run({ type: "addPlayer", playerId, name: playerId }, system);
    g.run({ type: "endGame" });
    g.run({ type: "playAgain" });
    expect(g.s.waitingPlayers.map((p) => p.id)).toEqual(["w1", "w2"]);
    return g;
  }

  it("seats the longest-waiting account when the host removes a lobby player", () => {
    const g = fullLobbyWithWaiters();
    g.run({ type: "removePlayer", playerId: "a" });
    expect(g.s.players.map((p) => p.id)).toEqual(["b", "c", "d", "e", "f", "w1"]);
    expect(g.s.waitingPlayers.map((p) => p.id)).toEqual(["w2"]);
    g.reject({ type: "addPlayer", playerId: "new", name: "New" }, "gameFull", system);
  });

  it("seats the longest-waiting account when a lobby player leaves", () => {
    const g = fullLobbyWithWaiters();
    g.run({ type: "removeMember", playerId: "b" }, system);
    expect(g.s.players.map((p) => p.id)).toEqual(["a", "c", "d", "e", "f", "w1"]);
    expect(g.s.waitingPlayers.map((p) => p.id)).toEqual(["w2"]);
  });

  it("does not move the queue when someone on the waiting list leaves", () => {
    const g = fullLobbyWithWaiters();
    g.run({ type: "removeMember", playerId: "w1" }, system);
    expect(g.s.players.map((p) => p.id)).toEqual(["a", "b", "c", "d", "e", "f"]);
    expect(g.s.waitingPlayers.map((p) => p.id)).toEqual(["w2"]);
  });

  it("retains departed scores through results, then frees seats for waiting players", () => {
    const g = game();
    g.start();
    g.run({ type: "adjustScore", playerId: "a", delta: 100, reason: "Correction" });
    g.run({ type: "addPlayer", playerId: "c", name: "C" }, system);
    g.run({ type: "removeMember", playerId: "a" }, system);
    g.run({ type: "endGame" });
    expect(engine.displayView(g.s, 100).results!.winnerIds).toEqual(["a"]);
    g.run({ type: "playAgain" });
    expect(g.s.players.map((p) => p.id)).toEqual(["b", "c"]);
    expect(engine.playerView(g.s, "a", 100)).toBeNull();
    expect(g.s.departedPlayerIds).toEqual([]);
  });
  it("cancels voluntary departure when the player reconnects before the next game", () => {
    const g = game();
    g.start();
    g.run({ type: "removeMember", playerId: "a" }, system);
    g.run(
      { type: "setPresence", target: { role: "player", playerId: "a" }, connected: true },
      system,
    );
    g.run({ type: "endGame" });
    g.run({ type: "playAgain" });
    expect(g.s.players.map((p) => p.id)).toEqual(["a", "b"]);
  });
  it("treats opaque IDs as data even when they match JavaScript object properties", () => {
    const g = game();
    g.run({ type: "setPack", pack: pack() });
    for (const playerId of ["__proto__", "constructor"])
      g.run({ type: "addPlayer", playerId, name: "Player" }, system);
    g.run({ type: "updateSettings", patch: { wagerClues: [0, 0] } });
    g.run({ type: "startGame" });
    g.run({ type: "continue" });
    for (const playerId of ["__proto__", "constructor"])
      g.run({ type: "adjustScore", playerId, delta: 100, reason: "Correction" });
    while (g.s.phase === "board") {
      g.select();
      g.finishClue();
    }
    expect(engine.hostView(g.s, 100).final!.responses.map((r) => r.wager)).toEqual([null, null]);
    g.run({ type: "submitFinalWager", amount: 50 }, { kind: "player", playerId: "__proto__" });
    g.run({ type: "showFinalClue" });
    g.run(
      { type: "submitFinalAnswer", text: "Opaque ID response" },
      { kind: "player", playerId: "__proto__" },
    );
    g.run({ type: "lockFinalAnswers" });
    expect(g.s.final!.responses.map((r) => [r.playerId, r.wager, r.answer])).toEqual([
      ["constructor", 0, ""],
      ["__proto__", 50, "Opaque ID response"],
    ]);
  });
});

describe("persisted final-state consistency", () => {
  it("rejects duplicate, out-of-order or contradictory final responses", () => {
    const g = game();
    toFinal(g);
    g.run({ type: "showFinalClue" });
    g.run({ type: "lockFinalAnswers" });
    const duplicate = structuredClone(g.s);
    duplicate.final!.responses[1].playerId = duplicate.final!.responses[0].playerId;
    const reversed = structuredClone(g.s);
    reversed.final!.responses.reverse();
    const prematurelyDone = structuredClone(g.s);
    prematurelyDone.final!.stage = "done";
    const forgedAnswer = structuredClone(g.s);
    forgedAnswer.final!.responses[0].answer = "Not the submitted answer";
    const outOfOrder = structuredClone(g.s);
    outOfOrder.final!.responses[1].status = "revealed";
    for (const raw of [duplicate, reversed, prematurelyDone, forgedAnswer, outOfOrder])
      expect(engine.restore(raw)).toBeNull();
  });
  it("rejects non-finite or non-JSON data instead of silently converting it", () => {
    const g = game();
    g.start();
    g.run({ type: "pause" });
    expect(engine.restore({ ...g.s, updatedAt: Infinity })).toBeNull();
    expect(engine.restore({ ...g.s, extra: undefined })).toBeNull();
  });
});

describe("picture privacy and recovery", () => {
  const id = parsePictureId(`pic_${"b".repeat(43)}`)!;
  const picture = { id, alt: "A red barn" };
  const shown = { src: pictureSrc(id), alt: picture.alt };
  function picturedPack() {
    const p = pack();
    for (const category of p.categories) {
      for (const clue of category.clues) clue.picture = { ...picture };
      category.finalClue!.picture = { ...picture };
    }
    return p;
  }
  function publicViews(g: ReturnType<typeof game>) {
    return [
      engine.displayView(g.s, 100),
      engine.playerView(g.s, "a", 100)!,
      engine.playerView(g.s, "b", 100)!,
    ];
  }
  it("hides wager pictures with the prompt, then publishes both after the wager", () => {
    const g = game();
    g.start(picturedPack());
    const clueId = g.select(true);
    expect(g.s.clue!.picture).toEqual(picture);
    expect(engine.hostView(g.s, 100).clue!.picture).toEqual(shown);
    for (const v of publicViews(g)) {
      expect(v.clue).toMatchObject({ prompt: null, picture: null });
      expect(JSON.stringify(v)).not.toContain(id);
    }
    g.run({ type: "submitWager", clueId, amount: 5 });
    for (const v of publicViews(g))
      expect(v.clue).toMatchObject({ prompt: g.s.clue!.prompt, picture: shown });
  });
  it("hides final pictures with the prompt, then publishes both when the host shows the clue", () => {
    const g = game();
    toFinal(g, picturedPack(), [1000, 2000]);
    expect(g.s.final!.picture).toEqual(picture);
    expect(engine.hostView(g.s, 100).final!.picture).toEqual(shown);
    for (const v of publicViews(g)) {
      expect(v.final).toMatchObject({ prompt: null, picture: null });
      expect(JSON.stringify(v)).not.toContain(id);
    }
    g.run({ type: "showFinalClue" });
    for (const v of publicViews(g))
      expect(v.final).toMatchObject({ prompt: g.s.final!.prompt, picture: shown });
  });
  it.each(["clue", "final"] as const)(
    "fills only a missing %s picture and rejects malformed present pictures",
    (field) => {
      const g = game();
      if (field === "clue") {
        g.start(picturedPack());
        g.select();
      } else toFinal(g, picturedPack(), [1000, 2000]);
      const saved = structuredClone(g.s);
      const active: { picture?: unknown } = saved[field]!;
      delete active.picture;
      expect(engine.restore(saved)?.[field]?.picture).toBeNull();
      for (const malformed of [
        undefined,
        false,
        {},
        { id: "bad", alt: "" },
        { id, alt: 1 },
        { id, alt: "", src: "/x" },
      ]) {
        active.picture = malformed;
        expect(engine.restore(saved)).toBeNull();
      }
      active.picture = null;
      expect(engine.restore(saved)?.[field]?.picture).toBeNull();
      active.picture = picture;
      expect(engine.restore(saved)?.[field]?.picture).toEqual(picture);
    },
  );
});
