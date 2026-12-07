// Template engine against the real templates in templates/.
import { readFileSync } from "node:fs";
import mammoth from "mammoth";
import PizZip from "pizzip";
import { describe, expect, it } from "vitest";
import { TEMPLATES, TEMPLATE_CODES } from "@/lib/template-catalog";
import { renderDocx, templateTags, TemplateError } from "./render";

const file = (name: string) => readFileSync(`templates/${name}`);
const text = async (docx: Buffer) => (await mammoth.extractRawText({ buffer: docx })).value;

describe("template engine", () => {
  it("reads the fields, loops and conditions of every template", () => {
    for (const code of TEMPLATE_CODES) {
      const tags = templateTags(file(TEMPLATES[code].file));
      expect(tags.fields.length, code).toBeGreaterThan(3);
    }
    const aa = templateTags(file("Act_aditional.docx"));
    expect(aa.sections).toEqual(expect.arrayContaining(["bloc_salariu", "bloc_functie", "bloc_mod_lucru", "daca_telemunca", "alte_clauze"]));
    expect(templateTags(file("Adeverinta_stagiu_cotizare.docx")).sections).toContain("luni");
  });

  it("every value required by the catalog exists in its template", () => {
    for (const code of TEMPLATE_CODES) {
      const tags = templateTags(file(TEMPLATES[code].file));
      const all = new Set([...tags.fields, ...tags.sections]);
      for (const f of [...TEMPLATES[code].required, ...TEMPLATES[code].manual.map((m) => m.key)]) {
        expect(all.has(f), `${code}: {{${f}}}`).toBe(true);
      }
    }
  });

  it("composes an addendum only from the clause blocks of the grouped changes, numbered in order", async () => {
    const out = await text(
      renderDocx(file("Act_aditional.docx"), {
        aa_numar: "2",
        angajat_nume: "Ionescu Ana",
        bloc_salariu: { nr: "I", salariu_nou: "6.200" },
        bloc_concediu: { nr: "II", zile_co_nou: "25" },
        alte_clauze: [{ nr: "III", text: "Salariatul beneficiază de tichete de masă." }],
      }),
    );
    expect(out).toContain("ACT ADIȚIONAL nr. 2");
    expect(out).toContain("I. Litera I. „Salariul”");
    expect(out).toContain("6.200 lei");
    expect(out).toContain("II. Litera H. „Concediul”");
    expect(out).toContain("25 zile lucrătoare");
    expect(out).toContain("III. Salariatul beneficiază de tichete de masă.");
    expect(out).not.toContain("Felul muncii");
    expect(out).not.toContain("telemuncă");
    expect(out).not.toContain("{{");
  });

  it("adds the telework clause only when the condition is true", async () => {
    const base = { bloc_mod_lucru: { nr: "I", nr2: "II", mod_lucru_nou: "telemuncă" }, telemunca_zile: "zilele de luni" };
    expect(await text(renderDocx(file("Act_aditional.docx"), { ...base, daca_telemunca: true }))).toContain("II. Litera E. „Locul de muncă” se completează cu punctul 4");
    expect(await text(renderDocx(file("Act_aditional.docx"), { ...base, daca_telemunca: false }))).not.toContain("punctul 4");
  });

  it("fills the contract for a fixed-term contract and leaves nothing unreplaced", async () => {
    const out = await text(
      renderDocx(file("Contract_individual_munca.docx"), {
        cim_numar: "15",
        angajat_nume: "Pop Dan",
        daca_determinata: true,
        daca_nedeterminata: false,
        data_sfarsit: "31.12.2027",
        motiv_durata_determinata: "înlocuirea unui salariat absent",
        perioada_proba: "15 zile lucrătoare",
      }),
    );
    expect(out).toContain("C. Durata contractului: determinată, până la data de 31.12.2027, pentru înlocuirea unui salariat absent");
    expect(out).toContain("D. Perioada de probă: durata de 15 zile lucrătoare.");
    expect(out).not.toContain("{{");
    // Only the signature lines keep dots.
    expect(out.split("Prezentul contract individual de muncă s-a încheiat")[0]).not.toMatch(/……|\.\.\.\.\./);
  });

  it("loops over table rows (contribution certificate)", async () => {
    const out = await text(renderDocx(file("Adeverinta_stagiu_cotizare.docx"), { luni: [{ luna: "ianuarie", an: "2027" }, { luna: "februarie", an: "2027" }] }));
    expect(out).toContain("ianuarie");
    expect(out).toContain("februarie");
  });

  it("refuses a file that is not a Word document and a template with broken tags", () => {
    expect(() => templateTags(Buffer.from("not a zip"))).toThrow(TemplateError);
    const zip = new PizZip(file("Decizie_suspendare.docx"));
    const xml = zip.file("word/document.xml")!.asText().replace("{{nr_decizie}}", "{{#nr_decizie}}");
    zip.file("word/document.xml", xml);
    expect(() => templateTags(zip.generate({ type: "nodebuffer" }))).toThrow(/etichete greșite/);
  });
});
