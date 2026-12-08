import { describe, expect, it } from "vitest";
import { averageScore, DEFAULT_CRITERIA, evaluationState, parseCriteria, parseScores } from "./performance";

describe("performance evaluation", () => {
  it("reads the criteria, one per line", () => {
    expect(parseCriteria(" Calitate \n\nCalitate\nTermene")).toEqual({ ok: true, criteria: [{ key: "c1", label: "Calitate" }, { key: "c2", label: "Termene" }] });
    expect(parseCriteria("  ").ok).toBe(false);
    expect(parseCriteria(Array.from({ length: 13 }, (_, i) => `C${i}`).join("\n")).ok).toBe(false);
  });
  it("needs a 1–5 score for every criterion", () => {
    const two = DEFAULT_CRITERIA.slice(0, 2);
    expect(parseScores({ score_quality: "4", score_productivity: "5" }, two)).toEqual({ ok: true, scores: { quality: 4, productivity: 5 } });
    const bad = parseScores({ score_quality: "6" }, two);
    expect(!bad.ok && Object.keys(bad.errors)).toEqual(["score_quality", "score_productivity"]);
  });
  it("averages to one decimal", () => {
    expect(averageScore({ a: 4, b: 5, c: 4 })).toBe(4.3);
    expect(averageScore(null)).toBeNull();
  });
  it("moves from self-assessment to the manager, then to the employee", () => {
    const d = new Date();
    expect(evaluationState({ selfSubmittedAt: null, managerSubmittedAt: null, acknowledgedAt: null })).toBe("self");
    expect(evaluationState({ selfSubmittedAt: d, managerSubmittedAt: null, acknowledgedAt: null })).toBe("manager");
    expect(evaluationState({ selfSubmittedAt: null, managerSubmittedAt: d, acknowledgedAt: null })).toBe("acknowledge");
    expect(evaluationState({ selfSubmittedAt: d, managerSubmittedAt: d, acknowledgedAt: d })).toBe("done");
  });
});
