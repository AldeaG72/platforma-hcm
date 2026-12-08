import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { AppShell, SIDEBAR_COOKIE } from "@/components/shell/app-shell";
import { CommandMenu, SearchTrigger } from "@/components/shell/command-menu";
import { Notifications, NotificationsFallback } from "@/components/shell/notifications";
import { UserMenu } from "@/components/shell/user-menu";
import { ROLE_LABELS } from "@/lib/access";
import { CURRENT_STAGE, navigationFor } from "@/lib/navigation";
import { getViewer } from "@/lib/viewer";

export default async function MainLayout({ children }: { children: React.ReactNode }) {
  const viewer = await getViewer();
  if (!viewer) redirect("/login");
  // Until a privileged user has set up 2FA, the menu stays empty.
  const sections = viewer.needsSecondFactor ? [] : navigationFor(viewer.roles);
  const collapsed = (await cookies()).get(SIDEBAR_COOKIE)?.value === "1";
  const memberships = viewer.memberships;
  const activeId = viewer.activeCompany?.companyId ?? null;
  const isHr = !viewer.needsSecondFactor && (viewer.activeCompany?.roles.includes("hr") ?? false);
  return (
    <AppShell
      sections={sections}
      currentStage={CURRENT_STAGE}
      defaultCollapsed={collapsed}
      memberships={memberships}
      activeCompanyId={activeId}
      search={
        sections.length ? (
          <>
            <SearchTrigger />
            <CommandMenu sections={sections} canSearchEmployees={isHr} />
          </>
        ) : null
      }
      headerRight={
        <>
          {viewer.needsSecondFactor ? null : (
            <Suspense fallback={<NotificationsFallback />}>
              <Notifications viewer={viewer} />
            </Suspense>
          )}
          <UserMenu name={viewer.user.name} email={viewer.user.email} roleLabels={[...viewer.roles].map((r) => ROLE_LABELS[r])} />
        </>
      }
    >
      {children}
    </AppShell>
  );
}
