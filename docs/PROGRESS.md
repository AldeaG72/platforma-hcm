# Jurnal de proiect — Platformă HCM

> Memoria proiectului între sesiuni. Se actualizează la finalul fiecărei sesiuni.

## Stare curentă

**Etapa 0 — Pregătire (în curs).** Specificația (`docs/SPEC.md`) a fost citită integral. Nu s-a scris încă cod de aplicație: conform SPEC §4 și §15.1, stack-ul și planul de etape trebuie confirmate de product owner înainte de etapa 1.

## Sesiuni

### 2026-12-07 — Sesiunea 1
- Structură proiect: `docs/SPEC.md`, `templates/` (16 modele cu câmpuri `{{...}}`), `templates/originale_de_marcat/` (18 drafturi fără câmpuri).
- Inventar câmpuri din modele (va fi detaliat în `docs/TEMPLATE_FIELDS.md` la etapa 3).
- Listă de observații și întrebări trimisă product owner-ului (mai jos).

## Propunere tehnică (de confirmat)

| Zonă | Propunere | De ce |
|---|---|---|
| Aplicație | Next.js (App Router) + TypeScript, shadcn/ui + Tailwind | conform SPEC §4 |
| Bază de date | PostgreSQL; în dezvoltare local (Docker), în producție Postgres gestionat în UE (ex. Supabase Frankfurt) | conform SPEC §4 |
| ORM | **Drizzle** (nu Prisma) | suport mai bun pentru Row Level Security și SQL explicit |
| Izolare firme | `company_id` pe fiecare tabel + RLS; fiecare cerere setează firma curentă în tranzacție | dublă protecție: cod + bază de date |
| Autentificare | **Better Auth** (bibliotecă matură, open-source) — invitații, parolă, resetare, 2FA (TOTP), plugin telefon/SMS pentru mai târziu | Lucia nu mai e întreținută; Auth.js nu are 2FA/telefon nativ |
| Emailuri (dezvoltare) | Mailpit local — emailurile de invitație/resetare se văd într-o căsuță de test, nu pleacă nicăieri | fără date reale |
| Sărbători legale | calculate local după Codul muncii art. 139 (inclusiv Paștele și Rusaliile ortodoxe) + corecție manuală pe firmă | fără dependență de un serviciu extern |
| Documente | docxtemplater (`{{ }}`), PDF prin LibreOffice headless | conform SPEC §4 |
| Teste | Vitest (logică + izolare firme pe bază reală), Playwright (fluxuri) | conform SPEC §4 |

## Observații din citirea specificației

1. **Trimitere greșită:** §6.1 pct. 5 trimite la „secțiunea 6.20” pentru exportul complet; exportul complet e §6.21 (6.20 = Alerte). Presupun 6.21.
2. **Modelul de contract nu are încă câmpuri:** §10 îl dă ca model principal, dar e în `originale_de_marcat/` (cu „.....”). La fel: cererile de demisie/încetare, notificările de probă, dispoziția de încetare, nota de lichidare, cererea CFP/CS, documentele de angajare, regulamentul intern. Le marchez eu la etapa 3; product owner-ul confirmă maparea.
3. **Decizie încetare suspendare** există doar ca PDF — e nevoie de varianta Word.
4. **Cine aprobă pe cereri:** Cererea CO folosește `{{reprezentant_nume}}`; celelalte cereri de concediu folosesc `{{director_nume}}` + `{{manager_nume}}`. De clarificat care e regula.
5. **2FA:** SPEC §6.19 spune „recomandat (obligatoriu, propunere)”. Propunere: obligatoriu pentru HR și administrator.
6. **Perioada de probă la CIM determinat:** interpretez „între 3 și 6 luni” ca: ≤ 3 luni → 5 zile; > 3 și ≤ 6 luni → 15 zile; > 6 luni → 30 (45 conducere). Conducere cu durată ≤ 6 luni → aceleași praguri ca execuția. De confirmat.

## Decizii luate
_(niciuna încă — se completează după confirmarea product owner-ului)_

## Întrebări deschise
- Confirmare stack (tabelul de mai sus).
- Confirmare MVP și ordinea etapelor (SPEC §15.1, §14.1).
- Unde se păstrează codul (depozit GitHub) — mediul de lucru e temporar.
- Punctele 4, 5, 6 din „Observații”.
- Restul deciziilor din SPEC §14 — nu blochează etapa 1.

## Urmează
Etapa 1 — Fundație (după confirmare).
