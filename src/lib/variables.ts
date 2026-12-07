// Monthly variable types shared by the server and the development seed.

export const DEFAULT_VARIABLE_TYPES = [
  { key: "bonus", name: "Primă", kind: "earning" as const, inBonusDecision: true, sortOrder: 10 },
  { key: "performance", name: "Bonus de performanță", kind: "earning" as const, inBonusDecision: true, sortOrder: 20 },
  { key: "other_earning", name: "Alte venituri", kind: "earning" as const, inBonusDecision: false, sortOrder: 30 },
  { key: "advance", name: "Avans", kind: "deduction" as const, inBonusDecision: false, sortOrder: 40 },
  { key: "garnishment", name: "Poprire", kind: "deduction" as const, inBonusDecision: false, sortOrder: 50 },
  { key: "deduction", name: "Altă reținere", kind: "deduction" as const, inBonusDecision: false, sortOrder: 60 },
];

export const VARIABLE_KIND_LABELS = { earning: "Venit", deduction: "Reținere" } as const;
