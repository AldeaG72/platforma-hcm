# Prompt pentru Claude Code — Platformă HCM pentru piața din România

> **Cum folosești acest document:** pune-l în rădăcina proiectului ca `docs/SPEC.md` și cere-i lui Claude Code să-l citească integral înainte de orice. Pune modelele de documente Word în `templates/`. Secțiunea 14 („Decizii deschise”) conține lucruri care NU sunt încă decise: Claude Code trebuie să întrebe, nu să inventeze.

---

## 0. Rolul tău și modul de lucru

Ești dezvoltatorul principal al unei platforme HCM (Human Capital Management) SaaS pentru firme din România. Product owner-ul este un specialist HR & Payroll cu 6+ ani experiență; el decide **ce** se construiește, tu decizi **cum**, și îi explici deciziile tehnice pe scurt, în limba română, fără jargon.

Reguli de lucru:

1. **Citește tot documentul înainte să scrii cod.** Dacă ceva se contrazice, oprește-te și întreabă.
2. **Nu inventa reguli de business.** Tot ce ține de HR, payroll sau legislație și nu e scris aici se întreabă. Secțiunea 14 listează explicit ce e încă deschis.
3. **Lucrează pe etape** (secțiunea 15). La finalul fiecărei etape: aplicația pornește, testele trec, product owner-ul poate testa în browser cu date fictive.
4. **Ține un jurnal de proiect** în `docs/PROGRESS.md`: ce s-a făcut, ce urmează, decizii luate, întrebări deschise. Actualizează-l la fiecare sesiune — conversațiile nu au memorie între ele, fișierul ăsta e memoria proiectului.
5. **Interfața e în limba română**, cu diacritice corecte (ș, ț cu virgulă). Codul, numele de tabele, variabilele și comentariile din cod sunt în engleză.
6. **Niciodată date reale în dezvoltare.** Folosește doar date fictive generate (secțiunea 15.3). Nu introduce în repo documente cu nume, CNP-uri sau salarii reale.
7. **Securitatea și GDPR sunt cerințe de bază, nu extra.** Fiecare endpoint verifică firma (tenant) și rolul utilizatorului pe server, nu doar în interfață.
8. **Scrie teste** pentru toată logica de calcul (concedii, perioadă de probă, pontaj, tichete, validări stat, CNP) și pentru izolarea între firme.

---

## 1. Ce construim

O platformă web în care o firmă își administrează personalul: dosarul fiecărui angajat, contractele și actele adiționale generate din modele, concediile cu aprobare, pontajul lunar, variabilele salariale, relația cu firma externă de payroll (outsourcing), solicitările de documente, rapoarte și un panou HR.

**Inspirație:** HiBob și Mirro, dar adaptat legislației și practicii din România și accesibil firmelor mici și mijlocii.

**Ce NU face platforma:**
- nu calculează salarii (le calculează firma de payroll în programul ei, de ex. SAGA);
- nu se integrează cu SAGA (nici import, nici export) și nu trimite date în REGES-ONLINE;
- nu are aplicație mobilă nativă în prima versiune — e web, dar trebuie să funcționeze foarte bine pe telefon (responsive);
- nu are notificări pe email în prima versiune (se discută la MVP), în afară de emailurile de invitație și resetare parolă;
- nu are partea comercială (abonamente, plăți) — se discută ulterior.

---

## 2. Utilizatori și roluri

| Rol | Cine e | Ce face, pe scurt |
|---|---|---|
| **Administrator platformă** | Proprietarul platformei | Creează firme, creează primii utilizatori HR ai unei firme, vede tot (în faza de dezvoltare). |
| **HR** | Angajații departamentului HR al unei firme + managerul lor | Administrează tot ce ține de personal în firma lor. |
| **Manager de departament** | Orice angajat care apare ca „manager” în fișa altor angajați | Vede și aprobă pentru oamenii de sub el; introduce ore suplimentare/noapte/absențe pentru echipă. |
| **Angajat** | Orice salariat cu cont | Își vede datele și documentele, face cereri, confirmă instruiri. |
| **Furnizor payroll** | Firma externă de salarizare (outsourcing) | Descarcă pachetul lunar, încarcă statul și fluturașii, procesează solicitările de documente. |

Un utilizator poate avea mai multe roluri (ex.: un om din HR e și angajat; un manager e și angajat). Interfața arată meniurile tuturor rolurilor lui.

### 2.1 Multi-firmă (multi-tenant)
- Platforma găzduiește **mai multe firme**. Fiecare firmă are spațiul ei: angajați, modele de documente, registre, setări.
- Datele unei firme nu se văd **niciodată** din altă firmă. Izolarea se face pe server, la fiecare interogare (ex. `company_id` obligatoriu + Row Level Security în PostgreSQL). Scrie teste automate care încearcă să citească date dintr-o altă firmă și trebuie să eșueze.
- **Furnizorul payroll** are un singur cont din care vede **toți clienții lui** care i-au dat acces; comută între ei dintr-o listă. Accesul îl dă și îl retrage firma-client.
- Aceeași persoană angajată la două firme diferite din platformă = două persoane separate, fără legătură între firme.

### 2.2 Vizibilitatea managerilor (ierarhie)
- Ierarhia se construiește din câmpul **„manager”** din fișa fiecărui angajat.
- Un manager vede **tot ce e sub el, recursiv** (subordonații direcți, subordonații lor etc.).
- Când se schimbă managerul cuiva, vizibilitatea se actualizează automat.

### 2.3 Ce câmpuri vede un manager — GDPR implicit
**Implicit vizibile** pentru manager despre oamenii lui:
- nume, funcție, departament, echipă, date de contact de serviciu;
- data angajării, finalul perioadei de probă, programul și modul de lucru;
- soldul și istoricul concediilor (concediul medical apare doar ca „Concediu medical”, **fără cod sau diagnostic**);
- stadiul instruirilor, fișa postului;
- medicina muncii: doar „apt/inapt” și data expirării, **nu documentul**.

**Implicit ascunse** (HR le poate activa conștient):
- CNP, buletin și copiile actelor, adresa, data nașterii, starea civilă, copiii;
- salariul, IBAN-ul;
- codurile și documentele medicale.

Setările se fac la două niveluri: **regulă implicită pentru toți managerii firmei** + **excepții pe un manager anume**. În ecranul de setări, câmpurile sensibile sunt marcate vizual distinct. Managerul **doar vede**, nu modifică date.

