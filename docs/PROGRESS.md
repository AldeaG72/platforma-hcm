# Jurnal de proiect — Platformă HCM

> Memoria proiectului între sesiuni. Se actualizează la finalul fiecărei sesiuni.

## Stare curentă

**Etapa 1 — Fundație: FINALIZATĂ.**
**Etapa 2 — Personal: FINALIZATĂ** (product owner-ul a cerut continuarea fără confirmare intermediară, cu raportare la final).
**Etapa 3 — Documente: FINALIZATĂ.**
**Etapa 4 — Concedii și contul de angajat: FINALIZATĂ.**
**Etapa 5 — Pontaj și variabile: FINALIZATĂ.**
**Etapa 6 — Payroll și solicitări: FINALIZATĂ.**
**Etapa 7 — Analiză (panou HR, rapoarte, alerte, documente de luat la cunoștință, export complet): FINALIZATĂ.**
Toate cele 7 etape din SPEC §15.1 sunt construite. Urmează lista „De făcut înainte de date reale” și răspunsurile la întrebările deschise.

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

### 2026-12-07 — Sesiunea 5 (etapa 5)
- **Programe de lucru cu model** (Setări firmă → Programe de lucru): programul fix are zilele săptămânii bifate; turele au un ciclu repetitiv (o zi pe rând: „07:00-19:00”, „12”, „L”) și data primei zile din ciclu; programul individual se completează lunar, în pontaj (ore planificate + interval pe fiecare zi).
- **Calculul concediilor folosește programul:** CO și celelalte concedii în zile lucrătoare se numără pe zilele din program (la ture: doar zilele de tură). Programul individual necompletat → luni–vineri.
- **Pontajul** (HR → Pontaj): generat automat pe lună din program, contract (început, sfârșit, transfer între departamente din istoric), concedii aprobate, sărbători legale și suspendări (coduri CO, CM, CFP, SL, CIC, M, FP, ST, SUS…). Orele de noapte (22–06) și cele din weekend / sărbătoare se calculează din interval. Se regenerează cât timp luna e deschisă, fără să piardă ce s-a introdus manual. Filtru pe departament, avertizări (ex. program individual necompletat), totaluri pe angajat.
- **Ore și absențe** (Echipa mea): managerul vede pontajul subordonaților (nu și pe al lui) și introduce absențe nemotivate, ore suplimentare (plătite / compensate cu timp liber), ore de noapte, de weekend și observații. Orele lucrate și intervalul le modifică doar HR.
- **Validare HR:** HR validează luna (cu lista avertizărilor înainte); după validare managerii nu mai pot modifica, iar HR corectează doar cu motiv — corecturile rămân în istoric și apar în lista „Corecturi după validare”. Fiecare modificare are istoric (cine, când, ce câmp, vechi → nou).
- **Exporturi** (Excel și PDF): pontajul clasic (o linie pe angajat, coduri pe zile, totaluri), condica de prezență (o foaie pe angajat, intrare/ieșire, cu sau fără coloana de semnătură), tichetele de masă (zile efectiv lucrate × valoarea nominală din contract). Exportul se face pe firmă, pe departament sau pe angajat; fiecare export e trecut în jurnal.
- **Variabilele lunii** (HR → Variabilele lunii): prime, bonusuri, alte venituri, avansuri, popriri, alte rețineri pe contract și lună; adăugare manuală, import din modelul Excel (cu listă de tipuri; se importă toate rândurile sau niciunul, cu erorile pe rând), export Excel. Tipurile se configurează în Setări firmă → Variabile (venit / reținere, dacă intră în decizia de primă).
- **Decizia de primă:** generată din variabilele marcate, cu număr și dată introduse de HR (modelul `Decizie_prima.docx`).
- Panoul HR arată starea pontajului pentru luna trecută și luna curentă.
- Date fictive noi: ciclul turelor la depozit (12 h zi / 12 h noapte / 2 zile libere), tipurile de variabile și 5 variabile în luna curentă (prime, bonus, avans, poprire).
- Teste: 239 teste unitare/integrare (inclusiv 18 pentru logica pontajului și 16 pentru servicii: generare, ture, scope manager, validare, corecturi, exporturi, variabile, import, decizie, izolare între firme) + 41 teste în browser (7 noi pentru etapa 5). Toate trec.

