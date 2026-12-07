# Jurnal de proiect — Platformă HCM

> Memoria proiectului între sesiuni. Se actualizează la finalul fiecărei sesiuni.

## Stare curentă

**Etapa 1 — Fundație: FINALIZATĂ.**
**Etapa 2 — Personal: FINALIZATĂ** (product owner-ul a cerut continuarea fără confirmare intermediară, cu raportare la final).
**Etapa 3 — Documente: FINALIZATĂ.**
**Etapa 4 — Concedii și contul de angajat: FINALIZATĂ.**
Urmează: **Etapa 5 — Pontaj și variabile.**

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

### 2026-12-07 — Sesiunea 2 (etapa 2)
- Model nou: `person`, `contract`, `contract_change`, `dependent`, `employee_document`, `document_category`, `work_schedule`, `import_batch` — toate cu RLS pe firmă + trigger care refuză legarea de date din altă firmă (`drizzle/0003_personnel_rls.sql`). Funcție SQL `subordinate_person_ids()` pentru vizibilitatea recursivă a managerilor (folosită din etapa 4).
- Validări: CNP (structură, dată, județ, cifră de control; data nașterii și genul extrase automat), IBAN (mod 97; banca dedusă din cod), cod COR (6 cifre), preavize, CO minim 20 zile.
- Perioada de probă calculată automat (maximul legal, zile calendaristice sau lucrătoare, cu sărbătorile firmei); HR poate pune mai puțin, nu mai mult.
- Fișa angajatului cu taburile Identitate · Contract · Organizare · Program · Concedii · Documente · Istoric + selector pe contract (cumul de funcții, reangajare).
- Modificarea contractului cu **dată de aplicare**: valoare veche → nouă, **numerotare AA automată pe contract**, aceeași dată = același act; modificări viitoare „programate” și aplicate automat la dată; avertizare dacă data e azi/în trecut; anulare modificare programată.
- Dosar: încărcare PDF/JPG/PNG/DOCX (max. 10 MB, tipul verificat din conținut), stocare privată cu nume aleatorii, descărcare doar cu **link semnat valabil 5 minute**, legat de utilizator + verificare sesiune și rol HR.
- Import Excel (model descărcabil cu liste derulante și rând exemplu; foi Angajați, Contracte, Persoane în întreținere), **verificare înainte de salvare** (erori pe foaie/rând, ce s-ar suprascrie, cercuri în ierarhie), salvare totul-sau-nimic; export în aceeași structură.
- Organigramă: vederi ierarhică / departamente și echipe / puncte de lucru / centre de cost, căutare, număr de oameni pe ramură, fișă scurtă, tipărire/PDF.
- Setări: tab nou „Programe de lucru” (fix / ture / individual). Panou HR: angajați activi + expirări în 60 de zile.
- CNP și IBAN apar mascate în jurnal (•••1234).
- Date fictive: Alfa – 27 de persoane (5 departamente, 2 niveluri de manageri, 2 străini, un cumul de funcții, un reangajat, istoric AA, o modificare programată, persoane în întreținere, un document); Beta – 3 persoane.
- Teste: 134 teste unitare/integrare (inclusiv izolare între firme pentru toate datele noi) + 22 teste în browser. Toate trec.

