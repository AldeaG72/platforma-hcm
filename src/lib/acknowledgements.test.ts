import { describe, expect, it } from "vitest";
import { ackApplies, ackReadiness, ackStatusOf, beatSeconds, MAX_BEAT_SECONDS, mergePages } from "./acknowledgements";

describe("beatSeconds", () => {
  const t0 = new Date("2026-12-08T10:00:00Z");
  it("the first heartbeat adds nothing", () => expect(beatSeconds(null, t0)).toBe(0));
  it("adds the time since the previous heartbeat", () => expect(beatSeconds(t0, new Date("2026-12-08T10:00:05Z"))).toBe(5));
  it("a long pause (sleeping tab) is capped", () => expect(beatSeconds(t0, new Date("2026-12-08T10:10:00Z"))).toBe(MAX_BEAT_SECONDS));
  it("a clock going backwards adds nothing", () => expect(beatSeconds(t0, new Date("2026-12-08T09:59:00Z"))).toBe(0));
});

describe("mergePages", () => {
  it("keeps unique valid page indexes, sorted", () => expect(mergePages([0, 2], [2, 1, 1], 3)).toEqual([0, 1, 2]));
  it("ignores indexes out of range and garbage", () => expect(mergePages([], [5, -1, 1.5, "2", 0], 3)).toEqual([0]));
  it("ignores a report that is not a list", () => expect(mergePages([1], "all", 3)).toEqual([1]));
});

describe("ackReadiness", () => {
  it("ready only with every page and 30 seconds", () => {
    expect(ackReadiness({ pagesSeen: [0, 1, 2], secondsSpent: 30, pageCount: 3 })).toEqual({ ready: true, missing: [] });
  });
  it("says what is missing", () => {
    expect(ackReadiness({ pagesSeen: [0], secondsSpent: 12, pageCount: 3 }).missing).toEqual(["mai sunt 2 pagini de parcurs", "încă 18 secunde"]);
    expect(ackReadiness({ pagesSeen: [0, 1], secondsSpent: 29, pageCount: 3 }).missing).toEqual(["mai este o pagină de parcurs", "încă o secundă"]);
  });
  it("all pages but too fast is not enough", () => expect(ackReadiness({ pagesSeen: [0], secondsSpent: 5, pageCount: 1 }).ready).toBe(false));
});

describe("ackApplies and ackStatusOf", () => {
  it("no departments = everybody", () => {
    expect(ackApplies(null, [null])).toBe(true);
    expect(ackApplies([], ["d1"])).toBe(true);
  });
  it("only people with a contract in one of the departments", () => {
    expect(ackApplies(["d1"], ["d2", "d1"])).toBe(true);
    expect(ackApplies(["d1"], ["d2", null])).toBe(false);
  });
  it("a new version must be confirmed again", () => {
    expect(ackStatusOf(2, [1, 2])).toBe("confirmed");
    expect(ackStatusOf(2, [1])).toBe("outdated");
    expect(ackStatusOf(1, [])).toBe("pending");
  });
});
