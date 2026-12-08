import { describe, expect, it } from "vitest";
import { effectiveRoles, mustSetUpSecondFactor, pickActiveCompany, type Membership } from "./access";
import { isAvailable, navigationFor } from "./navigation";

const alfa: Membership = { companyId: "a", companyName: "Alfa", roles: ["hr", "employee"] };
const beta: Membership = { companyId: "b", companyName: "Beta", roles: ["employee"] };

describe("pickActiveCompany", () => {
  it("keeps the remembered company when the user still belongs to it", () => {
    expect(pickActiveCompany([alfa, beta], "b")).toBe(beta);
  });
  it("falls back to the first company when the remembered one is not allowed", () => {
    expect(pickActiveCompany([alfa, beta], "altă-firmă")).toBe(alfa);
  });
  it("returns null without memberships", () => {
    expect(pickActiveCompany([], "a")).toBeNull();
  });
});

describe("effectiveRoles", () => {
  it("roles come only from the active company", () => {
    expect([...effectiveRoles(false, beta)]).toEqual(["employee"]);
  });
  it("platform administrator role is added on top", () => {
    expect(effectiveRoles(true, alfa)).toEqual(new Set(["hr", "employee", "platform_admin"]));
  });
});

describe("mustSetUpSecondFactor", () => {
  const base = { required: true, isPlatformAdmin: false, memberships: [beta], twoFactorEnabled: false };
  it("is not required for a plain employee", () => {
    expect(mustSetUpSecondFactor(base)).toBe(false);
  });
  it("is required for HR in any company", () => {
    expect(mustSetUpSecondFactor({ ...base, memberships: [beta, alfa] })).toBe(true);
  });
  it("is required for the platform administrator", () => {
    expect(mustSetUpSecondFactor({ ...base, memberships: [], isPlatformAdmin: true })).toBe(true);
  });
  it("is satisfied once 2FA is on", () => {
    expect(mustSetUpSecondFactor({ ...base, isPlatformAdmin: true, twoFactorEnabled: true })).toBe(false);
  });
  it("can be switched off by configuration", () => {
    expect(mustSetUpSecondFactor({ ...base, isPlatformAdmin: true, required: false })).toBe(false);
  });
});

describe("navigationFor", () => {
  it("an employee does not see the HR menu", () => {
    const keys = navigationFor(new Set(["employee"])).map((s) => s.key);
    expect(keys).toEqual(["employee"]);
  });
  it("HR who is also an employee sees both menus", () => {
    const keys = navigationFor(new Set(["hr", "employee"])).map((s) => s.key);
    expect(keys).toEqual(["hr", "employee"]);
  });
  it("the HR dashboard is not offered to managers (SPEC §6.9)", () => {
    const items = navigationFor(new Set(["manager", "employee"])).flatMap((s) => s.items);
    expect(items.some((i) => i.href === "/app")).toBe(false);
  });
  it("stage 7 adds reports, alerts and acknowledgements; stage 6 added the payroll month and requests for HR, document requests for employees, the provider and admin menus", () => {
    const hr = navigationFor(new Set(["hr"]))[0];
    expect(hr.items.filter(isAvailable).map((i) => i.label)).toEqual(["Panou", "Alerte", "Angajați", "Organigramă", "Concedii", "Evaluări", "Pontaj", "Variabilele lunii", "Luna de salarizare", "Solicitări", "Documente", "Registre", "Documente de luat la cunoștință", "Rapoarte", "Jurnal", "Setări firmă"]);
    expect(navigationFor(new Set(["payroll_provider"])).map((s) => s.key)).toEqual(["provider"]);
    expect(navigationFor(new Set(["platform_admin"]))[0].items.filter(isAvailable).map((i) => i.href)).toContain("/admin/providers");
    expect(navigationFor(new Set(["manager"]))[0].items.filter(isAvailable).map((i) => i.href)).toEqual(["/app/team/approvals", "/app/team/calendar", "/app/team/alerts", "/app/team", "/app/team/hours", "/app/team/evaluations"]);
    expect(navigationFor(new Set(["employee"]))[0].items.filter(isAvailable).map((i) => i.label)).toEqual(["Acasă", "Cereri", "Solicitări", "Documente", "Evaluări", "Profil", "Colegi"]);
  });
});
