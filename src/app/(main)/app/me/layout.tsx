import { Alert } from "@/components/ui/alert";
import { requireCompanyRole } from "@/lib/viewer";

/** The employee's own account (SPEC §6.9). The account must be linked to a person record. */
export default async function MeLayout({ children }: { children: React.ReactNode }) {
  const viewer = await requireCompanyRole(["employee"]);
  if (!viewer.personId) {
    return <Alert variant="warning">Contul dumneavoastră nu este încă legat de o fișă de angajat. Contactați departamentul HR.</Alert>;
  }
  return <div className="max-w-5xl">{children}</div>;
}
