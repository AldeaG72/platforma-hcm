# Platforma HCM

Platformă web pentru administrarea personalului, pentru firmele din România. Specificația completă este în [`docs/SPEC.md`](docs/SPEC.md), iar stadiul lucrărilor în [`docs/PROGRESS.md`](docs/PROGRESS.md).

> **Doar date fictive în dezvoltare.** Nu introduceți nume, CNP-uri sau salarii reale.

## Ce trebuie instalat (o singură dată)

- **Node.js 22** sau mai nou: https://nodejs.org
- **PostgreSQL 16**: https://www.postgresql.org/download/ (pe Windows/Mac, instalatorul oficial; la instalare rețineți parola utilizatorului `postgres`)
- **LibreOffice** (opțional, pentru descărcarea documentelor generate ca PDF): https://www.libreoffice.org/download/ . Dacă nu e găsit automat, puneți calea programului `soffice` în `.env.local`, la `SOFFICE_PATH`. Fără LibreOffice, documentele se descarcă în Word și se pot tipări din browser; pontajul și condica se exportă atunci doar în Excel.
- **Poppler** (`pdftoppm`, necesar pentru documentele de luat la cunoștință: paginile PDF se transformă în imagini la încărcare): pe Windows https://github.com/oschwartz10612/poppler-windows/releases , pe macOS `brew install poppler`, pe Linux `apt install poppler-utils`. Dacă nu e găsit automat, puneți calea programului în `.env.local`, la `PDFTOPPM_PATH`.

## Pornire locală

```bash
npm install
```

Creați bazele de date și rolurile (o singură dată). Pe Linux/Mac:

```bash
sudo -u postgres bash scripts/db-setup.sh
```

Pe Windows, rulați comenzile SQL din `scripts/db-setup.sh` în **pgAdmin**, conectat ca `postgres`.

Copiați setările și generați o cheie secretă:

```bash
cp .env.example .env.local
```

Apoi, în `.env.local`, înlocuiți `BETTER_AUTH_SECRET` cu un text aleator de cel puțin 32 de caractere.

```bash
npm run db:migrate
```

```bash
npm run db:seed
```

```bash
npm run dev
```

Deschideți http://localhost:3000.

## Conturi de test (date fictive)

| Cont | Rol |
|---|---|
| `admin@hcm.test` | Administrator platformă |
| `hr@alfa.test`, `radu.hr@alfa.test` | HR la Alfa Distribuție SRL |
| `hr@beta.test` | HR la Beta Servicii IT SRL |
| `alina.dobre@alfa.test` | Angajat și manager (Echipa mea) la Alfa |
| `ioana.neagu@alfa.test` | Angajat la Alfa (cereri de concediu în toate stările; are de citit „Instruire SSM periodică 2026”) |
| `cosmin.barbu@alfa.test` | Angajat la Alfa, cu sold CO negativ |
| `contabil@gamma.test` | Furnizor payroll „Gamma Payroll SRL” (clienți: Alfa și Beta); 2FA la prima intrare |

Parola pentru toate conturile: **`Parola-Test-2026`**

La prima autentificare, conturile de administrator și HR configurează **verificarea în doi pași** (conturile de angajat nu): scanați codul QR cu o aplicație de autentificare de pe telefon (Google Authenticator, Microsoft Authenticator etc.) și introduceți codul afișat.

**Emailurile** (invitații, resetarea parolei) nu se trimit în dezvoltare. Apar în căsuța de test: http://localhost:3000/dev/emails

**Angajați fictivi:** Alfa Distribuție are 27 de persoane (5 departamente, două niveluri de manageri, doi străini, un cumul de funcții – Voicu Andreea, un reangajat – Toma Valentin, o mărire de salariu programată – Dobre Alina, un concediu fără plată în curs – Preda Roxana, o demisie în preaviz – Dinu Laura). Beta Servicii IT are 3 persoane. Documentele încărcate se păstrează privat în folderul `storage/` (setarea `STORAGE_DIR`), care nu intră în Git.

`npm run db:seed` readuce baza de dezvoltare la datele de test inițiale (șterge tot ce ați adăugat).

## Teste

```bash
npm test
```

Rulează testele de logică (sărbători, CUI, parole, roluri) și testele de izolare între firme pe baza de date de test.

```bash
npm run test:e2e
```

Rulează fluxurile principale într-un browser real, pe baza de date separată `hcm_e2e`.

## Structura codului

| Folder | Conținut |
|---|---|
| `src/app` | ecranele (Next.js App Router) și acțiunile de server |
| `src/server` | logica de business pe server (firme, structură, sărbători, utilizatori, personal, dosar, import Excel, documente generate, suspendări, încetări, registre) |
| `src/lib` | autentificare, roluri, jurnal, validări (CUI, CNP, IBAN), calcule (sărbători, zile lucrătoare, perioadă de probă, ierarhie) |
| `src/db` | schema bazei de date și contextul de izolare pe firmă |
| `drizzle` | migrațiile SQL, inclusiv politicile Row Level Security (`0001_rls.sql`, `0003_personnel_rls.sql`) |
| `templates` | modelele de documente Word (câmpurile sunt descrise în [`docs/TEMPLATE_FIELDS.md`](docs/TEMPLATE_FIELDS.md)) |
| `tests` | teste de integrare (bază de date) și end-to-end (browser) |

### Reguli tehnice importante

- Orice acces la datele unei firme trece prin `withContext({ companyId }, …)` (`src/db/context.ts`). Baza de date (Row Level Security) ascunde automat rândurile altor firme.
- Aplicația se conectează cu rolul `hcm_app`, care nu poate ocoli politicile. Migrațiile și seed-ul folosesc rolul `hcm_owner`.
- **Orice tabel nou cu date de firmă** primește `company_id` și o politică RLS într-o migrație, plus un test de izolare (`tests/integration/tenant-isolation.test.ts`, `tests/integration/personnel.test.ts`).
- Fișierele angajaților nu sunt niciodată publice: se servesc doar prin `/api/files/[id]` cu link semnat (5 minute) și sesiune HR a aceleiași firme.
- Documentele generate din modele nu se salvează pe disc: se refac la fiecare descărcare din valorile păstrate în `generated_document`.
- Fiecare pagină și acțiune verifică pe server utilizatorul și rolul (`requireCompanyRole`, `requirePlatformAdmin` din `src/lib/viewer.ts`).
- Modificările de date se scriu în jurnal cu `recordAudit` (valoare veche → nouă). Jurnalul nu poate fi modificat, nici din aplicație, nici de proprietarul bazei de date.