### 2026-12-08 — Sesiunea 6 (etapa 6)
- **Furnizor payroll** (Administrare platformă → Furnizori payroll): firmă externă de salarizare cu utilizatorii ei (invitați, cu autentificare în doi pași obligatorie) și firmele client (o firmă are cel mult un furnizor). Utilizatorul furnizorului vede doar „Clienții mei” și, pentru fiecare client, luna de salarizare și solicitările trimise la outsourcing; accesul se verifică pe server la fiecare pagină, acțiune și descărcare. Dacă firma nu mai e client, furnizorul o pierde imediat.
- **Luna de salarizare** (HR → Luna de salarizare; furnizor → client): începe când HR validează pontajul. Etape: pontaj validat → pachet descărcat de furnizor → stat încărcat → aprobat (sau returnat furnizorului cu mesaj).
- **Pachetul lunii (ZIP):** pontaj clasic și condică, tichete de masă, variabilele lunii, decizia de primă (dacă a fost generată), modificările lunii (Excel + documentele semnate), concediile medicale (Excel + certificatele).
- **Statul de plată:** pe modelul platformei (Excel cu rândurile angajaților din lună, salariul de bază din profil și un rând exemplu). La încărcare: erorile de identificare blochează încărcarea (marcă inexistentă, CNP care nu corespunde, lună greșită, rânduri duble); diferențele se arată HR înainte de aprobare (sumele care nu se leagă, salariul de bază diferit de profil, angajați lipsă). Se păstrează versiunile; după aprobare statul e final. Export Excel al statului.
- **Fluturași și documente pe angajat:** furnizorul sau HR încarcă mai multe PDF-uri sau un ZIP; fiecare fișier se atribuie după marca de la începutul numelui (sau CNP). Cele nepotrivite rămân nepublicate și se pot atribui manual sau șterge. La publicare, angajatul le vede la Documente.
- **Fișierul pentru bancă** (doar HR, doar din statul aprobat): nume și IBAN din profil, suma = rest de plată; angajații fără IBAN valid sunt listați separat. Deocamdată formatul generic CSV.
- **Mesaje pe lună** între HR și furnizor.
- **Solicitări de documente** (angajat → Solicitări; HR → Solicitări): angajatul alege documentul, scopul, perioada, numărul de exemplare și urmărește stadiul. HR are un tablou pe coloane (nouă → la outsourcing → de verificat → de înregistrat și semnat → finalizată) cu vechimea fiecărei cereri. Traseu „doar HR”: HR generează adeverința din model (cu număr din registrul de adeverințe), o semnează și încarcă scanul. Traseu „cu outsourcing”: furnizorul încarcă documentul, HR îl verifică (sau îl returnează), îl înregistrează, îl semnează și încarcă scanul. Angajatul găsește documentul la Documente. Tipurile se configurează în Setări firmă → Solicitări.
- Panoul HR: starea lunii de salarizare și numărul de solicitări noi / de verificat / de semnat.
- Date fictive noi: furnizorul „Gamma Payroll SRL” (contabil@gamma.test) pentru Alfa și Beta, trei solicitări în stadii diferite.
- Teste: 267 teste unitare/integrare (15 pentru logica payroll, 13 pentru servicii: furnizorul vede doar clienții, pachet, stat cu erori/diferențe, returnare și aprobare, fișier bancă, fluturași, ambele trasee de solicitare, izolare inclusiv în baza de date) + 49 teste în browser (8 noi pentru etapa 6: furnizorul descarcă pachetul și încarcă statul, HR îl returnează și apoi îl aprobă, fișierul bancă, fluturașii potriviți după marcă și văzuți de angajat, ambele trasee de solicitare, acces interzis pentru angajat și pentru o firmă care nu mai e client, izolare Alfa/Beta). Toate trec.