### 2026-12-07 — Sesiunea 3 (etapa 3)
- **Motor de modele** (.docx cu `{{câmpuri}}`, condiții, blocuri, bucle în tabele): `src/server/templates/render.ts`. Câmpurile sunt documentate în [`docs/TEMPLATE_FIELDS.md`](TEMPLATE_FIELDS.md).
- **Modele marcate:** contract individual de muncă (durată nedeterminată/determinată, telemuncă), act adițional compus din blocurile clauzelor modificate (salariu, funcție, loc de muncă, mod de lucru, program, durată, CO, preavize, alte clauze), decizia de încetare a suspendării (Word, după formatul deciziei de suspendare), dispoziția de încetare, nota de lichidare, notificarea de încetare în perioada de probă.
- **Generare:** platforma arată ce lipsește înainte de generare; câmpurile manuale (număr/dată decizie etc.) se completează în formular; înregistrare opțională în registru. Fișierul nu se păstrează: în jurnal rămân valorile și versiunea modelului; Word / PDF (LibreOffice) / previzualizare și tipărire se refac la cerere.
- **Evidența documentelor:** generat → „așteaptă copia semnată” (la prima descărcare) → „semnat” (scanul încărcat intră în dosar, categoria „Contracte și acte semnate”). Ecran nou **Documente** cu ce așteaptă semnătura și de când.
- **Modelele firmei:** HR poate încărca o versiune proprie (verificată: câmpuri necunoscute refuzate, cele obligatorii lipsă semnalate), activa o versiune anterioară, descărca modelul curent. Setări firmă → **Documente** (data plății salariului, metoda de plată, termen de contestare, emitent, SSM, valori implicite pentru telemuncă).
- **Suspendare** (temeiuri din listă sau text manual, suprapuneri refuzate, reluare) și **încetare** (temeiuri cu categoria pentru fluctuație, data propusă la demisie din preaviz, ultima zi lucrată, CO cuvenit/efectuat/de compensat, lichidare cu listă de verificare și debite, anulare dacă a fost introdusă greșit). La data încetării contractul devine încetat automat și contul de angajat pierde rolul; la data suspendării contractul apare „suspendat”. Reangajarea = contract nou pe aceeași persoană.
- **Registre** (contracte, intrări, ieșiri, adeverințe): număr propus = ultimul + 1, număr de pornire configurabil, avertizare la duplicat sau sub numărul de pornire (se poate confirma).
- **Import Excel:** foi noi **Modificări** (o modificare = marcă + dată; rândurile cu aceeași marcă și dată formează un singur act adițional), **Suspendări**, **Încetări** — pentru contracte existente sau create în același fișier. La verificare, platforma încearcă tot importul într-o tranzacție anulată și arată rândurile pe care le-ar refuza.
- Programele de lucru au acum ora de început/sfârșit, pauza și zilele (apar în contract).
- Date fictive noi: un concediu fără plată în curs, o suspendare încheiată, o demisie în preaviz, încetarea contractului vechi al reangajatului, registre cu înregistrări, valori pentru documente.
- Teste: 162 teste unitare/integrare (inclusiv izolare între firme pentru documente, suspendări, încetări, registre) + 28 teste în browser. Toate trec.