### 2.4 Ce vede furnizorul payroll
**Vede:** nume, CNP, marcă; datele contractului (funcție, cod COR, normă, salariu, sporuri, date început/încetare); persoane în întreținere; concediile din lună inclusiv medicalele cu documentele lor; soldul de concediu; pachetul lunii și solicitările de documente.
**Nu vede:** copii de buletin, acte de stare civilă, instruiri SSM, organigramă, panoul HR, IBAN (fișierul de plată îl generează platforma).

### 2.5 Jurnal de acces (audit log)
Se înregistrează: cine a vizualizat date sensibile, toate modificările de date (valoare veche → nouă), toate descărcările și încărcările furnizorului payroll, aprobări/respingeri/anulări. Jurnalul nu se poate modifica din interfață.

---

## 3. Principii generale de produs

1. **GDPR by default:** acces minim pe rol, câmpuri sensibile ascunse implicit, jurnal, date găzduite în UE, criptare la stocare și în tranzit, termene de păstrare.
2. **Istoric cu dată de aplicare (effective dating):** orice modificare la datele contractuale nu suprascrie valoarea veche; se păstrează istoricul cu „valabil de la”. Fișa arată valorile valabile azi; se poate vedea starea la orice dată din trecut.
3. **Documentele generate NU se salvează** ca fișiere în platformă: se descarcă (Word/PDF) sau se printează direct. Platforma ține doar **evidența** documentului generat (tip, angajat, număr, dată, cine l-a generat) și starea lui: `generat → așteaptă copia semnată → semnat (scan încărcat)`. Copia semnată și ștampilată se scanează și se încarcă în dosarul angajatului.
4. **Numerele de înregistrare NU se generează automat** (excepție: actele adiționale — vezi 6.4). Există registre manuale (secțiunea 6.7).
5. **Fără date reale în dezvoltare.**
6. **Fără notificări pe email** în prima versiune; în aplicație, sarcinile apar ca liste cu un contor (badge).

---

## 4. Stack tehnic recomandat

Propunere — explică-i product owner-ului pe scurt și cere confirmare înainte de etapa 1:

- **Framework:** Next.js (App Router) + TypeScript, aplicație web responsive.
- **Bază de date:** PostgreSQL, găzduit în **UE** (ex. Supabase în regiune UE sau Postgres gestionat în UE), cu **Row Level Security** pentru izolarea pe firmă. ORM: Prisma sau Drizzle.
- **Fișiere (scanuri, documente încărcate):** stocare compatibilă S3 în UE, criptată, acces prin URL-uri semnate cu expirare scurtă. Nu se expun niciodată URL-uri publice permanente.
- **Generare documente Word:** `docxtemplater` cu delimitatori `{{` `}}`, bucle `{{#lista}}...{{/lista}}` și condiții `{{#daca_x}}...{{/daca_x}}` (exact convenția din modele). **PDF:** conversie din DOCX cu LibreOffice headless sau Gotenberg.
- **Excel (import/export, rapoarte, pontaj):** ExcelJS.
- **Grafice:** Recharts.
- **Autentificare:** implementare proprie sau o bibliotecă matură (ex. Auth.js / Lucia / Supabase Auth) cu: invitație prin link, parolă, resetare prin email, autentificare cu număr de telefon (cod SMS — furnizor TBD), al doilea factor pentru HR și administrator.
- **Sărbători legale:** preluate automat dintr-o sursă publică (API de sărbători publice pentru România), cu posibilitate de corecție manuală pe firmă.
- **Teste:** Vitest pentru logică, Playwright pentru fluxuri principale.

---

## 5. Model de date (entități principale)

Toate entitățile de business au `company_id`. Câmpurile de mai jos sunt minimul necesar; adaugă ce mai e nevoie, dar documentează în `docs/PROGRESS.md`.

### 5.1 Firmă și setări
- **Company:** denumire, sediu, nr. Registrul Comerțului, CUI, reprezentant legal (nume, calitate), director (pentru cereri „Se aprobă”), instanța competentă (pentru decizii), puncte de lucru, departamente, echipe, centre de cost.
- **CompanySettings:** tipuri de program de lucru, tipuri de concedii și zilele lor, regula de rotunjire a acumulării de CO, calendarul de sărbători, modele de documente, câmpurile vizibile implicit managerilor.

### 5.2 Persoană vs. contract (important)
Persoana și contractul sunt **separate**, pentru că aceeași persoană poate avea mai multe contracte în aceeași firmă (cumul de funcții) și poate fi reangajată.

- **Person:** identitate (nume, prenume, CNP — opțional pentru străini, data nașterii, gen, cetățenie), act de identitate (tip, serie, număr, emitent, data emiterii, data expirării), domiciliu și adresă de reședință, contact personal (email, telefon), persoană de contact pentru urgențe, studii (nivel, instituție, specializare), stare civilă, persoane în întreținere (nume, CNP, relație, de la/până la), IBAN și banca, pentru străini: tip document, permis de ședere, aviz/permis de muncă (număr, date, expirare).
- **Contract (CIM):** număr și dată contract, marcă (**marca ține de contract**, nu de persoană), tip durată (nedeterminată / determinată + data de final + temeiul determinării), data începerii, funcție + cod COR, tip funcție (execuție / conducere), normă (întreagă / parțială + ore), program de lucru (referință la tip de program), punct de lucru, mod de lucru (birou / teren / hibrid / telemuncă / remote), departament, echipă, centru de cost, manager, salariu de bază brut, sporuri, zile CO pe an, preaviz demisie și concediere, perioadă de probă (zile + data de final), valoare nominală tichet de masă, stare (activ / suspendat / încetat).
- **ContractChange (istoric):** contract, câmp modificat, valoare veche, valoare nouă, data aplicării, motiv, număr act adițional (AA1, AA2…), stare act adițional.
- **Suspension:** contract, tip, temei legal, de la/până la, număr și dată cerere, număr și dată decizie, decizie de reluare.
- **Termination:** contract, data încetării (prima zi în care nu mai lucrează), ultima zi lucrată (calculată = data încetării − 1 zi), temei legal, categorie (voluntară / inițiată de angajator / de drept / altele), cerere asociată, număr și dată decizie, nota de lichidare.

