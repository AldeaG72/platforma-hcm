import Link from "next/link";
import { ActionButton } from "@/components/action-button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireCompanyRole } from "@/lib/viewer";
import { listTemplates } from "@/server/hr-documents";
import { activateTemplateAction } from "../actions";
import { TemplateUpload } from "./template-upload";

const when = (d: Date) => d.toLocaleDateString("ro-RO", { timeZone: "Europe/Bucharest" });

export default async function TemplatesPage() {
  const viewer = await requireCompanyRole(["hr"]);
  const templates = await listTemplates(viewer.companyId);
  return (
    <div className="grid gap-4">
      <Card>
        <CardHeader>
          <CardTitle>Modele de documente</CardTitle>
          <CardDescription>
            Platforma vine cu modele implicite. Puteți descărca un model, să-l modificați în Word păstrând câmpurile <code>{"{{…}}"}</code> și să-l încărcați ca
            versiune proprie. Documentele deja generate rămân pe versiunea cu care au fost create. Lista câmpurilor: docs/TEMPLATE_FIELDS.md.
          </CardDescription>
        </CardHeader>
      </Card>
      {templates.map((t) => (
        <Card key={t.code}>
          <CardHeader className="pb-2">
            <CardTitle className="flex flex-wrap items-center gap-2 text-base">
              {t.title}
              {t.active ? <Badge>Versiunea {t.active.version} a firmei</Badge> : <Badge variant="secondary">Model implicit</Badge>}
              {t.stage > 3 ? <Badge variant="outline">Folosit din etapa {t.stage}</Badge> : null}
            </CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3 text-sm">
            <div className="flex flex-wrap items-center gap-3">
              <Link prefetch={false} className="underline" href={`/app/settings/templates/${t.code}/0`}>
                Descarcă modelul implicit
              </Link>
              {t.active ? <ActionButton action={activateTemplateAction.bind(null, t.code, 0)}>Revino la modelul implicit</ActionButton> : null}
            </div>
            {t.versions.length ? (
              <ul className="grid gap-1">
                {t.versions.map((v) => (
                  <li key={v.id} className="flex flex-wrap items-center gap-2">
                    <Link prefetch={false} className="underline" href={`/app/settings/templates/${t.code}/${v.version}`}>
                      Versiunea {v.version}
                    </Link>
                    <span className="text-muted-foreground">
                      {v.fileName} · {when(v.createdAt)} · {v.uploadedByName}
                      {v.note ? ` · ${v.note}` : ""}
                    </span>
                    {v.isActive ? <Badge variant="outline">în uz</Badge> : <ActionButton action={activateTemplateAction.bind(null, t.code, v.version)}>Folosește</ActionButton>}
                  </li>
                ))}
              </ul>
            ) : null}
            <TemplateUpload code={t.code} />
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
