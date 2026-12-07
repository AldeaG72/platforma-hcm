"use client";

import { useActionState, useState } from "react";
import { ActionButton } from "@/components/action-button";
import { FieldErrors, FormMessage, SubmitButton } from "@/components/forms/form-parts";
import { ActiveBadge } from "@/components/status-badges";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, NativeSelect } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { initialFormState, type FormState } from "@/lib/form";
import { createStructureAction, setStructureActiveAction, updateStructureAction } from "../actions";

type FieldDef = { name: string; label: string; options?: { id: string; name: string }[] };
type Item = { id: string; isActive: boolean; values: Record<string, string>; display?: Record<string, string> };

function Inputs({ fields, state, defaults, idPrefix }: {
  fields: FieldDef[];
  state: FormState;
  defaults?: Record<string, string>;
  idPrefix: string;
}) {
  return (
    <>
      {fields.map((f) => {
        const id = `${idPrefix}-${f.name}`;
        const value = state.values?.[f.name] ?? defaults?.[f.name] ?? "";
        return (
          <div key={f.name} className="grid gap-1.5">
            <Label htmlFor={id}>{f.label}</Label>
            {f.options ? (
              <NativeSelect id={id} name={f.name} defaultValue={value} key={value} required>
                <option value="">— alegeți —</option>
                {f.options.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </NativeSelect>
            ) : (
              <Input id={id} name={f.name} defaultValue={value} key={value} required />
            )}
            <FieldErrors errors={state.fieldErrors?.[f.name]} />
          </div>
        );
      })}
    </>
  );
}

function AddForm({ kind, fields }: { kind: string; fields: FieldDef[] }) {
  const [state, action] = useActionState(createStructureAction.bind(null, kind), initialFormState);
  return (
    <form action={action} className="grid gap-3 rounded-md border bg-muted/40 p-4">
      <div className={`grid gap-3 ${fields.length > 1 ? "sm:grid-cols-2" : ""}`}>
        <Inputs fields={fields} state={state.ok ? initialFormState : state} idPrefix={`add-${kind}`} />
      </div>
      <div>
        <SubmitButton pendingText="Se adaugă…">Adaugă</SubmitButton>
      </div>
    </form>
  );
}

function EditRow({ kind, item, fields, onDone }: { kind: string; item: Item; fields: FieldDef[]; onDone: () => void }) {
  const [state, action] = useActionState(async (prev: FormState, fd: FormData) => {
    const result = await updateStructureAction(kind, item.id, prev, fd);
    if (result.ok) onDone();
    return result;
  }, initialFormState);
  return (
    <TableRow>
      <TableCell colSpan={fields.length + 2}>
        <form action={action} className="grid gap-3">
          <FormMessage state={state.ok ? initialFormState : { ...state, message: undefined }} />
          <div className={`grid gap-3 ${fields.length > 1 ? "sm:grid-cols-2" : ""}`}>
            <Inputs fields={fields} state={state} defaults={item.values} idPrefix={`edit-${item.id}`} />
          </div>
          <div className="flex gap-2">
            <SubmitButton>Salvează</SubmitButton>
            <Button type="button" variant="ghost" onClick={onDone}>
              Renunță
            </Button>
          </div>
        </form>
      </TableCell>
    </TableRow>
  );
}

export function StructureCard({ kind, title, fields, items, emptyHint }: {
  kind: string;
  title: string;
  fields: FieldDef[];
  items: Item[];
  emptyHint?: string;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-4">
        {items.length ? (
          <Table>
            <TableHeader>
              <TableRow>
                {fields.map((f) => (
                  <TableHead key={f.name}>{f.label}</TableHead>
                ))}
                <TableHead className="hidden sm:table-cell">Stare</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((item) =>
                editing === item.id ? (
                  <EditRow key={item.id} kind={kind} item={item} fields={fields} onDone={() => setEditing(null)} />
                ) : (
                  <TableRow key={item.id} className={item.isActive ? "" : "text-muted-foreground"}>
                    {fields.map((f) => (
                      <TableCell key={f.name}>{item.display?.[f.name] ?? item.values[f.name]}</TableCell>
                    ))}
                    <TableCell className="hidden sm:table-cell">
                      <ActiveBadge active={item.isActive} />
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-col items-end gap-1 sm:flex-row sm:justify-end sm:gap-2">
                        <Button type="button" size="sm" variant="outline" onClick={() => setEditing(item.id)}>
                          Modifică
                        </Button>
                        <ActionButton action={setStructureActiveAction.bind(null, kind, item.id, !item.isActive)} variant="ghost">
                          {item.isActive ? "Dezactivează" : "Activează"}
                        </ActionButton>
                      </div>
                    </TableCell>
                  </TableRow>
                ),
              )}
            </TableBody>
          </Table>
        ) : (
          <p className="text-sm text-muted-foreground">Nimic adăugat încă.</p>
        )}
        {emptyHint ? <p className="text-sm text-muted-foreground">{emptyHint}</p> : <AddForm kind={kind} fields={fields} />}
      </CardContent>
    </Card>
  );
}
