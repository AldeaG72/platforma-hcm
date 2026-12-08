"use server";

import { revalidatePath } from "next/cache";
import type { ActionState } from "@/components/payroll/forms";
import { leaveActorOf, requireCompanyRole } from "@/lib/viewer";
import { ackHeartbeat, acknowledge, createAckDocument, publishAckVersion, setAckDocumentActive } from "@/server/acknowledgements";
import { AccessError } from "@/server/leave";

// Documents to acknowledge (SPEC §6.8). HR publishes; the employee reads and
// confirms. Every call re-resolves the actor from the session.

const uuid = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v);

function refresh() {
  revalidatePath("/app", "layout");
}

export async function createAckAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  const actor = await leaveActorOf(await requireCompanyRole(["hr"]));
  const departments = fd.getAll("departmentIds").filter(uuid);
  const res = await createAckDocument(actor, Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === "string")), departments, fd.get("file") as File | null);
  if (!res.ok) return { ok: false, message: res.message ?? Object.values(res.fieldErrors).flat().join(" "), fieldErrors: res.fieldErrors, nonce: Date.now() };
  refresh();
  return { ok: true, message: "Documentul a fost publicat. Angajații îl văd în contul lor.", nonce: Date.now() };
}

export async function publishVersionAction(documentId: string, _p: ActionState, fd: FormData): Promise<ActionState> {
  const actor = await leaveActorOf(await requireCompanyRole(["hr"]));
  const res = await publishAckVersion(actor, documentId, fd.get("file") as File | null, String(fd.get("note") ?? ""));
  if (!res.ok) return { ok: false, message: res.message, nonce: Date.now() };
  refresh();
  return { ok: true, message: `Versiunea ${res.version} a fost publicată. Toți angajații trebuie să confirme din nou.`, nonce: Date.now() };
}

export async function setAckActiveAction(documentId: string, isActive: boolean): Promise<void> {
  const actor = await leaveActorOf(await requireCompanyRole(["hr"]));
  await setAckDocumentActive(actor, documentId, isActive);
  refresh();
}

/** Heartbeat from the reading screen (every few seconds while the document is visible). */
export async function ackHeartbeatAction(versionId: string, pages: number[]) {
  if (!uuid(versionId)) return null;
  const actor = await leaveActorOf(await requireCompanyRole(["employee"]));
  try {
    return await ackHeartbeat(actor, versionId, pages);
  } catch (err) {
    if (err instanceof AccessError) return null;
    throw err;
  }
}

export async function acknowledgeAction(versionId: string): Promise<{ ok: true } | { ok: false; message: string }> {
  if (!uuid(versionId)) return { ok: false, message: "Cerere invalidă." };
  const actor = await leaveActorOf(await requireCompanyRole(["employee"]));
  const res = await acknowledge(actor, versionId);
  if (res.ok) refresh();
  return res;
}