### 5.3 Utilizatori și acces
- **User:** email și/sau telefon, parolă (hash), stare (invitat / activ / blocat / dezactivat), legături: Person (dacă e angajat), roluri pe firmă, sau ProviderAccount (dacă e furnizor payroll).
- **PayrollProvider** + **ProviderAccess** (firmă-client, dat de, de la, până la).
- **ManagerFieldVisibility:** regula implicită pe firmă + excepții pe manager.
- **AuditLog.**

### 5.4 Documente
- **DocumentCategory:** Identitate, Domiciliu, Studii, Stare civilă (naștere, căsătorie, divorț), IBAN, Medicina muncii, SSM, Contracte și acte semnate, Concedii (documente justificative), Adeverințe, Fluturași, Altele. Lista e configurabilă.
- **EmployeeDocument:** persoană, categorie, fișier, data încărcării, cine a încărcat, dată de expirare (opțional), legătură cu un document generat (dacă e copia semnată).
- **DocumentTemplate:** tip document, fișier .docx, versiune, activ, firmă (sau model implicit al platformei).
- **GeneratedDocumentLog:** tip, angajat/contract, număr, dată, cine a generat, stare (`generat`, `așteaptă copia semnată`, `semnat`).
- **AcknowledgementDocument** (de luat la cunoștință: SSM, regulament intern, politici) + **Acknowledgement** (angajat, versiune document, data și ora confirmării, timp petrecut, paginile parcurse).

### 5.5 Registre
- **Register:** tip (Contracte, Intrări, Ieșiri, Adeverințe — și decizii, dacă se cere), număr de pornire, firmă.
- **RegisterEntry:** registru, număr (introdus manual de HR), dată, tip document, persoană, descriere, legătură cu documentul generat.

### 5.6 Concedii
- **LeaveType:** cod, denumire, grupă, are drept anual (da/nu), drept pe eveniment (zile), unitate (zile lucrătoare/calendaristice), document obligatoriu (și tipul lui), plătit/neplătit, model de cerere.
- **LeaveEntitlement:** contract, an, drept an, report din anul anterior (cu data expirării reportului), regula de acumulare.
- **LeaveRequest:** contract, tip, perioadă, număr zile (calculat), eveniment (pentru EF: tip eveniment, relație de rudenie, data evenimentului), documente atașate, stare, istoric aprobări (cine, când, motiv), cereri de anulare.
- **SickLeave (detalii CM):** serie și număr certificat, cod indemnizație, perioadă, document, „original primit” (da/nu + data).

### 5.7 Pontaj, variabile, payroll
- **WorkScheduleType:** fix / ture cu model repetitiv / individual lunar.
- **Timesheet** (lună, firmă, stare: deschis / validat de HR) + **TimesheetDay** (contract, zi, ore normale, cod absență, ore suplimentare, ore noapte, ore weekend/sărbători, absențe nemotivate, departament și centru de cost din ziua respectivă, introdus de, validat de).
- **MonthlyVariables** (lună, firmă) + **MonthlyVariableLine** (contract, tip variabilă: primă, bonus, reținere, avans etc., sumă, observații).
- **PayrollMonth:** firmă, lună, stare (`pontaj validat` → `descărcat de payroll` → `stat încărcat` → `aprobat de HR` / `returnat cu mesaj`), mesaje pe lună.
- **PayrollStatement** + **PayrollStatementLine** (coloanele din secțiunea 12.3).
- **Payslip:** lună, contract (după marcă), fișier, stare publicare.
- **DocumentRequest** (solicitare document: angajat, tip, câmpuri cerute, traseu, stare, istoric, mesaje, numărul din registru, documentul final).

---

## 6. Module funcționale

### 6.1 Pornirea unei firme noi
1. Administratorul platformei creează firma (datele de la 5.1) și primii utilizatori HR, cărora le trimite invitația.
2. HR-ul introduce angajații **manual** sau prin **import Excel în masă**.
3. **Fișierul de import** (descărcabil din platformă, cu liste derulante pentru valorile fixe și un rând exemplu) are câte o foaie pe tip de date, legate prin **CNP** (sau **marcă** pentru străinii fără CNP):

| Foaie | Conținut |
|---|---|
| Angajați | identitate, act de identitate, domiciliu, contact, cetățenie, studii, stare civilă, IBAN |
| Contracte | număr/dată contract, marcă, funcție, cod COR, tip funcție, normă, program, salariu, durată, punct de lucru, mod de lucru, departament, echipă, centru de cost, manager (după marcă sau CNP), zile CO, preaviz, probă, valoare tichet |
| Modificări | CNP/marcă, data aplicării, câmp, valoare nouă, număr act adițional |
| Suspendări | CNP/marcă, tip, perioadă, temei |
| Încetări | CNP/marcă, data încetării, temei legal, număr decizie |
| Concedii | sold reportat (cu data expirării) și concediile efectuate în anul curent |
| Persoane în întreținere | CNP angajat, nume, CNP, relație, perioadă |

4. **Importul are o etapă de verificare** înainte de salvare: ce intră, ce erori sunt (CNP invalid, manager inexistent, date lipsă, valori din afara listelor), ce s-ar suprascrie. Salvarea se face doar după confirmarea HR, totul sau nimic (tranzacție).
5. **Exportul complet** (secțiunea 6.20) folosește **aceeași structură** ca importul.

### 6.2 Fișa angajatului
Taburi: **Identitate · Contract · Organizare · Program · Concedii · Documente · Istoric** (+ câte un tab pe contract dacă persoana are mai multe contracte).

Reguli:
- **CNP:** validare completă (structură, cifra de control). Din CNP se extrag automat **data nașterii** și **genul**. Pentru străini fără CNP: completare manuală.
- **Manager:** selecție dintr-o listă de angajați activi ai firmei. Se previn ciclurile (A managerul lui B, B managerul lui A).
- **Perioada de probă — calcul automat**, cu posibilitate de modificare manuală:
  - CIM pe durată nedeterminată: maximum **90 zile calendaristice** pentru funcții de execuție, **120 zile calendaristice** pentru funcții de conducere;
  - CIM pe durată determinată: max. 5 zile lucrătoare (durată ≤ 3 luni), 15 zile lucrătoare (3–6 luni), 30 zile lucrătoare (> 6 luni), 45 zile lucrătoare pentru funcții de conducere (> 6 luni);
  - data de final a probei se calculează și apare în alerte.
- **Marca, departament, echipă, centru de cost, punct de lucru, mod de lucru, program, zile de concediu** — conform 5.2.
- **Fișa postului** se generează automat în funcție de funcția selectată la crearea profilului (vezi 6.3; modelul de fișă a postului nu există încă — secțiunea 14).
- **Expirări urmărite:** act de identitate, permis de ședere/muncă, fișa de aptitudine, contract pe durată determinată, finalul probei.

