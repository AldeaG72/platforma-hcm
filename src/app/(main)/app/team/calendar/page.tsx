import { AbsenceCalendar, monthBounds, validMonth } from "@/components/leave/leave-ui";
import { PageHeader } from "@/components/page-header";
import { leaveActorOf, requireCompanyRole } from "@/lib/viewer";
import { absences, teamMembers } from "@/server/leave";
import { listCompanyHolidays } from "@/server/holidays";
import { todayIso } from "@/server/personnel";

export const metadata = { title: "Calendarul echipei" };

export default async function TeamCalendarPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const viewer = await requireCompanyRole(["manager"]);
  const actor = await leaveActorOf(viewer);
  const today = todayIso();
  const month = validMonth((await searchParams).month, today);
  const { from, to } = monthBounds(month);
  const { members } = await teamMembers(actor, today);
  const people = [...new Map(members.map((m) => [m.personId, { id: m.personId, name: m.name }])).values()];
  const [rows, { holidays }] = await Promise.all([absences(actor, people.map((p) => p.id), from, to), listCompanyHolidays(viewer.companyId, Number(month.slice(0, 4)))]);
  return (
    <>
      <PageHeader title="Calendarul echipei" description="Concediile aprobate și cererile în așteptare ale echipei." />
      <AbsenceCalendar
        people={people}
        rows={rows.map((r) => ({ personId: r.personId, name: `${r.lastName} ${r.firstName}`, startDate: r.startDate, endDate: r.endDate, status: r.status, typeName: r.typeName, typeCode: r.typeKey === "cm" ? "A" : r.typeCode }))}
        month={month}
        today={today}
        baseHref="/app/team/calendar"
        holidays={holidays}
      />
    </>
  );
}
