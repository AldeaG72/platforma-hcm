import { redirect } from "next/navigation";
import { AppShell } from "@/components/shell/app-shell";
import { CompanySwitcher } from "@/components/shell/company-switcher";
import { UserMenu } from "@/components/shell/user-menu";
import { ROLE_LABELS } from "@/lib/access";
import { CURRENT_STAGE, navigationFor } from "@/lib/navigation";
import { getViewer } from "@/lib/viewer";

export default async function MainLayout({ children }: { children: React.ReactNode }) {
  const viewer = await getViewer();
  if (!viewer) redirect("/login");
  // Until a privileged user has set up 2FA, the menu stays empty.
  const sections = viewer.needsSecondFactor ? [] : navigationFor(viewer.roles);
  return (
    <AppShell
      sections={sections}
      currentStage={CURRENT_STAGE}
      header={
        <>
          <div className="min-w-0 flex-1">
            <CompanySwitcher memberships={viewer.memberships} activeId={viewer.activeCompany?.companyId ?? null} />
          </div>
          <UserMenu
            name={viewer.user.name}
            email={viewer.user.email}
            roleLabels={[...viewer.roles].map((r) => ROLE_LABELS[r])}
          />
        </>
      }
    >
      {children}
    </AppShell>
  );
}
