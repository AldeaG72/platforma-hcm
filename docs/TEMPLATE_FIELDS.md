# Câmpurile din modelele de documente

> Ce înseamnă fiecare `{{câmp}}` din modelele Word (`templates/`) și de unde ia platforma valoarea.
> Punctele marcate **de confirmat** sunt presupuneri care așteaptă confirmarea product owner-ului.

## Cum funcționează

- Modelele sunt fișiere `.docx` obișnuite. Un câmp se scrie `{{nume_camp}}`.
- **Condiție:** textul dintre `{{#daca_x}}` și `{{/daca_x}}` apare doar când condiția e adevărată; `{{^daca_x}}…{{/daca_x}}` apare doar când e falsă.
- **Bloc / buclă:** `{{#bloc}}…{{/bloc}}` apare doar dacă blocul există; pentru o listă (ex. `{{#titluri}}`), rândul se repetă pentru fiecare element.
- Datele se tipăresc `zz.ll.aaaa`; sumele cu separator de mii (`6.200`).
- Înainte de generare, platforma arată **ce lipsește** (câmpurile obligatorii goale) și nu generează până nu sunt completate.
- Câmpurile **manuale** se completează de HR în formularul de generare (numărul deciziei, data etc.).
- Fișierul generat nu se păstrează: în jurnal rămân valorile folosite și versiunea modelului; la fiecare descărcare documentul se reface din ele.
- **Modelele firmei:** în *Setări firmă → Modele*, HR poate încărca propria versiune a unui model. Platforma refuză un model cu câmpuri necunoscute și avertizează dacă lipsesc câmpuri obligatorii. Documentele deja generate rămân pe versiunea cu care au fost făcute.

## Câmpuri comune

| Câmp | Valoare | Sursa |
|---|---|---|
| `angajator_denumire`, `angajator_sediu`, `angajator_reg_com`, `angajator_cui` | Datele firmei | Setări firmă → Date firmă |
| `reprezentant_nume`, `reprezentant_calitate` | Reprezentantul legal și calitatea | Setări firmă → Date firmă |
| `director_nume` | Directorul (dacă lipsește: reprezentantul legal) | Setări firmă → Date firmă |
| `tribunal` | Tribunalul competent | Setări firmă → Date firmă |
| `angajat_nume` | Nume și prenume | Fișa angajatului |
| `angajat_nume_familie`, `angajat_prenume` | Separat | Fișa angajatului |
| `angajat_domiciliu`, `cnp` | | Fișa angajatului → Identitate |
| `ci_serie`, `ci_numar`, `ci_emitent`, `ci_data` | Actul de identitate | Fișa angajatului → Identitate |
| `cim_numar`, `cim_data`, `marca` | Numărul și data contractului, marca | Contract |
| `functie`, `cod_cor`, `departament` | | Contract (valoarea în vigoare) |
| `data_plata_salariu`, `metoda_plata`, `termen_contestare`, `ssm_*` | Valori ale firmei | Setări firmă → Documente |

## Contract individual de muncă (`Contract_individual_munca.docx`)

| Câmp | Valoare |
|---|---|
| `data_inceput` | Data începerii activității |
| `daca_nedeterminata` / `daca_determinata` | Alege clauza C (durata) |
| `data_sfarsit`, `motiv_durata_determinata` | Doar la durată determinată |
| `perioada_proba` | ex. „90 zile calendaristice”, din calculul perioadei de probă |
| `punct_lucru`, `punct_lucru_adresa` | Punctul de lucru din contract |
| `mod_lucru` | Textul clauzei E.2, după modul de lucru (**formularea de confirmat**) |
| `daca_telemunca` | La hibrid și telemuncă adaugă clauza E.4 cu `telemunca_*` (implicit din Setări firmă → Documente, modificabile la generare) |
| `program_lucru` | Program fix: „în intervalul orar 09:00 – 17:30, cu 30 de minute pauză de masă” (din Setări firmă → Programe de lucru); ture / individual: text standard |
| `norma`, `ore_zi`, `ore_saptamana`, `zile_lucru` | Din normă și programul de lucru |
| `salariu_baza`, `zile_co`, `preaviz_concediere`, `preaviz_demisie` | Din contract |
| `denumire_cor` | **Manual:** denumirea ocupației din COR |

