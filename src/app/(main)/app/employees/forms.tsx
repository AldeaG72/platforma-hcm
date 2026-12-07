"use client";

import { useActionState } from "react";
import { FormMessage, SubmitButton } from "@/components/forms/form-parts";
import { initialFormState } from "@/lib/form";
import { addContractAction, changeContractAction, createEmployeeAction, updatePersonAction } from "./actions";
import { ContractFields, type ContractOptions } from "./contract-fields";
import { PersonFields } from "./person-fields";

type Values = Record<string, string | number | null | undefined>;

export function NewEmployeeForm({ options }: { options: ContractOptions }) {
  const [state, action] = useActionState(createEmployeeAction, initialFormState);
  return (
    <form action={action} className="grid gap-6" noValidate>
      <FormMessage state={state} />
      <PersonFields state={state} key={`p-${state.nonce ?? 0}`} />
      <ContractFields state={state} options={options} mode="new" key={`c-${state.nonce ?? 0}`} />
      <div>
        <SubmitButton pendingText="Se salvează…">Salvează angajatul</SubmitButton>
      </div>
    </form>
  );
}

export function PersonForm({ personId, defaults }: { personId: string; defaults: Values }) {
  const [state, action] = useActionState(updatePersonAction.bind(null, personId), initialFormState);
  return (
    <form action={action} className="grid gap-6" noValidate>
      <FormMessage state={state} />
      <PersonFields state={state.ok ? { ...initialFormState } : state} defaults={defaults} key={state.nonce ?? state.message ?? 0} />
      <div>
        <SubmitButton>Salvează datele personale</SubmitButton>
      </div>
    </form>
  );
}

export function NewContractForm({ personId, options, defaults }: { personId: string; options: ContractOptions; defaults?: Values }) {
  const [state, action] = useActionState(addContractAction.bind(null, personId), initialFormState);
  return (
    <form action={action} className="grid gap-6" noValidate>
      <FormMessage state={state} />
      <ContractFields state={state} options={options} mode="new" defaults={defaults} key={state.nonce ?? 0} />
      <div>
        <SubmitButton>Salvează contractul</SubmitButton>
      </div>
    </form>
  );
}

export function ChangeContractForm({ personId, contractId, options, defaults }: { personId: string; contractId: string; options: ContractOptions; defaults: Values }) {
  const [state, action] = useActionState(changeContractAction.bind(null, personId, contractId), initialFormState);
  return (
    <form action={action} className="grid gap-6" noValidate>
      <FormMessage state={state} />
      <ContractFields state={state.ok ? initialFormState : state} options={options} mode="change" defaults={defaults} key={state.ok ? state.message : (state.nonce ?? "edit")} />
      <div>
        <SubmitButton>Salvează modificarea</SubmitButton>
      </div>
    </form>
  );
}