### 2026-12-08 — Sesiunea 7 (etapa 7)
- **Documente de luat la cunoștință** (HR → Documente de luat la cunoștință): HR publică un PDF sau Word (instruire SSM, regulament intern, politică), pentru toată firma sau doar pentru anumite departamente. Paginile se transformă în imagini la încărcare (merge și pe telefon). Angajatul îl găsește în cont (Documente + avertizare pe Acasă); butonul „Am luat la cunoștință” devine activ doar după ce a parcurs **toate paginile** și a stat **minimum 30 de secunde** — timpul se măsoară pe server, nu în browser. Se păstrează data, ora, IP-ul, browserul, timpul petrecut și versiunea. La o **versiune nouă** se cere o nouă confirmare. HR vede cine a confirmat și cine nu (filtru „neconfirmați”), poate retrage sau republica un document.
- **Alerte** (HR → Alerte): un singur ecran, cu nivel (depășit / urgent / în curând) și filtru pe tip: final de probă, acte de identitate și permise (cu 60 de zile înainte, urgente cu 30), documente cu termen (fișa de aptitudine; o copie nouă o înlocuiește pe cea veche), contracte determinate, acte adiționale programate, documente care așteaptă copia semnată, originale CM lipsă după termen, documente de luat la cunoștință neconfirmate, solduri CO negative, zile reportate care expiră. **Managerul** (Echipa mea → Alerte) vede doar echipa lui și doar probe, contracte care se termină, documente cu termen (fără titlu) și confirmări lipsă — nu acte de identitate, salarii sau date medicale.
- **Rapoarte Excel** (HR → Rapoarte): registrul angajaților activi la o dată, fluctuația pe perioadă (voluntare / inițiate de angajator / de drept, pe departamente și pe vechime, rata pe efectivul mediu), absenteism și concedii pe an (CO cuvenit / reportat / efectuat / rămas pentru provizion, CM, CFP, nemotivate), pontaj și ore suplimentare pe lună, demografie (vârstă, gen, educație, vechime, departamente), expirări, istoricul modificărilor de contract, lista solicitărilor, confirmările de luat la cunoștință. Fiecare export apare în Jurnal.
- **Panou HR personalizabil** (Panou → Personalizează panoul): 18 elemente la alegere (bife), ordonate prin tragere cu mouse-ul sau săgeți, tip de grafic (bare / linie / plăcintă unde are sens), perioada (luna aceasta / anul acesta / ultimele 12 luni, schimbabilă și direct pe panou). Fiecare element are export Excel cu datele din spate. „Salvează ca panou implicit al firmei” — îl primesc utilizatorii HR care nu și-au personalizat panoul. Elemente: angajați activi, fluctuație, cereri în așteptare, alerte, cine lipsește azi, documente fără copie semnată, starea pontajului, angajări și plecări, efectiv în timp, concedii pe lună, distribuție pe departamente / puncte de lucru / mod de lucru, vârstă, vechime, solduri CO negative, cost pe departament și pe centru de cost.
- **Export complet** (Setări firmă → Export complet): arhivă ZIP cu Excelul în structura importului (se poate reimporta), confirmările de luat la cunoștință și toate documentele din dosare, câte un folder pe angajat, pe categorii. Exportul apare în Jurnal.
- Date fictive noi: „Instruire SSM periodică 2026” (16 confirmări; Ioana Neagu și Cosmin Barbu nu au confirmat), „Regulament intern” cu versiunea 2 publicată recent (o parte au confirmat doar versiunea 1), un act adițional programat pentru Ioana Neagu.
- Teste: 323 teste unitare/integrare (noi: alerte, rapoarte, panou, export complet, documente de luat la cunoștință; izolare între firme pentru fiecare) + 55 teste în browser (6 noi pentru etapa 7: angajatul citește documentul SSM — butonul se activează după toate paginile și 30 s, HR vede confirmarea și alertele, managerul doar alertele echipei, raport Excel trecut în jurnal, personalizarea panoului și exportul unui element, exportul complet ZIP, acces interzis pentru angajat). Toate trec.


### 2026-12-08 — Ajustări după etapa 7 (cerute de product owner)
- **Pragurile alertelor setabile de HR:** Setări firmă → Alerte; pentru fiecare tip: cu câte zile înainte apare și când devine urgentă, pornit/oprit; se aplică imediat la HR, manageri și în panou; modificarea se trece în jurnal.
- **Managerul vede doar ce e legat de el și de subordonații lui** (direcți și indirecți): alertele proprii (marcate „(dvs.)”, cu legătură spre contul propriu) și ale echipei, după regulile din Vizibilitate manageri.
- **Costul pe departament / centru de cost:** cost de bază (salarii de bază) și cost real (din statele aprobate), două bare pe fiecare rând, tabel și Excel cu ambele coloane, notă cu lunile folosite.
- Termenul de ștergere a datelor rămâne de discutat separat.