### 6.3 Generarea documentelor din modele
- Modelele sunt fișiere .docx din `templates/`, cu câmpuri `{{nume_camp}}`, bucle `{{#lista}}...{{/lista}}` și condiții `{{#daca_x}}...{{/daca_x}}`.
- Platforma vine cu modelele implicite; fiecare firmă le poate edita sau înlocui cu propriile variante, păstrând aceleași câmpuri. Modelele au versiuni.
- **Înainte de generare**, platforma verifică datele obligatorii pentru modelul ales și afișează ce lipsește.
- **Previzualizare** → descărcare Word / PDF sau printare directă. **Fișierul nu se salvează** (vezi 3.3); se scrie doar în `GeneratedDocumentLog`.
- După semnare, HR-ul încarcă scanul; documentul trece în `semnat` și apare în dosarul angajatului, la categoria lui.
- Ecran cu toate documentele **„așteaptă copia semnată”**, cu vechimea fiecăruia.
- Mapează câmpurile din fiecare model la datele din platformă și ține lista în `docs/TEMPLATE_FIELDS.md`.

### 6.4 Istoric modificări și acte adiționale
- În tabul Contract → **Istoric modificări**: data aplicării, ce s-a schimbat, valoare veche → nouă, actul adițional.
- Modificările cu **aceeași dată de aplicare** se grupează implicit într-un singur act adițional (HR le poate separa manual).
- **Numerotarea actelor adiționale este automată, pe contract:** AA1, AA2, AA3…
- În istoric apare textul: **„Modificare salariu la X din Y în baza actului adițional AAZ din data de K”** (analog pentru celelalte câmpuri).
- Actul adițional conține doar clauzele care se schimbă. Modele existente: salariu (litera I.1), funcție (litera F + fișa postului nouă), program (E.3 + G), loc de muncă (E.1), mod de lucru (E.2 + E.4 telemuncă condiționat). Fiecare tip de modificare are blocul lui de clauză; actul se compune din blocurile modificărilor grupate.
- **Avertisment:** dacă data aplicării e prea aproape sau deja trecută (actul adițional trebuie încheiat înainte de aplicarea modificării), platforma avertizează.
- **Modificări în masă:** selectezi mai mulți angajați, introduci modificarea o dată (ex. creștere salariu minim) → câte un act adițional pentru fiecare.

### 6.5 Suspendare, încetare, reangajare
**Suspendare:** buton dedicat; tip (creștere copil, concediu fără plată, altele — listă de temeiuri legale), perioadă, cerere asociată, generare decizie de suspendare din model; istoric suspendări; la final, generare **decizie de încetare a suspendării** (reluare activitate). Starea contractului se actualizează automat.

**Încetare:** buton dedicat „Încetare contract”:
- **data încetării** = prima zi în care persoana nu mai lucrează; **ultima zi lucrată** se calculează automat;
- **temeiul legal** se alege dintr-o listă (articol + text care apare în decizie + categorie voluntară / inițiată de angajator / de drept, folosită în raportul de fluctuație); pentru cazuri rare, text manual;
- la demisie, data încetării se propune automat = data cererii + preavizul din contract (editabil);
- se generează decizia/dispoziția de încetare din model (include zilele de CO de compensat);
- **lista de verificare pentru lichidare** + **nota de lichidare** completată automat: CO cuvenit și efectuat, zile de concediu fără plată, absențe nemotivate, concedii medicale din an, sold CO (pozitiv sau negativ); HR completează manual debitele (avansuri, echipamente etc.);
- contul angajatului se dezactivează automat de la data încetării.

**Încetarea poate porni dintr-o cerere a angajatului** din contul lui. Tipuri de cerere, fiecare cu modelul ei: demisie cu preaviz, demisie fără preaviz (art. 81 alin. 8), încetare cu acordul părților (art. 55 lit. b), notificare de încetare în perioada de probă de către salariat. HR-ul are și notificarea de încetare în perioada de probă de către angajator.

**Reangajare:** aceeași persoană (după CNP) primește un contract nou (eventual marcă nouă). În profil se vede clar contractul încetat (când și pe ce temei) și apoi contractul nou.

### 6.6 Dosarul angajatului (documente)
- Documentele se încarcă pe categorii (5.4). Fișa de aptitudine se încarcă ca PDF la „Medicina muncii”, cu data de expirare.
- Documentele justificative atașate la cereri (certificate etc.) intră automat în dosar, la categoria lor.
- Fluturașii și documentele de la payroll intră automat la categoriile lor.

### 6.7 Registre (tab separat)
Registre: **Numere contracte** (număr + pentru cine), **Intrări**, **Ieșiri**, **Adeverințe**.
- Pentru fiecare registru se setează **numărul de pornire**.
- Numerele **nu se generează automat**: HR-ul introduce numărul. Registrul afișează ultimul număr folosit ca reper și avertizează la duplicate.
- Fiecare intrare se poate lega de un document generat sau de o solicitare.
- Actele adiționale **nu** folosesc registrele (numerotare AA automată, 6.4).

### 6.8 Documente de luat la cunoștință
- Instruirea SSM, regulamentul intern, politicile interne apar în folderul fiecărui angajat.
- Butonul **„Am luat la cunoștință”** devine activ doar după ce angajatul a **derulat toate paginile** și a stat **minimum 30 de secunde în total** pe document.
- Se salvează data, ora, versiunea documentului și timpul petrecut. La o versiune nouă, angajatul trebuie să confirme din nou.
- HR vede cine a confirmat și cine nu.

### 6.9 Contul angajatului
Navigare simplă, optimizată pentru telefon: **Acasă · Cereri · Solicitări · Documente · Profil · Colegi**.
- **Acasă:** sold de concediu disponibil azi, buton „Cere concediu”, „De făcut” (instruiri de confirmat etc.), stadiul cererilor.
- **Cereri:** concedii (calendar cu sold actualizat live), anulare concediu, încetare contract.
- **Solicitări:** documente (adeverințe etc. — 6.13).
- **Documente:** doar documentele **semnate** ale lui (contract, acte adiționale, decizii, fișa postului, fluturași, adeverințe).
- **Profil:** datele lui, **doar citire**, + „Cer corectarea unor date” (cererea ajunge la HR).
- **Colegi:** organigrama și lista colegilor (nume, funcție, departament, contact de serviciu), fără date private.
- Angajatul își poate **exporta datele** (drept GDPR de acces).