## Act adițional (`Act_aditional.docx`)

Un singur act pentru toate modificările cu aceeași dată (SPEC §6.4). Conține **doar blocurile** clauzelor modificate, numerotate I, II, III… în ordine.

| Bloc | Apare când se modifică | Câmpuri |
|---|---|---|
| `bloc_salariu` | salariul de bază | `nr`, `salariu_nou` |
| `bloc_functie` | funcția, codul COR, tipul funcției | `nr`, `nr2`, `functie_noua`, `cod_cor_nou`, `functie_noua_denumire_cor` |
| `bloc_loc_munca` | punctul de lucru | `nr`, `punct_lucru_nou`, `punct_lucru_adresa` |
| `bloc_mod_lucru` | modul de lucru | `nr`, `mod_lucru_nou`; la telemuncă și `nr2` + clauza E.4 (`daca_telemunca`) |
| `bloc_program` | programul, norma, orele pe zi | `nr`, `nr2` + câmpurile de program |
| `bloc_durata` | durata, data de final, temeiul | `nr`, `durata_noua` |
| `bloc_concediu` | zilele de CO | `nr`, `zile_co_nou` |
| `bloc_preaviz` | preavizele | `nr`, `preaviz_concediere_nou`, `preaviz_demisie_nou` |
| `alte_clauze` (listă) | tichetul de masă | `nr`, `text` |

Alte câmpuri: `aa_numar` (numărul AA pe contract), `data_aplicare`, **manual** `aa_data` (trebuie să fie înainte de data aplicării). Departamentul, echipa, centrul de cost și managerul nu cer act adițional (**de confirmat**).

## Decizie de suspendare (`Decizie_suspendare.docx`) și de încetare a suspendării (`Decizie_incetare_suspendare.docx`)

| Câmp | Valoare |
|---|---|
| `tip_suspendare_titlu`, `motiv_suspendare`, `articol_codul_muncii`, `temei_legal_suspendare` | Din temeiul ales (lista din platformă sau text manual la „Alt temei”) |
| `data_inceput_suspendare`, `data_sfarsit_suspendare`, `durata_suspendare` | ex. „31 zile calendaristice” |
| `nr_cerere`, `data_cerere` | Cererea salariatului |
| `data_reluare` | Prima zi de reluare (decizia de încetare a suspendării) |
| `nr_decizie`, `data_decizie` | **Manual** |
| `motiv_reluare` | **Manual** („Având în vedere…”), doar la reluare |

## Dispoziție de încetare (`Dispozitie_incetare.docx`)

| Câmp | Valoare |
|---|---|
| `data_incetare` | Prima zi nelucrată |
| `ultima_zi_lucrata` | Ziua dinaintea încetării |
| `temei_legal_text` | Temeiul legal (din listă sau text manual) |
| `daca_co_compensat`, `zile_co_compensat` | Clauza de compensare a CO neefectuat (sau textul alternativ, dacă nu există zile de compensat) |
| `nr_decizie`, `data_decizie`, `emitent_titlu`, `temei_documente` | **Manual** (emitentul implicit din Setări firmă → Documente) |

## Notă de lichidare (`Nota_lichidare.docx`)

| Câmp | Valoare |
|---|---|
| `debit_*` | Debitele completate de HR în ecranul de lichidare |
| `zile_co_cuvenite`, `zile_co_efectuate`, `sold_co`, `zile_cfp`, `zile_absente`, `zile_cm`, `an_curent` | Cifrele din ecranul de încetare / lichidare |
| `titluri` (listă) | Titluri executorii (pentru moment, gol) |
| `data_nota`, `data_comunicare` | **Manual** |

## Notificare de încetare în perioada de probă (`Notificare_incetare_proba_angajator.docx`)

Câmpuri comune + `perioada_proba`, `data_incetare`, **manual** `nr_decizie`, `data_decizie`. Se poate genera doar la temeiul „Încetare în perioada de probă – la inițiativa angajatorului”.

## Cereri de concediu (`Cerere_concediu_odihna.docx`, `Cerere_nastere_copil_paternal.docx`, `Cerere_casatorie_salariat.docx`, `Cerere_casatorie_copil.docx`, `Cerere_deces.docx`, `Cerere_donare_sange.docx`)