### 2026-12-08 — Versiunea de test online (Vercel + Supabase)
- Baza de date: proiect Supabase „platforma-hcm-test” (Frankfurt, plan gratuit). Proiectul „lidpass-staging” a fost pus pe pauză (limita de 2 proiecte gratuite active), cu acordul product owner-ului.
- Aplicația: proiect Vercel „platforma-hcm”, legat de GitHub; fiecare push pe `main` publică automat.
- La publicare (`scripts/deploy-db.ts`, din `vercel.json`): se aplică migrațiile; datele fictive se încarcă **doar dacă baza e goală** și doar cu `TEST_SEED=1`.
- Roluri în baza de date: `hcm_owner` (structura) și `hcm_app` (aplicația, fără ocolirea RLS), prin pooler-ul Supabase, cu conexiune criptată.
- Doar pentru versiunea de test: 2FA nu e obligatoriu (`REQUIRE_2FA_FOR_PRIVILEGED=false`); căsuța de email de test (`/dev/emails`) e deschisă doar administratorului platformei (`TEST_MAILBOX=1`); fișierele încărcate stau în `/tmp` și nu sunt permanente; lipsesc `pdftoppm` și LibreOffice (paginile documentelor de luat la cunoștință și PDF-urile generate).
- **Înainte de date reale:** stocare permanentă a fișierelor, SMTP real, 2FA obligatoriu, verificarea certificatului bazei de date, fără `TEST_SEED` / `TEST_MAILBOX`.

### 2026-12-08 — Audit funcțional și corecturi
Audit complet: 493 de pagini pe 6 roluri, 134 de descărcări și fluxul unei firme noi, create de la zero. Raportul este în `docs/AUDIT-2026-12-08.md`. Au fost corectate toate punctele lui:
- **Admin:** coloana „Utilizatori HR” numără corect; lista de utilizatori arată și rolurile „Manager” (rezultat din subordonați) și „Furnizor payroll”.
- **Furnizor payroll:** vede doar solicitările pe care HR i le-a trimis efectiv. Una respinsă direct de HR nu mai ajunge la el (GDPR).
- **Lichidare la încetare:** precompletează CO efectuat și planificat, zilele reportate, CFP și CM din concediile aprobate.
- **Registrul „Numere contracte”:**
  - se completează automat la fiecare contract nou (formular, contract nou, import Excel);
  - migrarea 0018 a adăugat contractele existente;
  - la generarea contractului din model, documentul se leagă de intrarea deja creată, fără duplicat.
- **Fișa angajatului:**
  - arată de la început ce lipsește pentru generarea contractului;
  - avertizează când contractul nu are program de lucru;
  - selectorul de ani din „Concedii” nu mai merge înainte de angajare, iar cererile se filtrează pe anul ales.
- **Firmă nouă:**
  - primește automat programul „L–V 8 ore” (09:00–17:30, pauză 30 min), de confirmat;
  - la contract nou, dacă există un singur program sau un singur punct de lucru, acesta e propus.
- **Pontaj și alerte:**
  - avertizare pentru contractele fără program de lucru;
  - alertă nouă „Program de lucru lipsă sau necompletat” (inclusiv programul individual necompletat pe luna curentă), pentru HR și manager.
- **Salarizare:**
  - se deschide implicit pe luna trecută (luna care se plătește acum), la HR și la furnizor;
  - dacă furnizorul nu a descărcat pachetul, încărcarea statului și aprobarea afișează un avertisment. **De confirmat:** avertisment sau blocare.
- **Panoul HR:** „Angajați activi” numără persoane, cu numărul de contracte alături.
- **Contract din model:** denumirea ocupației COR se propune din ultima denumire folosită pentru același cod, altfel din funcție.
- **Texte:** au fost scoase textele rămase de la dezvoltare („etapa 2/4/5”, „până atunci, manual”).
- **Date de test:**
  - statele aprobate au CAS, CASS, impozit, net și rest de plată (fictive, simplificate);
  - pachetul este descărcat înainte de încărcarea statului, iar statul este încărcat înainte de aprobare;
  - fluturașii sunt publicați la angajați;
  - istoricul cererilor de concediu are date realiste.
- **Descărcări vizibile:** toate linkurile de descărcare (adeverințe, documentul furnizorului, documentul semnat, fluturași, modele, exporturi Excel, versiuni de modele și de documente de luat la cunoștință, dosarul angajatului) sunt acum butoane cu iconiță (`DownloadButton`). Pe solicitare, documentul de semnat se descarcă direct din „Pasul următor”, iar după finalizare apare „Descarcă documentul semnat”. Online, unde conversia PDF nu e disponibilă, „Descarcă PDF” deschide versiunea de printat (Salvează ca PDF).
- **Limitare cunoscută a versiunii online:** fișierele (fluturași, fișa de aptitudine) sunt create la build în `/tmp` și nu există la rulare, deci descărcarea lor online dă eroare. Înainte de date reale trebuie o stocare de fișiere persistentă (ex. Supabase Storage).