**Managerul** are în plus **„Echipa mea”**:
- **De aprobat:** fiecare cerere arată soldul angajatului după aprobare și câți colegi mai lipsesc în aceeași perioadă (avertisment);
- **Calendarul echipei;**
- **Alerte doar pentru oamenii lui** (final de probă, instruiri neconfirmate);
- **Lista echipei** cu câmpurile permise (2.3);
- **Introducere ore suplimentare, ore de noapte, absențe** pentru echipă, care apoi se validează de HR.

Panoul principal HR (6.16) **nu** e vizibil managerilor.

### 6.10 Concedii
**Tipuri și coduri de pontaj:**

| Cod | Tip | Drept | Document obligatoriu |
|---|---|---|---|
| CO | Concediu de odihnă | anual, acumulat lunar | — |
| CFP | Concediu fără plată | fără drept fix (doar efectuate + istoric) | — |
| CM | Concediu medical | fără drept fix | certificatul medical (cererea nu se poate trimite fără el) |
| CP | Concediu paternal | 10 zile lucrătoare / eveniment | certificat de naștere |
| CP | Curs de puericultură | +5 zile lucrătoare, peste paternal | adeverință curs |
| EF | Căsătorie proprie | 5 zile lucrătoare / eveniment | certificat de căsătorie |
| EF | Căsătoria copilului | 2 zile lucrătoare / eveniment | certificat de căsătorie |
| EF | Deces rudă gradul I | 3 zile lucrătoare / eveniment | certificat de deces |
| EF | Deces rudă gradul II | 1 zi lucrătoare / eveniment | certificat de deces |
| DS | Donare de sânge | 1 zi (ziua donării) | adeverință de donare |
| CS | Concediu pentru studii (fără plată) | ca CFP | — |

- Zilele pe eveniment sunt **setabile pe firmă**, cu valorile de mai sus ca implicite. La deces, cererea afișează lista de rude pentru gradul I și II (lista o stabilește product owner-ul — secțiunea 14).
- Evenimentele familiale și donarea se acordă **pe eveniment**, nu pe an: se afișează fiecare eveniment cu data lui, zile cuvenite și zile folosite.

**Pentru fiecare tip, în tabul Concedii:** drept an, report, total, efectuate, planificate (aprobate, neîncepute), rămase în an, disponibile azi, istoric (cu filtre). Pentru tipurile fără drept fix: doar efectuate + istoric.

**Concediul de odihnă:**
- dreptul anual se **acumulează lunar** (proporțional); rotunjirea e setabilă pe firmă;
- **disponibile azi** = acumulat până azi + report − efectuate (− planificate, afișate separat);
- angajatul **poate lua în avans**: dacă cererea depășește dreptul acumulat, cererea se poate trimite, dar soldul la zi apare **pe minus** (cu roșu), iar angajatul și aprobatorii văd avertismentul „După această cerere soldul va fi −N zile”;
- **reportul** din anul anterior expiră implicit după **18 luni**; soldul arată când expiră zilele reportate;
- angajare/încetare în cursul anului: dreptul se calculează proporțional;
- la încetare, soldul (pozitiv sau negativ) apare în lista de lichidare.

**Calculul zilelor:** exclude automat weekendurile și sărbătorile legale, după programul de lucru al angajatului (la ture: se numără doar zilele în care persoana era programată).

**Concediul medical:** se cere doar cu documentul încărcat; câmpuri: perioadă, serie și număr certificat, cod indemnizație. **Originalul** trebuie adus la HR **cel târziu pe data de 5 a lunii următoare**: bifă „original primit”, listă de originale lipsă, cele întârziate evidențiate.

**Fluxul de aprobare:**
1. Angajatul face cererea.
2. **Managerul direct** aprobă (sau respinge cu motiv). Managerul de deasupra lui în ierarhie poate aproba în locul lui.
3. **HR** dă aprobarea finală.
- HR poate **sări peste manager** și aproba/respinge direct, sau **anula** o cerere sau un concediu chiar dacă a fost aprobat (cu motiv obligatoriu).
- Angajatul poate face **cerere de anulare**, care trece prin același traseu (HR poate decide singur).
- **Anulare parțială** posibilă (doar zilele încă neefectuate).
- Dacă angajatul nu are manager sau e propriul manager → direct la HR.
- Dacă managerul se schimbă cât o cerere așteaptă → cererea trece la noul manager.
- Fiecare pas rămâne în istoricul cererii.
- Se poate genera **documentul cererii** din modelul tipului respectiv, pentru semnare.

### 6.11 Pontaj (tab separat)
- **Se generează automat** pentru fiecare lună din: programul de lucru al fiecărui angajat, concediile aprobate (cu codurile lor), sărbătorile legale (SL), suspendările, datele de angajare/încetare.
- **Managerul** introduce pentru echipa lui: ore suplimentare (compensate cu timp liber sau plătite), ore de noapte, ore în weekend/sărbători, absențe nemotivate. **HR validează.**
- **Transfer în cursul lunii:** fiecare zi păstrează departamentul și centrul de cost din ziua respectivă.
- La final de lună, **HR validează pontajul**; luna se blochează. Corecturile ulterioare rămân în istoric.
- **Export** (Excel și PDF; pe angajat, departament sau firmă) în două formate:
  - **Pontaj clasic:** grilă angajat × zi cu numărul de ore sau codul (CO, CM, CFP, CP, EF, DS, CS, SL…), totaluri pe tipuri;
  - **Condică de prezență:** pentru fiecare zi, ora de intrare și ora de ieșire din programul angajatului (corectate dacă e cazul), codul în zilele fără activitate, coloană opțională de semnătură.
- **Tichete de masă:** număr = zile efectiv lucrate din pontaj (CO, CM și celelalte absențe nu se numără); valoare = număr × **valoarea nominală setată în profilul angajatului**. Export pentru furnizorul payroll.

### 6.12 Variabilele lunii (tab separat)
- Tabel pe lună: pentru fiecare angajat, bonusurile/primele de plătit (și alte variabile: rețineri, avansuri etc., tipuri configurabile).
- Completare **manuală** sau **import** dintr-un șablon Excel descărcabil.
- Se poate genera **decizia de primă** din model (tabel cu angajații și sumele, total).
- Variabilele intră automat în pachetul lunii pentru furnizorul payroll.

