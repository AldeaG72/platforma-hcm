import "server-only";
import { notFound } from "next/navigation";
import { getEmployee } from "@/server/personnel";

/** Loads an employee and one of their contracts for the contract sub-pages (404 if not in this company). */
export async function loadContract(companyId: string, personId: string, contractId: string) {
  if (!/^[0-9a-f-]{36}$/.test(personId) || !/^[0-9a-f-]{36}$/.test(contractId)) notFound();
  const employee = await getEmployee(companyId, personId);
  const contract = employee?.contracts.find((c) => c.id === contractId);
  if (!employee || !contract) notFound();
  return { employee, contract };
}