### 2026-12-08 — Redesign și funcții noi (branch `redesign/ui`)
Branch separat; `main` rămâne neschimbat până la acordul product owner-ului.
- **Redesign (doar interfață, fără schimbări de logică sau API):**
  - tokeni de design: albastru „ink” ca culoare principală, neutre calde, fontul Inter, mod luminos și întunecat;
  - componente în stilul shadcn (butoane, carduri, badge-uri, meniuri, dialoguri, tooltip-uri, notificări toast);
  - meniu lateral pliabil, pe grupuri și cu iconițe; căutare Ctrl/⌘K; clopoțel cu alerte; meniul contului cu alegerea temei;
  - panou cu rând de indicatori; lista de angajați cu coloane alese, sortare, filtre și avatare; fișa angajatului; ecranul de autentificare împărțit în două;
  - pagină de eroare prietenoasă. **Fără** schelet de încărcare pe tot grupul: streaming-ul făcea ca paginile inexistente / din altă firmă să răspundă 200 în loc de 404.
  - Pozele Unsplash nu sunt încă puse: conectorul Unsplash cere confirmarea adresei de email a contului.
- **Funcții noi (comparația cu Global Records):**
  - **Date lipsă** (element de panou): angajați activi fără CNP, act de identitate, adresă, IBAN, program, departament, manager, cod COR sau contact de urgență; doar ce lipsește, niciodată valorile. Lista câmpurilor **de confirmat**.
  - **Închiderea pontajului pentru manageri:** HR alege ziua din luna următoare (1–28, Setări → Programe de lucru); de atunci managerii nu mai pot modifica luna, HR da. Validarea rămâne a HR.
  - **Calendarul concediilor:** coduri și culori pe tip (CO, CM, CFP, evenimente), sărbători marcate, rând „Absenți” pe zile; la HR filtru pe departament și „doar cei cu absențe”. Managerii văd CM ca „A” (absent).
  - **Zile de naștere și aniversări în firmă:** doar cu acordul persoanei (Profilul meu, se poate retrage, jurnalizat); ziua și luna, fără an; card pe pagina angajatului (14 zile) și element de panou HR (30 de zile).
  - **Indicatori noi pe panou:** absenteism medical (zile CM / zile calendaristice ale efectivului, **de confirmat** formula), vechime și vârstă medie, angajați în perioada de probă.
  - **Evaluarea performanței:** HR pornește o evaluare (perioadă, termen, criterii, scală 1–5) pentru contractele active în perioadă, evaluator = managerul din contract (HR îl poate schimba); angajatul face autoevaluarea, evaluatorul dă note, calificativ general, comentariu și obiective; angajatul confirmă că a citit. Fiecare parte devine vizibilă celuilalt doar după trimitere. Export Excel, închidere de HR, jurnal. Criteriile implicite, scala și fluxul sunt **de confirmat**.