### 6.13 Solicitări de documente (adeverințe etc.)
**Angajatul** are tabul **„Solicitări”**; alege tipul de document dintr-un catalog și completează câmpurile tipului (scop, perioadă, număr exemplare, observații).

**Două trasee, setabile pe tip de document:**
- **Doar HR** — ex. *adeverința de salariat*: Angajat → HR validează → generează din model → înregistrează în registru, printează, semnează, ștampilează, scanează, încarcă → Angajatul primește documentul.
- **Cu outsourcing** — ex. adeverința de venit, pentru medic, de stagiu de cotizare, de vechime, extras REGES și altele: Angajat → HR verifică și validează (sau respinge cu motiv) → Furnizor payroll prelucrează și încarcă documentul → HR verifică: dacă nu e ok, îl returnează cu explicație; dacă e ok, îl salvează, printează, îl înregistrează, îl semnează și ștampilează, îl scanează și îl încarcă → Angajatul îl primește.

**HR are un „CRM de solicitări”**: panou pe stări (Noi · La outsourcing · De verificat · De înregistrat și semnat · Finalizate), cu vechimea fiecărei solicitări, istoric complet și mesaje. Furnizorul payroll vede solicitările lui într-un tab separat de luna de salarizare. Angajatul își poate anula cererea până la trimiterea la outsourcing. Documentul final apare în profilul angajatului la categoria lui.

### 6.14 Relația cu furnizorul payroll (luna de salarizare)
**Ecranul furnizorului:** lista clienților cu starea lunii curente → pentru un client: luna de salarizare.

**Stări lună:** `pontaj validat de HR` → `descărcat de payroll` → `stat încărcat` → `aprobat de HR` (sau `returnat` cu mesaj).

**De descărcat (pachetul lunii):** pontaj (clasic/condică), modificările lunii (angajări, acte adiționale, suspendări, încetări — raport + documente semnate), concedii medicale (PDF + date), tichete de masă, variabilele lunii și deciziile de primă.

**De încărcat:**
- **Statul de plată**, pe șablonul platformei (12.3). La încărcare, platforma verifică:
  - fiecare CNP/marcă există și e activ în luna respectivă; nu lipsesc angajați activi;
  - sumele se leagă (brut − contribuții − impozit = net etc.);
  - **salariul de bază din stat = ultimul salariu din profil**; diferențele se listează.
- Statul devine final doar după **aprobarea HR** (HR vede diferențele, aprobă sau returnează cu mesaj). Abia apoi se folosește în rapoarte și la fișierul pentru bancă.
- **Fluturașii** — încărcare în masă (mai multe PDF-uri sau o arhivă). Fiecare fișier se atribuie după **marcă din numele fișierului** (ex. `0531.pdf` → contractul cu marca 0531). Înainte de publicare: previzualizare a potrivirilor și lista celor nepotriviți. După publicare, fluturașul apare în contul angajatului.
- **Documente pe angajat** (adeverințe de stagiu etc.) — intră automat în dosar după CNP/marcă.

**Mesaje pe lună** între HR și furnizor (în locul emailurilor). **Jurnal** pentru fiecare descărcare și încărcare.

### 6.15 Fișierul de plată pentru bancă
- Generat din: **nume + IBAN** (profil) și **rest de plată** (statul aprobat).
- Doar descărcare; plata o face omul din aplicația băncii.
- Formatele băncilor diferă — **băncile țintă sunt decizie deschisă** (secțiunea 14). Arhitectură: un „exportator” per bancă, ușor de adăugat.

### 6.16 Panoul principal HR (dashboard)
**Doar pentru HR.** Personalizabil de fiecare utilizator prin **bife**: ce elemente apar, ordinea (drag & drop), tipul de grafic (linie/bare/plăcintă) unde are sens, perioada (luna aceasta / anul acesta / ultimele 12 luni). Export Excel pentru datele din spatele fiecărui grafic. Panou implicit pe firmă pentru utilizatorii noi.

Elemente disponibile: angajați activi; angajări/plecări în perioadă; fluctuație; cine lipsește azi și de ce; cereri în așteptare; documente care așteaptă copia semnată; starea pontajului lunii; alerte (probe, expirări, contracte determinate); efectiv în timp; distribuție pe departamente, puncte de lucru, mod de lucru; vechime și vârstă; concedii pe lună; solduri CO negative; cost pe departament / centru de cost (pe salariul de bază din profil sau pe costul din statele aprobate).

### 6.17 Rapoarte exportabile în Excel
1. **Registrul angajaților activi** la o dată: departament, funcție, cod COR, manager, centru de cost, locație, data angajării.
2. **Fluctuația de personal** pe perioadă (lună/trimestru/an): intrări și ieșiri, voluntare vs. inițiate de angajator, pe vechime și departamente.
3. **Absenteism și concedii:** CO cuvenit, efectuat, rămas (pentru provizionul de final de an; valoarea în bani se calculează din statele aprobate), CM, CFP, absențe nemotivate.
4. **Pontaj și ore suplimentare:** ore lucrate, de noapte, weekend/sărbători, suplimentare (compensate vs. plătite).
5. **Demografie:** grupe de vârstă, gen, nivel de educație, vechime în firmă.
6. **Expirări:** contracte determinate, perioade de probă, avize/permise de muncă, fișe de aptitudine, acte de identitate.
Plus: istoric modificări, lista solicitărilor, confirmările de luat la cunoștință.

### 6.18 Organigrama (tab separat)
Construită automat din câmpurile existente; vederi: **ierarhică** (după manager), **pe departamente și echipe**, **pe puncte de lucru**, **pe centre de cost**. Click pe un nume → fișă scurtă (doar câmpurile permise rolului). Filtre, căutare, număr de oameni pe ramură, export PDF/imagine, vizualizare la o dată din trecut. Vizibilă și angajaților, fără date private. **Prima versiune: doar oameni**; posturi/stat de funcții și posturi vacante — ulterior.

### 6.19 Autentificare și conturi
- Utilizatorul primește un **link de invitație** (expiră, ex. 48 h) și își setează parola.
- Intră cu **email + parolă** sau cu **număr de telefon** (cod SMS — furnizor de ales; are cost pe mesaj).
- **„Am uitat parola”** → link de resetare pe email (expiră).
- Blocare temporară după mai multe încercări greșite. Politică de parole rezonabilă.
- **Al doilea factor** recomandat (obligatoriu, propunere) pentru HR și administrator.
- Contul angajatului se dezactivează automat la încetarea contractului.

