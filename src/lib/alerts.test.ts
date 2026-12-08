import { describe, expect, it } from "vitest";
import { alertCounts, alertSettingsFromForm, carryoverLeft, daysText, daysUntil, DEFAULT_ALERT_SETTINGS, expirySeverity, resolveAlertSettings, sortAlerts } from "./alerts";

describe("alerts", () => {
  it("counts days between dates", () => {
    expect(daysUntil("2026-12-31", "2026-12-01")).toBe(30);
    expect(daysUntil("2026-11-30", "2026-12-01")).toBe(-1);
    expect(daysUntil("2027-03-01", "2027-02-27")).toBe(2);
  });
  it("flags expiries 60 days ahead and urgently 30 days ahead", () => {
    expect(expirySeverity("2027-02-05", "2026-12-01")).toBeNull();
    expect(expirySeverity("2027-01-30", "2026-12-01")).toBe("info");
    expect(expirySeverity("2026-12-31", "2026-12-01")).toBe("warning");
    expect(expirySeverity("2026-12-01", "2026-12-01")).toBe("warning");
    expect(expirySeverity("2026-11-30", "2026-12-01")).toBe("danger");
  });
  it("computes carried-over days still to use", () => {
    expect(carryoverLeft({ carryover: 5, carryoverExpired: 0, taken: 2, planned: 1 })).toBe(2);
    expect(carryoverLeft({ carryover: 5, carryoverExpired: 0, taken: 7, planned: 0 })).toBe(0);
    expect(carryoverLeft({ carryover: 5, carryoverExpired: 5, taken: 0, planned: 0 })).toBe(0);
  });
  it("sorts the most urgent first, then by date", () => {
    const sorted = sortAlerts([
      { severity: "info", date: "2026-12-02", name: "A" },
      { severity: "danger", date: null, name: "B" },
      { severity: "warning", date: "2026-12-10", name: "C" },
      { severity: "danger", date: "2026-11-01", name: "D" },
    ]);
    expect(sorted.map((a) => a.name)).toEqual(["D", "B", "C", "A"]);
    expect(alertCounts(sorted)).toEqual({ total: 4, danger: 2, warning: 1 });
  });

  it("merges stored thresholds over the defaults, dropping invalid values", () => {
    expect(resolveAlertSettings(null)).toEqual(DEFAULT_ALERT_SETTINGS);
    const r = resolveAlertSettings({
      enabled: { negative_leave: false, probation: "no" },
      days: { identity: { notice: 90, urgent: 45 }, probation: { notice: 10, urgent: 20 }, addendum: { notice: 0, urgent: 0 } },
      signatureUrgentAfter: 400,
    });
    expect(r.enabled.negative_leave).toBe(false);
    expect(r.enabled.probation).toBe(true);
    expect(r.days.identity).toEqual({ notice: 90, urgent: 45 });
    expect(r.days.probation).toEqual(DEFAULT_ALERT_SETTINGS.days.probation);
    expect(r.days.addendum).toEqual(DEFAULT_ALERT_SETTINGS.days.addendum);
    expect(r.signatureUrgentAfter).toBe(14);
  });
  it("reads the settings form and reports errors per field", () => {
    const valid = new Map<string, string>([["signatureUrgentAfter", "10"], ["on_probation", "on"]]);
    for (const [k, t] of Object.entries(DEFAULT_ALERT_SETTINGS.days)) {
      valid.set(`notice_${k}`, String(t.notice));
      valid.set(`urgent_${k}`, String(t.urgent));
    }
    valid.set("notice_identity", "90");
    const ok = alertSettingsFromForm(valid);
    expect(ok.ok).toBe(true);
    if (ok.ok) {
      expect(ok.settings.days.identity).toEqual({ notice: 90, urgent: 30 });
      expect(ok.settings.enabled.probation).toBe(true);
      expect(ok.settings.enabled.id_expiry).toBe(false); // unchecked box = off
      expect(ok.settings.signatureUrgentAfter).toBe(10);
    }
    const bad = new Map(valid);
    bad.set("urgent_probation", "60");
    bad.set("notice_addendum", "abc");
    bad.set("signatureUrgentAfter", "0");
    const res = alertSettingsFromForm(bad);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.fieldErrors.urgent_probation).toEqual(["Pragul de urgență nu poate fi mai mare decât cel de apariție."]);
      expect(Object.keys(res.fieldErrors).sort()).toEqual(["notice_addendum", "signatureUrgentAfter", "urgent_probation"]);
    }
  });
  it("custom thresholds change the severity", () => {
    expect(expirySeverity("2027-02-25", "2026-12-01", 90, 45)).toBe("info");
    expect(expirySeverity("2027-01-10", "2026-12-01", 90, 45)).toBe("warning");
    expect(expirySeverity("2026-12-10", "2026-12-01", 30, 0)).toBe("info");
  });
  it("writes day counts in Romanian", () => {
    expect(daysText(1)).toBe("o zi");
    expect(daysText(15)).toBe("15 zile");
    expect(daysText(20)).toBe("20 de zile");
    expect(daysText(60)).toBe("60 de zile");
    expect(daysText(101)).toBe("101 zile");
  });
});
