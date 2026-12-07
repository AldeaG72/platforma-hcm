"use client";

import { DropdownMenu } from "radix-ui";
import { CircleUserRound } from "lucide-react";
import Link from "next/link";
import { signOutAction } from "@/app/(auth)/actions";
import { Button } from "@/components/ui/button";

export function UserMenu({ name, email, roleLabels }: { name: string; email: string; roleLabels: string[] }) {
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <Button variant="ghost" className="gap-2 px-2" aria-label="Meniul contului">
          <CircleUserRound />
          <span className="hidden max-w-40 truncate sm:inline">{name}</span>
        </Button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="end" sideOffset={6} className="z-50 min-w-60 rounded-md border bg-card p-1 shadow-md">
          <div className="px-2 py-1.5">
            <div className="text-sm font-medium">{name}</div>
            <div className="text-xs text-muted-foreground">{email}</div>
            {roleLabels.length ? <div className="mt-1 text-xs text-muted-foreground">{roleLabels.join(" · ")}</div> : null}
          </div>
          <DropdownMenu.Separator className="my-1 h-px bg-border" />
          <DropdownMenu.Item asChild>
            <Link href="/account/security" className="block cursor-pointer rounded px-2 py-1.5 text-sm outline-none hover:bg-accent focus:bg-accent">
              Securitatea contului
            </Link>
          </DropdownMenu.Item>
          <DropdownMenu.Item
            className="cursor-pointer rounded px-2 py-1.5 text-sm outline-none hover:bg-accent focus:bg-accent"
            onSelect={() => {
              void signOutAction();
            }}
          >
            Ieșire
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