### 6.20 Alerte (în aplicație)
Un ecran unic de alerte pentru HR (și alerte filtrate pentru manager): final de probă, acte de identitate/permise care expiră (60 și 30 de zile înainte), fișe de aptitudine care expiră, contracte determinate care se termină, acte adiționale cu dată de aplicare apropiată, documente care așteaptă copia semnată, originale CM lipsă după data de 5, instruiri neconfirmate, solduri CO negative, report care expiră.

### 6.21 Export complet firmă
Buton „Export complet”: o arhivă cu un Excel în **structura importului** (6.1) + toate documentele, pe foldere, câte unul pe angajat. După export, contul firmei se poate dezactiva; datele se șterg după un termen stabilit.

### 6.22 Termene de păstrare
După încetarea contractului, datele se păstrează cât cere legea (termenele exacte — de confirmat juridic, secțiunea 13); apoi platforma propune ștergerea sau anonimizarea.

---

## 7. Situații-limită (obligatoriu de tratat)

1. **Aceeași persoană cu mai multe contracte în aceeași firmă:** persoană unică, contracte separate (program, salariu, concediu, rând de pontaj, marcă proprie); un singur cont de angajat care vede ambele contracte; în profilul HR, un tab pe contract.
2. **Program variabil:** tipuri de program în setările firmei: **fix** (ex. L–V 9–17), **ture cu model repetitiv** (ex. 12/24, 3 schimburi rotative, cu dată de start a ciclului), **individual** (completat lunar de manager/HR într-un tabel sau prin import Excel). Pontajul, condica și calculul concediilor folosesc programul fiecăruia. Ture în zile de sărbătoare legală → ore marcate separat pentru spor.
3. **Angajați străini:** CNP opțional; identificare prin marcă + document; câmpuri și alerte pentru permis de ședere și aviz/permis de muncă; interfață în engleză pentru contul angajatului — etapă ulterioară.
4. **Angajare/încetare în mijlocul lunii:** drept CO și tichete proporționale.
5. **Transfer în alt departament în cursul lunii:** pontajul păstrează departamentul/centrul de cost pe zi.
6. **Schimbarea managerului cu cereri în așteptare:** cererile trec la noul manager.
7. **Reangajare:** aceeași persoană, contract nou, istoricul vechi vizibil.
8. **Plecarea unei firme din platformă:** export complet + dezactivare + ștergere după termen.
9. **Manager fără manager / director:** cererile lui merg direct la HR.
10. **Fluturași care nu se potrivesc cu nicio marcă:** rămân nepublicați, listați pentru HR/furnizor.

---

## 8. Validări și reguli de calcul (de acoperit cu teste)

- Validare CNP (structură, dată validă, cifră de control) + extragere dată naștere și gen.
- Validare IBAN (format RO + checksum).
- Calculul perioadei de probă (6.2).
- Calculul zilelor lucrătoare dintr-un interval, după programul angajatului și sărbătorile legale.
- Acumularea CO, report, expirarea reportului la 18 luni, sold negativ, proporționalitate.
- Generarea pontajului lunar și a totalurilor; tichete de masă.
- Validările statului încărcat (6.14).
- Atribuirea fluturașilor după marcă.
- Vizibilitatea ierarhică recursivă și câmpurile permise managerilor.
- Izolarea între firme și accesul furnizorului payroll doar la clienții lui.
- Numerotarea automată AA pe contract.

---

## 9. Ecrane principale (rezumat de navigare)

**HR:** Panou · Angajați (listă cu filtre → fișă) · Concedii (cereri, calendar) · Pontaj · Variabilele lunii · Luna de salarizare · Solicitări (CRM) · Registre · Documente de luat la cunoștință · Organigramă · Rapoarte · Alerte · Setări firmă (incl. drepturi manageri, modele de documente, tipuri de program, tipuri de concediu, furnizor payroll).

**Manager:** tot ce are angajatul + Echipa mea (De aprobat · Calendar · Alerte · Listă · Ore și absențe).

**Angajat:** Acasă · Cereri · Solicitări · Documente · Profil · Colegi.

**Furnizor payroll:** Clienții mei → Luna de salarizare · Solicitări · Mesaje.

**Administrator platformă:** Firme · Utilizatori · Jurnal.

Design: curat, sobru, profesional; foarte clar pe telefon pentru angajați și manageri (acțiunile principale în 2–3 click-uri). Folosește un set de componente consistent (ex. shadcn/ui + Tailwind).

---

## 10. Modele de documente

Modelele primite (în `templates/`) și unde se folosesc:

| Model | Flux |
|---|---|
| Contract_individual_munca_completat_draft.docx | **modelul de contract** (singurul folosit) |
| Act_aditional_salariu / _functie / _program / _loc_de_munca / _mod_de_lucru | acte adiționale (6.4) |
| Cerere demisie cu preaviz, fără preaviz, încetare cu acordul părților, notificare încetare în probă (salariat) | cereri de încetare ale angajatului |
| Notificare încetare în probă (angajator), Dispoziție încetare | documente de încetare HR |
| Nota de lichidare | lichidare (completare automată parțială) |
| Decizie suspendare, Decizie încetare suspendare | suspendare / reluare |
| Decizie primă | variabilele lunii |
| Cerere CO, Cerere CFP, Cerere concediu studii (CS), cereri evenimente familiale (căsătorie proprie, căsătorie copil, naștere/paternal + puericultură, deces, donare sânge) | cereri de concediu |
| Adeverință salariat (traseu doar HR), Adeverință vechime, Adeverință stagiu cotizare | solicitări de documente |
| Cerere angajare, Ofertă de angajare, Declarație casa de sănătate, Declarație funcție de bază, Declarație impozit (persoane în întreținere) | angajare (declarațiile devin formulare completate de angajat; datele intră în fișă) |
| Regulament intern | document de luat la cunoștință |

**Convenție câmpuri:** `{{snake_case}}`; bucle `{{#lista}}…{{/lista}}`; condiții `{{#daca_x}}…{{/daca_x}}`. Modelele care încă au „.....” sau „____” în loc de câmpuri trebuie marcate (propune maparea, product owner-ul confirmă). Textele clauzelor de telemuncă trebuie verificate juridic (secțiunea 13).

---

## 11. Seturi de valori (le propui tu, product owner-ul validează)