- Migrări: 0019–0020 `timesheet_setting` (+RLS), 0021 `person.celebrations_consent`, 0022–0023 `evaluation_cycle`, `evaluation` (+RLS). Atenție: migrarea 0018 avea un `when` scris de mână în viitor; migrările noi au `when` ulterior, altfel drizzle le sare.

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
| Zilele lucrătoare pentru concedii = zilele din programul angajatului (fix: zilele bifate fără sărbători; ture: zilele de tură; individual necompletat: luni–vineri) | Etapa 5. Previzualizarea din formularul de cerere numără încă luni–vineri; numărul calculat pe server e cel valabil. **De confirmat.** |
| Originalul certificatului medical: termen ziua 5 a lunii următoare | **De confirmat.** |
| Managerul vede concediul medical doar ca „Absent”; colegii văd doar contactul de serviciu și „absent” | Date de sănătate (GDPR art. 9). |
| Angajatul vede în Documente doar copiile semnate (și anexele propriilor cereri) | Dosarul complet rămâne la HR. **De confirmat.** |
| Blocul „puericultură” din cererea de concediu paternal e lăsat necompletat | Nu există încă evidența cursului. **De confirmat.** |
| Codurile din pontaj se scriu doar pe zilele din program (CM nu apare în weekend la programul fix) | **De confirmat.** |
| Precedență: în afara contractului → suspendare → concediu în zile calendaristice (CM) → SL (program fix) → concediu în zile lucrătoare → lucrat | CM are prioritate față de sărbătoare; SL față de CO. **De confirmat.** |
| Coduri suspendare: creșterea copilului → CIC, copil bolnav → CM, CFP → CFP, formare → FP, maternitate → M, șomaj tehnic → ST, alte → SUS | **De confirmat.** |
| Part-time pe ture: lucrează proporțional din fiecare tură (ore tură × ore contract / 8) | **De confirmat.** |
| Departamentul pe zi vine din istoricul contractului; programul și orele pe zi folosesc valorile curente | Simplificare. **De confirmat.** |
| Tichetele = zile efectiv lucrate (cu ore > 0), doar dacă contractul are valoare nominală | **De confirmat.** |
| Managerul nu își vede/completează propriul pontaj; poate pune doar codul NE (nu și alte absențe) | Absențele motivate vin din concedii. **De confirmat.** |
| Decizia de primă nu se stochează și nu primește număr din registru (numărul îl scrie HR) | **De confirmat.** |
| Tipurile implicite de variabile: Primă, Bonus de performanță (în decizia de primă), Alte venituri, Avans, Poprire, Altă reținere | **De confirmat.** |
| Exportul PDF al pontajului / condicii se face cu LibreOffice pe server | Fără LibreOffice, exportul PDF arată o eroare; Excel merge oricum. |
| Furnizorul payroll este o organizație la nivel de platformă; o firmă are cel mult un furnizor; utilizatorii furnizorului au 2FA obligatoriu | **De confirmat.** |
| Luna de salarizare începe la validarea pontajului; statul se poate încărca oricând până la aprobare (și de HR, dacă firma nu are furnizor) | **De confirmat.** |
| Verificări stat: identificarea blochează încărcarea; sumele (±1 leu), salariul de bază și angajații lipsă sunt doar diferențe arătate HR | Formulele (brut − CAS − CASS − impozit = net; net − rețineri = rest de plată; brut + CAM = cost total) sunt **de confirmat** (ex. tichetele în baza de impozitare). |
| Modelul de stat vine precompletat cu salariul de bază din profil | Furnizorul îl verifică cu datele lui. **De confirmat.** |
| Fluturașii se potrivesc după marca de la începutul numelui fișierului (apoi CNP) | **De confirmat** convenția de denumire cu furnizorul real. |
| Fișierul bancă: doar formatul generic CSV (nume fără diacritice; IBAN; sumă; detalii) | Băncile reale — decizie deschisă (SPEC §14.4); se adaugă câte un format nou. |
| Solicitări: angajatul poate anula doar cât e „nouă”; furnizorul vede doar solicitările cu outsourcing, după validarea HR | **De confirmat.** |
| Tipurile implicite de solicitări: adeverință de salariat (doar HR, din model), de venit, pentru medic, stagiu de cotizare, vechime, extras REGES (cu outsourcing) | **De confirmat.** |
| Documente de luat la cunoștință: țintire pe departamente (niciunul bifat = toți angajații activi); timpul minim 30 s se măsoară pe server din semnale la 5 s (max. 15 s socotite per semnal); maximum 80 de pagini | **De confirmat.** |
| Un document retras își păstrează confirmările; la o versiune nouă confirmările vechi rămân în istoric, dar angajatul trebuie să confirme din nou | **De confirmat.** |
| Alertele se calculează din date la fiecare afișare; nu se „închid” manual — dispar când datele sunt corectate | **De confirmat** dacă HR vrea să poată amâna/ascunde o alertă. |
| Pragurile alertelor se setează de HR pe fiecare firmă (Setări → Alerte): cu câte zile înainte apare fiecare alertă și când devine urgentă, plus pornit/oprit pe tip; implicit 60/30 acte, 45/15 probă și contracte, 30/7 acte adiționale, copia semnată urgentă după 14 zile | Cerut de product owner (2026-12-08). Valorile implicite **de confirmat**. |
| Alertele managerului: doar despre el (toate alertele lui, cu legătură spre contul propriu) și despre subordonații lui direcți și indirecți; despre echipă vede probe, contracte care se termină, documente cu termen (fără titlu), acte adiționale (fără sumă), confirmări lipsă, solduri CO; actele de identitate și originalele CM doar dacă HR le-a permis în Vizibilitate manageri; salariile doar cu permisiune | Cerut de product owner (2026-12-08). Minimizarea datelor (GDPR). |
| Rapoarte: „activ la o dată” = contract început și fără încetare la acea dată (data încetării = prima zi fără contract); rata fluctuației = ieșiri / media efectivului de la începutul și sfârșitul perioadei | **De confirmat.** |
| Raportul de concedii arată zile; valoarea provizionului în bani se calculează din statele aprobate (nu din platformă) | Conform SPEC §6.17. |
| Panou: costul pe departament / centru de cost arătat în două feluri: **cost de bază** = suma salariilor de bază din profil (lunar) și **cost real** = costul total angajator (inclusiv CAM) din statele aprobate ale perioadei, media lunară, grupat după departamentul / centrul de cost actual al contractului; pentru „luna aceasta” costul real vine din ultimul stat aprobat; graficele în timp arată ultimele 6 luni | Cerut de product owner (2026-12-08). Gruparea după structura actuală **de confirmat**. |
| Panoul implicit al platformei (pentru firmele care nu și-au setat unul): 11 elemente | **De confirmat** lista. |
| Exportul complet se face de HR, în memorie (potrivit pentru firme mici și medii); dezactivarea contului și ștergerea datelor rămân la administratorul platformei | Termenul de ștergere se discută separat, ulterior (product owner, 2026-12-08). |

