"use client";

import { NativeSelect } from "@/components/ui/input";
import type { Membership } from "@/lib/access";
import { switchCompanyAction } from "@/app/(main)/shell-actions";

export function CompanySwitcher({ memberships, activeId }: { memberships: Membership[]; activeId: string | null }) {
  if (memberships.length === 0) return null;
  if (memberships.length === 1) {
    return <span className="truncate text-sm font-medium">{memberships[0].companyName}</span>;
  }
  return (
    <form action={switchCompanyAction} className="min-w-0">
      <label className="sr-only" htmlFor="company-switch">
        Firma activă
      </label>
      <NativeSelect
        id="company-switch"
        name="companyId"
        defaultValue={activeId ?? undefined}
        className="h-9 max-w-56 truncate"
        onChange={(e) => e.currentTarget.form?.requestSubmit()}
      >
        {memberships.map((m) => (
          <option key={m.companyId} value={m.companyId}>
            {m.companyName}
          </option>
        ))}
      </NativeSelect>
    </form>
  );
}
