import { CalendarCheck, FileCheck2, ShieldCheck } from "lucide-react";

const POINTS = [
  { icon: FileCheck2, text: "Contracte, acte adiționale și adeverințe generate din modelele firmei." },
  { icon: CalendarCheck, text: "Concedii, pontaj și luna de salarizare, într-un singur loc." },
  { icon: ShieldCheck, text: "Datele fiecărei firme sunt izolate; acces pe roluri, cu verificare în doi pași." },
];

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <main className="grid min-h-screen lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <div className="flex flex-col px-6 py-8 sm:px-10">
        <div className="flex items-center gap-2.5">
          <span className="flex size-8 items-center justify-center rounded-md bg-primary text-sm font-bold text-primary-foreground shadow-xs">H</span>
          <span className="text-base font-semibold tracking-tight">Platforma HCM</span>
        </div>
        <div className="flex flex-1 items-center justify-center py-10">
          <div className="w-full max-w-sm animate-slide-up [&>div]:border-0 [&>div]:bg-transparent [&>div]:shadow-none [&>div>div]:px-0 [&_h2]:text-2xl [&_h2]:tracking-tight">{children}</div>
        </div>
        <p className="text-xs text-muted-foreground">Administrarea personalului · date protejate conform GDPR</p>
      </div>
      <aside className="relative hidden overflow-hidden border-l bg-sidebar lg:flex lg:flex-col lg:justify-end">
        <div
          aria-hidden="true"
          className="absolute inset-0 opacity-60 [background-image:radial-gradient(var(--border)_1px,transparent_1px)] [background-size:22px_22px]"
        />
        <div aria-hidden="true" className="absolute -right-24 -top-24 size-[28rem] rounded-full bg-primary/10 blur-3xl" />
        <div className="relative p-12 xl:p-16">
          <p className="max-w-md text-2xl font-semibold leading-snug tracking-tight">Tot ce ține de oameni, de la angajare la lichidare, fără hârtii pierdute.</p>
          <ul className="mt-8 grid max-w-md gap-4">
            {POINTS.map((p) => (
              <li key={p.text} className="flex gap-3 text-sm text-muted-foreground">
                <span className="flex size-8 shrink-0 items-center justify-center rounded-lg border bg-card text-primary shadow-xs">
                  <p.icon className="size-4" aria-hidden="true" />
                </span>
                <span className="pt-1.5">{p.text}</span>
              </li>
            ))}
          </ul>
        </div>
      </aside>
    </main>
  );
}