## Model de date adăugat (față de SPEC §5)
- `user.status` (invitat / activ / blocat / dezactivat), `user.is_platform_admin`.
- `company_user_role` (firmă, utilizator, rol).
- `invitation` (hash-ul tokenului, expirare, folosit / revocat), `login_throttle` (încercări greșite), `dev_email` (căsuța de test).
- `holiday_override` (corecții de calendar pe firmă: zi adăugată / sărbătoare scoasă, cu motiv).
- `audit_log`: firmă, cine, acțiune, entitate, rezumat, modificări `{câmp: {old, new}}`, IP, browser.
- Etapa 3: `document_template` (versiunile firmei), `document_setting`, `generated_document` (valori + versiune model + stare), `register` / `register_entry`, `suspension`, `termination` (cifrele de lichidare, debite, listă de verificare), `work_schedule.start_time/end_time/break_minutes/work_days`. Toate cu RLS + trigger care refuză legarea de date din altă firmă (`drizzle/0005_documents_rls.sql`).
- Etapa 2: `person.work_email/work_phone` (contact de serviciu, vizibil în organigramă), `person.user_id` (contul de angajat, etapa 4), `work_schedule`, `document_category.is_sensitive` (ascunse managerilor), `contract_change.status` (programată/aplicată) + `addendum_no`, `import_batch` (fișierul verificat, valabil o oră).
- Etapa 4: `leave_type`, `leave_setting`, `leave_entitlement` (report pe contract și an), `leave_request` (+ certificat medical, eveniment, anulare), `leave_request_event` (istoricul), `correction_request`, `manager_visibility`. RLS + trigger de firmă (`drizzle/0007_leave.sql`, `0008_leave_rls.sql`).
- Etapa 5: `work_schedule.weekdays/cycle/cycle_start`, `timesheet` (luna, deschis/validat), `timesheet_day` (valori calculate + introduse + plan individual), `timesheet_correction` (istoricul modificărilor, cu motiv după validare), `variable_type`, `monthly_variable_line`. RLS + trigger de firmă (`drizzle/0009_timesheet.sql`, `0010_timesheet_rls.sql`).
- Etapa 6: `payroll_provider`, `payroll_provider_user`, `payroll_provider_client`, `payroll_month` (stadiul lunii), `payroll_message`, `bonus_decision_record`, `payroll_statement` (versiuni + diferențe), `payroll_statement_line`, `payroll_file` (fluturași / documente, nepublicat / publicat), `document_request_type`, `document_request`, `document_request_event`. RLS (inclusiv acces furnizor doar la clienții lui) + trigger de firmă (`drizzle/0011_payroll.sql`, `0012_payroll_rls.sql`, `0013_payroll_trigger_fix.sql`).
- Etapa 7: `ack_document` (titlu, tip, departamente vizate, versiunea curentă, activ), `ack_document_version` (PDF + imaginile paginilor, notă), `ack_reading` (pagini văzute, timp măsurat pe server), `acknowledgement` (versiune, timp, nr. pagini, IP, browser, data), `dashboard_layout` (pe utilizator, `*` = implicit firmă: elemente, tip grafic, perioadă). RLS + trigger de firmă (`drizzle/0014_analytics.sql`, `0015_analytics_rls.sql`).
- Ajustări etapa 7: `alert_setting` (pragurile alertelor pe firmă, JSON validat la citire) + RLS (`drizzle/0016_alert_settings.sql`, `0017_alert_settings_rls.sql`).
- Funcții noi (redesign): `timesheet_setting.manager_close_day`, `person.celebrations_consent`, `evaluation_cycle` (perioadă, termen, criterii JSON, deschisă/închisă), `evaluation` (contract, persoană, evaluator, note și comentarii pe ambele părți, calificativ, obiective, confirmare). RLS (`drizzle/0020_timesheet_setting_rls.sql`, `0023_performance_rls.sql`).
- Amânate: importul din Excel al programului individual (etapa 5); sporurile pe contract (etapa 3, odată cu modelele de act adițional), editarea listei de categorii de documente, organigrama „la o dată din trecut”, setările de vizibilitate pentru manageri (etapa 4).

