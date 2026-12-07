import { PageHeader } from "@/components/page-header";
import { requireCompanyRole } from "@/lib/viewer";
import { SettingsTabs } from "./tabs";

export default async function SettingsLayout({ children }: { children: React.ReactNode }) {
  const viewer = await requireCompanyRole(["hr"]);
  return (
    <div className="max-w-5xl">
      <PageHeader title="Setări firmă" description={viewer.activeCompany?.companyName} />
      <SettingsTabs />
      {children}
    </div>
  );
}
