import { requireCompanyRole } from "@/lib/viewer";

/** "Echipa mea" (SPEC §6.9): only for people with someone reporting to them. */
export default async function TeamLayout({ children }: { children: React.ReactNode }) {
  await requireCompanyRole(["manager"]);
  return <div className="max-w-6xl">{children}</div>;
}