### 2026-12-07 — Sesiunea 4 (etapa 4)
- **Tipuri de concediu** (Setări firmă → Concedii): CO, CFP, CM, evenimente familiale (căsătorie, naștere/paternal, deces gr. 1 și 2, donare de sânge, căsătoria copilului) cu zilele prevăzute de lege, active/inactive și zile modificabile pe firmă; regula de rotunjire a CO cuvenit, termenul reportului, dacă se permite sold negativ.
- **Solduri CO:** drept anual proporțional cu perioada contractului din an, acumulat lunar („disponibil azi”), efectuat, în așteptare, report din anul anterior cu termen de expirare (setat de HR pe fișă sau calculat automat când anul anterior e cunoscut). Sold negativ: avertizare, nu blocare.
- **Flux de aprobare:** angajat → manager → HR (doi pași). HR poate decide și la pasul managerului (motivul rămâne în istoric). Nimeni nu își aprobă propria cerere. Suprapunerile sunt refuzate. HR poate înregistra concedii direct (aprobate).
- **Anulări:** angajatul își retrage o cerere în așteptare; pentru un concediu aprobat cere anularea (totală sau de la o dată), care trece prin aceleași aprobări; HR anulează direct, cu motiv. Zilele se recalculează.
- **Concediu medical:** seria și numărul certificatului, scanul obligatoriu (pentru angajat), originalul urmărit (termen: ziua 5 a lunii următoare; listă cu întârzieri la HR). Managerul vede doar „Absent”.
- **Cererile din modele:** CO, paternal, căsătorie (salariat / copil), deces, donare de sânge — generate de HR din cerere, cu datele completate automat și număr din registrul de intrări.
- **Contul de angajat** (creat de HR din fișă, cu invitație pe email): Acasă (sold, concedii planificate, cereri în așteptare), Cereri, Documente (copiile semnate), Profil (cu cerere de corectare către HR și export GDPR al datelor proprii), Colegi (contact de serviciu și „absent azi”).
- **Echipa mea** (manageri, deduși din ierarhie): echipa, cereri de aprobat (cu soldul după aprobare și colegii absenți în aceeași perioadă), calendarul echipei, alerte (final de probă / de contract în 45 de zile). Ce date vede managerul despre echipă se setează în Setări firmă → Vizibilitate manageri (regulă pe firmă + excepții pe manager).
- **HR → Concedii:** de aprobat, toate cererile (căutare, an), concedii medicale (originale lipsă), calendar lunar, cereri de corectare a datelor. Panoul HR arată numărul cererilor în așteptare și al originalelor CM lipsă.
- Date fictive noi: conturi de angajat (Dobre Alina – manager și angajat, Neagu Ioana, Barbu Cosmin – sold negativ, Iordache Florin – invitat), 15 cereri în toate stările, report care expiră curând, o cerere de corectare.
- Teste: 205 teste unitare/integrare (inclusiv 29 pentru concedii: acces pe roluri, aprobări, anulări, solduri, izolare între firme) + 34 teste în browser. Toate trec.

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
| Managerul este o **persoană** (nu un contract); ierarhia se construiește din contractele active | SPEC §2.2; un om cu două contracte poate avea doi manageri. |
| Câmpurile care cer act adițional: salariu, funcție/COR/tip, normă/ore, program, punct de lucru, mod de lucru, durată/final/temei, zile CO, preavize, tichet. Departament, echipă, centru de cost, manager: doar istoric, **fără AA** | Nu sunt clauze ale CIM. **De confirmat de product owner.** |
| Modificările programate se aplică la deschiderea ecranelor de personal (fără proces separat) | Simplu și suficient acum; la găzduire se poate adăuga un job zilnic. |
| Fișierele se păstrează pe disc privat (`STORAGE_DIR`); la găzduire se mută într-un serviciu de stocare criptat din UE | Același cod, altă destinație. |
| Datele importate peste un contract existent sunt **corecturi** (jurnalizate), nu modificări cu AA | Modificările cu dată de aplicare se importă prin foaia „Modificări”. |
| Documentele generate **nu se stochează**; se refac din valorile salvate + versiunea modelului | Fără copii necontrolate ale datelor personale; orice descărcare e identică cu originalul. |
| PDF prin **LibreOffice** pe server (`SOFFICE_PATH`); dacă lipsește, rămân Word și tipărirea din browser | Fidelitate bună la .docx, fără serviciu extern. |
| Statusul contractului (suspendat / încetat) se actualizează la deschiderea ecranelor, ca modificările programate | Același mecanism, fără proces separat. |
| La încetare, contul angajatului pierde rolul de angajat (dacă nu mai are alt contract activ); persoana și istoricul rămân | SPEC §6.5. |
| Registrul contractelor propune ca număr de înregistrare numărul contractului | **De confirmat.** |
| Acumularea CO: luna curentă se socotește întreagă | Angajatul vede ce poate lua în luna asta. **De confirmat.** |
| Reportul automat se calculează doar când anul anterior e cunoscut în platformă (drept, cereri sau contract început atunci); altfel 0 până îl setează HR | Evită un report nerealist la preluarea datelor. **De confirmat.** |
| Un concediu de odihnă nu poate trece dintr-un an în altul (se fac două cereri) | Soldul e pe an. **De confirmat.** |
| Concediile înregistrate de HR sunt aprobate direct | HR introduce de obicei concedii deja aprobate pe hârtie. **De confirmat.** |
| Zilele lucrătoare = luni–vineri fără sărbători, inclusiv pentru programele în ture/individuale, până la pontaj (etapa 5) | **De confirmat.** |
| Originalul certificatului medical: termen ziua 5 a lunii următoare | **De confirmat.** |
| Managerul vede concediul medical doar ca „Absent”; colegii văd doar contactul de serviciu și „absent” | Date de sănătate (GDPR art. 9). |
| Angajatul vede în Documente doar copiile semnate (și anexele propriilor cereri) | Dosarul complet rămâne la HR. **De confirmat.** |
| Blocul „puericultură” din cererea de concediu paternal e lăsat necompletat | Nu există încă evidența cursului. **De confirmat.** |

