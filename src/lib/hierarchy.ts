// Reporting lines (SPEC §2.2): built from the "manager" field of each active
// contract. Pure functions so they can be unit-tested; the database version of
// the subordinate query lives in src/server/hierarchy.ts.

/** Edges person → manager person. A person with several contracts may have several managers. */
export type ManagerEdge = { personId: string; managerPersonId: string | null };

function managersOf(edges: ManagerEdge[]): Map<string, Set<string>> {
  const map = new Map<string, Set<string>>();
  for (const e of edges) {
    if (!e.managerPersonId) continue;
    const set = map.get(e.personId) ?? new Set<string>();
    set.add(e.managerPersonId);
    map.set(e.personId, set);
  }
  return map;
}

/**
 * Would making `managerPersonId` the manager of `personId` create a cycle
 * (including a person managing themselves)?
 */
export function createsCycle(edges: ManagerEdge[], personId: string, managerPersonId: string | null): boolean {
  if (!managerPersonId) return false;
  if (managerPersonId === personId) return true;
  const up = managersOf(edges);
  // Walk up from the proposed manager; reaching `personId` means a loop.
  const stack = [managerPersonId];
  const seen = new Set<string>();
  while (stack.length) {
    const current = stack.pop()!;
    if (current === personId) return true;
    if (seen.has(current)) continue;
    seen.add(current);
    for (const m of up.get(current) ?? []) stack.push(m);
  }
  return false;
}

/** Everyone below `managerPersonId`, recursively (direct reports, their reports, …). */
export function subordinatesOf(edges: ManagerEdge[], managerPersonId: string): Set<string> {
  const down = new Map<string, Set<string>>();
  for (const e of edges) {
    if (!e.managerPersonId) continue;
    const set = down.get(e.managerPersonId) ?? new Set<string>();
    set.add(e.personId);
    down.set(e.managerPersonId, set);
  }
  const result = new Set<string>();
  const stack = [...(down.get(managerPersonId) ?? [])];
  while (stack.length) {
    const p = stack.pop()!;
    if (result.has(p) || p === managerPersonId) continue;
    result.add(p);
    for (const c of down.get(p) ?? []) stack.push(c);
  }
  return result;
}

export type TreeNode<T> = T & { children: TreeNode<T>[]; total: number };

/**
 * Org-chart tree. Each person appears once, under their first manager;
 * people without a manager (or whose manager is not in the list) are roots.
 * `total` = number of people in the branch below the node.
 */
export function buildTree<T extends { personId: string; managerPersonId: string | null }>(
  items: T[],
  compare: (a: T, b: T) => number,
): TreeNode<T>[] {
  const nodes = new Map<string, TreeNode<T>>();
  for (const item of items) if (!nodes.has(item.personId)) nodes.set(item.personId, { ...item, children: [], total: 0 });
  const roots: TreeNode<T>[] = [];
  for (const node of nodes.values()) {
    const parent = node.managerPersonId ? nodes.get(node.managerPersonId) : undefined;
    if (parent && parent !== node) parent.children.push(node);
    else roots.push(node);
  }
  const visiting = new Set<string>();
  const finish = (n: TreeNode<T>): number => {
    if (visiting.has(n.personId)) return 0; // defensive: cycles are prevented on write
    visiting.add(n.personId);
    n.children.sort(compare);
    n.total = n.children.reduce((acc, c) => acc + 1 + finish(c), 0);
    return n.total;
  };
  roots.sort(compare);
  roots.forEach(finish);
  return roots;
}