- Temeiuri legale pentru încetare și suspendare: articol, text pentru decizie, categorie (voluntară / inițiată de angajator / de drept).
- Nomenclatorul COR (din lista oficială publică).
- Categorii de documente, tipuri de adeverințe, tipuri de suspendare, tipuri de variabile salariale.
- Relațiile de rudenie pentru gradul I și II (la cererea de deces).

---

## 12. Șabloane Excel

### 12.1 Import firmă — vezi 6.1.

### 12.2 Variabilele lunii
Coloane: CNP, marcă, nume, tip variabilă, sumă (lei), observații.

### 12.3 Statul de plată (încărcat de furnizorul payroll)
Un rând pe contract și lună:
- **Identificare:** CNP, marcă, nume, lună, an.
- **Timp:** zile lucrătoare, zile/ore lucrate, zile CO, zile CM (plătite de angajator / din FNUASS).
- **Venituri:** salariu de bază, sporuri, ore suplimentare, prime și bonusuri, indemnizație CO, indemnizație CM, venit brut.
- **Contribuții și impozit:** CAS, CASS, deducere personală, impozit.
- **Tichete și rețineri:** număr tichete, valoare tichete, rețineri (avansuri, popriri, altele).
- **Rezultat:** salariu net, rest de plată.
- **Cost angajator:** CAM, cost total.

Șablonul se descarcă din platformă, cu un rând exemplu.

---

## 13. Puncte juridice de verificat (nu bloca dezvoltarea; marchează în interfață ca „de confirmat”)

1. Valabilitatea demisiei / cererilor de încetare depuse online și tipul de semnătură electronică necesar.
2. Dacă confirmarea online a instruirii SSM înlocuiește fișa individuală de instruire semnată.
3. Clauzele de telemuncă din actul adițional „mod de lucru”.
4. Termenele de păstrare a datelor după încetarea contractului.
5. Contractul de prelucrare a datelor (GDPR) între platformă și firme, și între firme și furnizorul payroll.

---

## 14. Decizii deschise — ÎNTREABĂ, nu presupune

1. **Ce intră în MVP** și ordinea exactă (vezi propunerea din 15.1 — trebuie confirmată).
2. **Notificările** (email/SMS/în aplicație) — se discută la MVP.
3. **Setările firmei:** tipurile de program folosite în practică, numărul de pornire al fiecărui registru, regula de rotunjire a acumulării CO.
4. **Băncile** pentru fișierul de plată și formatele lor.
5. **Fișa postului:** nu există model încă; generarea automată pe funcție se construiește când există modelul.
6. **Cererea de anulare a concediului:** nu există model încă.
7. **Lista rudelor** pentru gradul I și II.
8. **Furnizorul SMS** pentru autentificarea cu telefon.
9. **Accesul administratorului platformei** la datele firmelor după ce intră date reale (în dezvoltare vede tot; în producție trebuie redus la acces tehnic + acces cu acordul firmei, jurnalizat).
10. **Partea comercială** — amânată.

---

## 15. Plan de lucru

### 15.1 Etape propuse (confirmă cu product owner-ul înainte de etapa 1)
1. **Fundație:** proiect, bază de date UE, multi-tenant cu RLS, autentificare (invitație, parolă, resetare), roluri, jurnal, administrator platformă (creare firmă, creare HR), setări de bază ale firmei, sărbători legale.
2. **Personal:** persoană/contract, fișa angajatului completă, CNP, probă, istoric cu dată de aplicare, dosar documente, import Excel cu verificare, organigrama (vederea ierarhică).
3. **Documente:** motor de modele, generare contract și acte adiționale, numerotare AA, evidența documentelor generate, încărcare copii semnate, registre, suspendare/încetare/reangajare, nota de lichidare.
4. **Concedii:** tipuri, solduri, acumulare, sold negativ, report, flux de aprobare, anulări, CM cu original, contul angajatului și „Echipa mea” pentru manager.
5. **Pontaj și variabile:** generare pontaj, ore introduse de manager + validare HR, export clasic și condică, tichete, variabilele lunii, decizie de primă.
6. **Payroll și solicitări:** cont furnizor, luna de salarizare, stat (încărcare, validare, aprobare), fluturași după marcă, CRM de solicitări, fișier bancă.
7. **Analiză:** panou HR personalizabil, rapoarte Excel, alerte, documente de luat la cunoștință, export complet firmă.

### 15.2 La fiecare etapă
- Plan scurt la început → product owner-ul confirmă.
- Cod + teste → rulezi testele → aplicația pornește local.
- Demonstrație: ce poate testa product owner-ul în browser, pas cu pas.
- Actualizezi `docs/PROGRESS.md` și `docs/TEMPLATE_FIELDS.md`.

### 15.3 Date de test
Un generator de date fictive (seed): o firmă cu 25–30 de angajați în 4–5 departamente și 2 niveluri de manageri, câțiva străini, un angajat cu două contracte, un reangajat, o suspendare pentru creșterea copilului, încetări cu temeiuri diferite, concedii de toate tipurile (inclusiv sold negativ și report care expiră), pontaje pe 3 luni, un stat de plată și fluturași fictivi, un furnizor payroll cu 2 firme-client. **CNP-urile generate trebuie să fie valide ca structură, dar inventate.**

### 15.4 Securitate — listă de verificare înainte de date reale
Izolare între firme testată · verificarea rolului pe server la fiecare endpoint · fișiere private cu URL-uri semnate · criptare · jurnal · limitarea încercărilor de autentificare · al doilea factor pentru HR/admin · backup automat · dependențe actualizate · o revizie de securitate făcută de un specialist uman.

---

## 16. Glosar

- **CIM** — contract individual de muncă. **AA** — act adițional.
- **Marcă** — numărul intern al angajatului (pe contract).
- **COR** — Clasificarea ocupațiilor din România (cod de funcție).
- **CO / CFP / CM / CP / EF / DS / CS / SL** — coduri de pontaj (6.10); SL = sărbătoare legală.
- **Stat de plată** — situația lunară a salariilor. **Fluturaș** — documentul de salariu al angajatului.
- **Condică de prezență** — evidența zilnică a orelor de intrare și ieșire.
- **Furnizor payroll / outsourcing** — firma externă care calculează salariile.
- **REGES-ONLINE** — registrul electronic al salariaților (platforma nu se integrează cu el).
- **SSM** — securitate și sănătate în muncă.
