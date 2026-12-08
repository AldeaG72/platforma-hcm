import { redirect } from "next/navigation";
import { getViewer } from "@/lib/viewer";

export default async function Home() {
  const viewer = await getViewer();
  if (!viewer) redirect("/login");
  if (viewer.needsSecondFactor) redirect("/account/security?setup=required");
  if (viewer.activeCompany) redirect("/app");
  if (viewer.user.isPlatformAdmin) redirect("/admin/companies");
  if (viewer.provider) redirect("/provider");
  redirect("/account");
}