## Model de date adăugat (față de SPEC §5)
- `user.status` (invitat / activ / blocat / dezactivat), `user.is_platform_admin`.
- `company_user_role` (firmă, utilizator, rol).
- `invitation` (hash-ul tokenului, expirare, folosit / revocat), `login_throttle` (încercări greșite), `dev_email` (căsuța de test).
- `holiday_override` (corecții de calendar pe firmă: zi adăugată / sărbătoare scoasă, cu motiv).
- `audit_log`: firmă, cine, acțiune, entitate, rezumat, modificări `{câmp: {old, new}}`, IP, browser.
- Etapa 3: `document_template` (versiunile firmei), `document_setting`, `generated_document` (valori + versiune model + stare), `register` / `register_entry`, `suspension`, `termination` (cifrele de lichidare, debite, listă de verificare), `work_schedule.start_time/end_time/break_minutes/work_days`. Toate cu RLS + trigger care refuză legarea de date din altă firmă (`drizzle/0005_documents_rls.sql`).
- Etapa 2: `person.work_email/work_phone` (contact de serviciu, vizibil în organigramă), `person.user_id` (contul de angajat, etapa 4), `work_schedule`, `document_category.is_sensitive` (ascunse managerilor), `contract_change.status` (programată/aplicată) + `addendum_no`, `import_batch` (fișierul verificat, valabil o oră).
- Etapa 4: `leave_type`, `leave_setting`, `leave_entitlement` (report pe contract și an), `leave_request` (+ certificat medical, eveniment, anulare), `leave_request_event` (istoricul), `correction_request`, `manager_visibility`. RLS + trigger de firmă (`drizzle/0007_leave.sql`, `0008_leave_rls.sql`).
- Amânate: sporurile pe contract (etapa 3, odată cu modelele de act adițional), editarea listei de categorii de documente, organigrama „la o dată din trecut”, setările de vizibilitate pentru manageri (etapa 4).

## Observații din citirea specificației
1. **Trimitere greșită:** §6.1 pct. 5 trimite la „6.20” pentru exportul complet; corect e §6.21. Am presupus 6.21.
2. Modelele de contract, act adițional, dispoziție de încetare, notă de lichidare și notificare de probă au fost marcate în etapa 3; cererile de concediu în etapa 4 (maparea în `docs/TEMPLATE_FIELDS.md`, **de confirmat de product owner**). Nu există încă modele pentru CFP și concediu pentru studii; cererea de demisie din contul angajatului și documentele de luat la cunoștință rămân pentru etapa 7.
3. Decizia de încetare a suspendării exista doar ca PDF; am creat varianta Word după formatul deciziei de suspendare (**de verificat textul**).

## Întrebări deschise (pentru product owner)
- **Cine semnează „Se aprobă”** pe cereri? Cererea CO folosește `{{reprezentant_nume}}`; celelalte cereri de concediu folosesc `{{director_nume}}` + `{{manager_nume}}`.
- **Confirmare 2FA obligatoriu** pentru HR și administrator (implementat așa).
- **Perioada de probă la CIM determinat:** implementat ≤ 3 luni → 5 zile lucrătoare; > 3 și ≤ 6 luni → 15; > 6 luni → 30 (45 conducere). **Presupunere de confirmat:** conducere cu durată ≤ 6 luni → pragurile de la execuție.
- **Ce modificări cer act adițional** (vezi „Decizii luate”) — de confirmat.
- **Etapa 3:** lista temeiurilor de suspendare/încetare, numărarea preavizului la demisie, rotunjirea CO cuvenit la încetare, formularea clauzei „Modul de lucru”, numărul din registrul contractelor = numărul contractului (detalii în `docs/TEMPLATE_FIELDS.md`).
- **Etapa 4:** lista rudelor pentru deces gr. 1 / gr. 2 și pentru căsătoria copilului; regulile marcate „De confirmat” în „Decizii luate” (acumulare, report, CO peste an, zile lucrătoare la ture, termenul originalului CM).
- **Găzduirea unei versiuni de test online** (ex. Vercel regiunea Frankfurt + Supabase Frankfurt), ca product owner-ul să testeze fără instalare locală.
- Din SPEC §14: notificări, regula de rotunjire CO, numerele de pornire ale registrelor, băncile, furnizorul SMS, lista rudelor, accesul administratorului în producție.

## De făcut înainte de date reale (SPEC §15.4)
- [x] Izolare între firme testată
- [x] Rolul verificat pe server la fiecare pagină și acțiune
- [x] Limitarea încercărilor de autentificare
- [x] 2FA pentru HR și administrator
- [x] Jurnal de acces
- [x] Fișiere private cu URL-uri semnate (dosarul angajatului); documentele generate nu se stochează
- [ ] Criptare la stocare (configurare la găzduire) și HTTPS
- [ ] Backup automat
- [ ] Furnizor SMTP real pentru emailuri
- [ ] Reducerea accesului administratorului platformei (SPEC §14.9)
- [ ] Limitare globală a cererilor (rate limiting) într-o stocare comună, dacă rulează mai multe servere
- [ ] Revizie de securitate făcută de un specialist uman

## Urmează
Etapa 5 — Pontaj și variabile: generarea pontajului (cu concediile din etapa 4), ore introduse de manager + validare HR, export clasic și condică, tichete, variabilele lunii, decizie de primă. Zilele lucrătoare din programul de lucru vor intra și în calculul concediilor.