## Observații din citirea specificației
1. **Trimitere greșită:** §6.1 pct. 5 trimite la „6.20” pentru exportul complet; corect e §6.21. Am presupus 6.21.
2. Modelele de contract, act adițional, dispoziție de încetare, notă de lichidare și notificare de probă au fost marcate în etapa 3; cererile de concediu în etapa 4 (maparea în `docs/TEMPLATE_FIELDS.md`, **de confirmat de product owner**). Nu există încă modele pentru CFP și concediu pentru studii; cererea de demisie din contul angajatului nu a fost încă cerută explicit (de confirmat dacă e necesară).
3. Decizia de încetare a suspendării exista doar ca PDF; am creat varianta Word după formatul deciziei de suspendare (**de verificat textul**).

## Întrebări deschise (pentru product owner)
- **Cine semnează „Se aprobă”** pe cereri? Cererea CO folosește `{{reprezentant_nume}}`; celelalte cereri de concediu folosesc `{{director_nume}}` + `{{manager_nume}}`.
- **Confirmare 2FA obligatoriu** pentru HR și administrator (implementat așa).
- **Perioada de probă la CIM determinat:** implementat ≤ 3 luni → 5 zile lucrătoare; > 3 și ≤ 6 luni → 15; > 6 luni → 30 (45 conducere). **Presupunere de confirmat:** conducere cu durată ≤ 6 luni → pragurile de la execuție.
- **Ce modificări cer act adițional** (vezi „Decizii luate”) — de confirmat.
- **Etapa 3:** lista temeiurilor de suspendare/încetare, numărarea preavizului la demisie, rotunjirea CO cuvenit la încetare, formularea clauzei „Modul de lucru”, numărul din registrul contractelor = numărul contractului (detalii în `docs/TEMPLATE_FIELDS.md`).
- **Etapa 7:** valorile implicite ale pragurilor de alertă (HR le poate schimba), elementele panoului implicit, gruparea costului real după structura actuală.
- **Termenul de ștergere a datelor** după încetarea contractului cu firma: se discută separat, ulterior.
- **Etapa 6:** formulele de verificare a statului, convenția de denumire a fluturașilor cu furnizorul, formatele băncilor folosite, lista documentelor care se pot cere și traseul fiecăruia.
- **Etapa 5:** regulile marcate „De confirmat” pentru pontaj (precedența codurilor, codurile de suspendare, tichetele, part-time pe ture, ce poate introduce managerul); ciclul real al turelor de la depozit.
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
- [ ] Stocare persistentă a fișierelor (online fișierele stau acum în `/tmp`)
- [ ] Backup automat
- [ ] Furnizor SMTP real pentru emailuri
- [ ] Reducerea accesului administratorului platformei (SPEC §14.9)
- [ ] Limitare globală a cererilor (rate limiting) într-o stocare comună, dacă rulează mai multe servere
- [ ] Revizie de securitate făcută de un specialist uman

## Urmează
Toate etapele din SPEC §15.1 sunt construite. Înainte de date reale: punctele nebifate din lista de mai sus (găzduire cu criptare și HTTPS, backup, SMTP real, accesul administratorului, revizie de securitate umană) și răspunsurile la întrebările deschise, apoi o versiune de test online pentru product owner.