Se generează de HR din pagina cererii („Generează cererea din model”); valorile vin din cererea de concediu.

| Câmp | Valoare | Sursa |
|---|---|---|
| `nr_zile` | Zilele concediului | Cererea (lucrătoare sau calendaristice, după tip) |
| `data_inceput`, `data_sfarsit` | Perioada | Cererea |
| `data_cerere` | Data trimiterii | Cererea |
| `manager_nume` | Managerul din contract | Contract |
| `copil_relatie` | Copilul (căsătoria copilului) | Cererea |
| `ruda_decedata` | Gradul de rudenie | Cererea |
| `data_eveniment` | Data nașterii / căsătoriei / decesului | Cererea |
| `daca_puericultura` | Blocul despre cursul de puericultură (paternal) | Întotdeauna fals deocamdată — **de confirmat** |
| `nr_inregistrare`, `data_inregistrare` | Numărul din registrul de intrări | Registrul ales la generare |

## Decizie de primă (`Decizie_prima.docx`)

Se generează de HR din „Variabilele lunii” („Generează decizia (Word)”), din variabilele lunii ale căror tipuri sunt marcate „intră în decizia de primă”.

| Câmp | Valoare | Sursa |
|---|---|---|
| `{{#prime}} … {{/prime}}` | Câte un rând pe angajat | Variabilele lunii (sumele aceluiași angajat se adună) |
| `nr_crt` | Numărul rândului | Calculat |
| `angajat_nume` | Numele angajatului | Fișa persoanei |
| `valoare_prima` | Suma (lei, cu două zecimale) | Variabilele lunii |
| `total_prime` | Totalul primelor | Calculat |
| `luna_prime`, `an_prime` | Luna (în litere) și anul | Luna aleasă |
| `nr_decizie`, `data_decizie` | Numărul și data deciziei | Introduse de HR la generare (nu din registru — **de confirmat**) |

## Adeverințe din solicitări (`Adeverinta_salariat.docx`, `Adeverinta_vechime.docx`, `Adeverinta_stagiu_cotizare.docx`)
Se generează din pagina solicitării (traseul „doar HR”), pentru contractul ales de angajat. Pe lângă câmpurile comune:

| Câmp | Sursa |
|---|---|
| `{{scop_adeverinta}}` | scopul scris de angajat în solicitare |
| `{{data_emitere}}` | data generării |
| `{{nr_inregistrare}}`, `{{data_inregistrare}}` | numărul și data din registrul de adeverințe (alocate la generare) |
| `{{#daca_detalii}}…{{/daca_detalii}}` | secțiune opțională cu detalii; implicit ascunsă (**de confirmat** ce detalii se cer) |

Scanul semnat devine copia semnată a documentului și apare la angajat în „Documente”.

## Calcule folosite în documente

| Calcul | Regula | Stare |
|---|---|---|
| Data propusă la demisie | Preavizul (zile lucrătoare din contract) curge din ziua de după cerere, fără weekend și sărbători; încetarea = ziua de după ultima zi de preaviz | **de confirmat** |
| CO cuvenit în anul încetării | Zile CO/an × zilele calendaristice lucrate în an / zilele anului, **rotunjit la cel mai apropiat întreg** | **de confirmat** (SPEC §14) |
| CO de compensat | Cuvenit − efectuat (HR poate corecta) | |
| Ultima zi lucrată | Data încetării − 1 zi | |

## De confirmat

1. Lista temeiurilor de încetare și de suspendare din platformă (textele legale apar în decizii).
2. Numărarea preavizului de demisie (vezi tabelul de mai sus).
3. Rotunjirea CO cuvenit la încetare.
4. Formularea clauzei „Modul de lucru” (E.2) pentru fiecare mod.
5. Numărul de înregistrare din registrul contractelor = numărul contractului (propus implicit la generarea contractului).
6. Cererile de concediu: cine semnează „Se aprobă” (reprezentantul legal sau directorul + managerul) și blocul de puericultură din cererea de concediu paternal.
7. Cererea de demisie și cererile CFP / concediu pentru studii nu au încă model marcat (etapa 7).
