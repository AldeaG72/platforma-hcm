import {
  BarChart3, Bell, BookOpen, Briefcase, Building2, CalendarDays, CircleCheckBig, Clock, Contact, FileText, History, House,
  Inbox, LayoutDashboard, Network, Settings, SlidersHorizontal, Target, User, UserCog, Users, Wallet, type LucideIcon,
} from "lucide-react";
import type { NavIcon as NavIconName } from "@/lib/navigation";

export const NAV_ICONS: Record<NavIconName, LucideIcon> = {
  dashboard: LayoutDashboard, users: Users, calendar: CalendarDays, clock: Clock, sliders: SlidersHorizontal, wallet: Wallet,
  inbox: Inbox, file: FileText, book: BookOpen, check: CircleCheckBig, network: Network, chart: BarChart3, bell: Bell,
  settings: Settings, history: History, building: Building2, "user-cog": UserCog, briefcase: Briefcase, home: House, user: User, contact: Contact, target: Target,
};
