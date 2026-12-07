// Word template engine (SPEC §6.3): .docx files with {{field}}, loops
// {{#list}}…{{/list}} and conditions {{#daca_x}}…{{/daca_x}} / {{^daca_x}}…{{/daca_x}}.
// Rendering happens in memory: the generated file is never stored (SPEC §3.3).
import "server-only";
import Docxtemplater from "docxtemplater";
import PizZip from "pizzip";

export type TemplateData = Record<string, unknown>;

const OPTIONS = {
  delimiters: { start: "{{", end: "}}" },
  paragraphLoop: true,
  linebreaks: true,
};

export class TemplateError extends Error {}

function load(buffer: Buffer | Uint8Array) {
  try {
    return new PizZip(buffer);
  } catch {
    throw new TemplateError("Fișierul nu este un document Word (.docx) valid.");
  }
}

function describe(e: unknown): string {
  const err = e as { properties?: { errors?: { properties?: { explanation?: string } }[] } };
  const list = err.properties?.errors?.map((x) => x.properties?.explanation).filter(Boolean) ?? [];
  return list.length ? list.slice(0, 5).join("; ") : e instanceof Error ? e.message : String(e);
}

/** Every tag of a template: plain fields and section (loop/condition) names. */
export function templateTags(buffer: Buffer | Uint8Array): { fields: string[]; sections: string[] } {
  let doc: Docxtemplater;
  try {
    doc = new Docxtemplater(load(buffer), OPTIONS);
  } catch (e) {
    if (e instanceof TemplateError) throw e;
    throw new TemplateError(`Modelul are etichete greșite: ${describe(e)}`);
  }
  const fields = new Set<string>();
  const sections = new Set<string>();
  const parts = ["word/document.xml", "word/header1.xml", "word/header2.xml", "word/header3.xml", "word/footer1.xml", "word/footer2.xml", "word/footer3.xml"];
  for (const part of parts) {
    if (!doc.getZip().file(part)) continue;
    for (const m of doc.getFullText(part).matchAll(/\{\{\s*([#^/]?)\s*([^{}]+?)\s*\}\}/g)) {
      if (m[1] === "#" || m[1] === "^") sections.add(m[2]);
      else if (!m[1]) fields.add(m[2]);
    }
  }
  return { fields: [...fields].sort(), sections: [...sections].sort() };
}

/** Renders a template to a new .docx buffer. Missing values render as empty text. */
export function renderDocx(buffer: Buffer | Uint8Array, data: TemplateData): Buffer {
  let doc: Docxtemplater;
  try {
    doc = new Docxtemplater(load(buffer), { ...OPTIONS, nullGetter: () => "" });
    doc.render(data);
  } catch (e) {
    if (e instanceof TemplateError) throw e;
    throw new TemplateError(`Modelul nu a putut fi completat: ${describe(e)}`);
  }
  return doc.getZip().generate({ type: "nodebuffer", compression: "DEFLATE" }) as Buffer;
}
