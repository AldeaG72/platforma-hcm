# Jurnal de proiect — Platformă HCM

> Memoria proiectului între sesiuni. Se actualizează la finalul fiecărei sesiuni.

## Stare curentă

**Etapa 1 — Fundație: FINALIZATĂ (în așteptarea testării de către product owner).**
Urmează: **Etapa 2 — Personal** (persoană/contract, fișa angajatului, CNP, probă, istoric cu dată de aplicare, dosar documente, import Excel, organigramă ierarhică). Înainte de a începe: plan scurt, confirmat de product owner.

## Sesiuni

### 2026-12-07 — Sesiunea 1
- Specificația citită integral; observații și întrebări trimise (vezi mai jos).
- Product owner-ul a confirmat stack-ul tehnic, cele 7 etape și păstrarea codului pe GitHub (`AldeaG72/platforma-hcm`, privat).
- **Etapa 1 construită:**
  - Proiect Next.js 16 + TypeScript + Tailwind; componente UI în stil shadcn scrise local (registrul online era blocat de rețea).
  - PostgreSQL cu **Row Level Security**: rolul `hcm_app` (aplicația) nu poate vedea alte firme; contextul se setează per tranzacție (`src/db/context.ts`).
  - Autentificare (Better Auth): email + parolă, **invitație prin link (48 h, o singură folosire)**, **resetare parolă** (link 60 min), **blocare 15 min după 5 încercări greșite**, **2FA obligatoriu** (aplicație de autentificare + 10 coduri de rezervă) pentru HR și administrator, blocare/deblocare cont de către administrator.
  - Roluri verificate pe server la fiecare pagină și acțiune; meniuri pe rol (elementele din etapele viitoare apar gri, cu etapa).
  - Administrator platformă: Firme (creare, editare, dezactivare), invitare utilizatori HR, Utilizatori (blocare, retrimitere invitație), Jurnal global.
  - HR: Panou (provizoriu), Setări firmă (date firmă; structură: puncte de lucru, departamente, echipe, centre de cost; calendarul sărbătorilor legale cu corecții pe firmă), Jurnalul firmei.
  - Jurnal de acces: autentificări (reușite, eșuate, blocări), toate modificările cu valoare veche → nouă, roluri acordate/retrase. **Nu poate fi modificat** (permisiuni + trigger în baza de date).
  - Căsuță de email de test (`/dev/emails`) în locul trimiterii reale.
  - Date fictive (`npm run db:seed`): administrator, 2 firme, 3 utilizatori HR, structură.
- **Teste:** 100 de teste de logică și integrare (inclusiv 37 de teste de izolare între firme) + 15 teste end-to-end în browser, pe desktop și pe telefon. Toate trec.

## Decizii luate

| Decizie | Motiv |
|---|---|
| Next.js cu **Cache Components dezactivat** | Toate ecranele arată date personale ale unei firme; nu se păstrează nimic în cache între utilizatori (GDPR). |
| **Drizzle** + RLS, două roluri de bază de date (`hcm_owner`, `hcm_app`) | Izolarea pe firmă e garantată de baza de date, nu doar de cod. |
| **Better Auth** pentru autentificare | Bibliotecă matură: sesiuni, parole, resetare, 2FA. Invitațiile și blocarea după încercări greșite sunt implementate de noi. |
| **2FA obligatoriu** pentru HR și administrator (configurabil: `REQUIRE_2FA_FOR_PRIVILEGED`) | Propunerea din SPEC §6.19. **Product owner-ul nu a confirmat explicit**; se poate dezactiva dintr-o setare. |
| Sărbători legale **calculate local** (Codul muncii art. 139; Paștele ortodox prin algoritmul Meeus), cu corecții pe firmă | Fără dependență de un serviciu extern; aprobat de product owner. Boboteaza și Sf. Ioan (6 și 7 ianuarie) se aplică din 2024; Vinerea Mare din 2018. |
| Structura firmei: elementele nu se șterg, **se dezactivează** | Etapele următoare le vor referi (contracte, pontaj); istoricul rămâne corect. |
| CUI validat cu cifra de control | Regulă tehnică standard, nu de business. |
| Mesajul „cont dezactivat” apare doar la parolă corectă | Cine nu are parola nu află nimic despre cont. |
| Rolurile stocate: `hr`, `employee`; „manager” se va deduce din ierarhie (etapa 2) | Conform SPEC §2.2. |
| Furnizorul payroll (tabele, cont, acces pe clienți) se construiește în **etapa 6** | Rolul există deja în model și în meniuri. |

## Model de date adăugat (față de SPEC §5)
- `user.status` (invitat / activ / blocat / dezactivat), `user.is_platform_admin`.
- `company_user_role` (firmă, utilizator, rol).
- `invitation` (hash-ul tokenului, expirare, folosit / revocat), `login_throttle` (încercări greșite), `dev_email` (căsuța de test).
- `holiday_override` (corecții de calendar pe firmă: zi adăugată / sărbătoare scoasă, cu motiv).
- `audit_log`: firmă, cine, acțiune, entitate, rezumat, modificări `{câmp: {old, new}}`, IP, browser.

## Observații din citirea specificației
1. **Trimitere greșită:** §6.1 pct. 5 trimite la „6.20” pentru exportul complet; corect e §6.21. Am presupus 6.21.
2. **Modelul de contract nu are încă câmpuri** (e în `templates/originale_de_marcat/`). La fel: cererile de demisie/încetare, notificările de probă, dispoziția de încetare, nota de lichidare, cererile CFP/CS, documentele de angajare, regulamentul intern. Se marchează la etapa 3; product owner-ul confirmă maparea.
3. **Decizia de încetare a suspendării** există doar ca PDF; e nevoie de varianta Word.

## Întrebări deschise (pentru product owner)
- **Cine semnează „Se aprobă”** pe cereri? Cererea CO folosește `{{reprezentant_nume}}`; celelalte cereri de concediu folosesc `{{director_nume}}` + `{{manager_nume}}`.
- **Confirmare 2FA obligatoriu** pentru HR și administrator (implementat așa).
- **Perioada de probă la CIM determinat:** ≤ 3 luni → 5 zile lucrătoare; > 3 și ≤ 6 luni → 15; > 6 luni → 30 (45 conducere); conducere cu durată ≤ 6 luni → pragurile de la execuție. Necesar la etapa 2.
- **Găzduirea unei versiuni de test online** (ex. Vercel regiunea Frankfurt + Supabase Frankfurt), ca product owner-ul să testeze fără instalare locală.
- Din SPEC §14: notificări, regula de rotunjire CO, numerele de pornire ale registrelor, băncile, furnizorul SMS, lista rudelor, accesul administratorului în producție.

## De făcut înainte de date reale (SPEC §15.4)
- [x] Izolare între firme testată
- [x] Rolul verificat pe server la fiecare pagină și acțiune
- [x] Limitarea încercărilor de autentificare
- [x] 2FA pentru HR și administrator
- [x] Jurnal de acces
- [ ] Fișiere private cu URL-uri semnate (etapa 2, la dosarul angajatului)
- [ ] Criptare la stocare (configurare la găzduire) și HTTPS
- [ ] Backup automat
- [ ] Furnizor SMTP real pentru emailuri
- [ ] Reducerea accesului administratorului platformei (SPEC §14.9)
- [ ] Limitare globală a cererilor (rate limiting) într-o stocare comună, dacă rulează mai multe servere
- [ ] Revizie de securitate făcută de un specialist uman

## Urmează
Etapa 2 — Personal, după testarea etapei 1 de către product owner.
