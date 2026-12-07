"use client";

import { useState } from "react";
import { Field, FormSection, labelOptions, SelectField, toOptions } from "@/components/forms/form-parts";
import type { FormState } from "@/lib/form";
import { EDUCATION_LEVELS, GENDER_LABELS, ID_DOC_TYPES, MARITAL_STATUSES } from "@/lib/personnel-labels";
import { parseCnp } from "@/lib/validation/cnp";

type Values = Record<string, string | number | null | undefined>;

/** Identity, documents, addresses, contact, education and bank details (SPEC §5.2). */
export function PersonFields({ state, defaults = {} }: { state: FormState; defaults?: Values }) {
  const v = (k: string) => state.values?.[k] ?? (defaults[k] === null || defaults[k] === undefined ? undefined : String(defaults[k]));
  const [cnp, setCnp] = useState(v("cnp") ?? "");
  const [citizenship, setCitizenship] = useState(v("citizenship") ?? "română");
  const parsed = cnp.replace(/\s/g, "").length === 13 ? parseCnp(cnp) : null;
  const foreign = citizenship.trim().toLowerCase() !== "română";

  return (
    <>
      <FormSection title="Identitate">
        <Field name="lastName" label="Nume" state={state} required defaultValue={v("lastName")} autoComplete="off" />
        <Field name="firstName" label="Prenume" state={state} required defaultValue={v("firstName")} autoComplete="off" />
        <Field name="citizenship" label="Cetățenie" state={state} defaultValue={citizenship} onChange={(e) => setCitizenship(e.target.value)} />
        <Field
          name="cnp"
          label="CNP"
          state={state}
          required={!foreign}
          sensitive
          inputMode="numeric"
          maxLength={13}
          defaultValue={v("cnp")}
          onChange={(e) => setCnp(e.target.value)}
          hint={
            parsed
              ? parsed.ok
                ? `Valid – născut(ă) la ${parsed.info.birthDate.split("-").reverse().join(".")}, ${parsed.info.gender === "M" ? "masculin" : "feminin"}.`
                : parsed.error
              : foreign
                ? "Opțional pentru cetățenii străini."
                : "Data nașterii și genul se completează automat din CNP."
          }
        />
        {!parsed?.ok ? (
          <>
            <Field name="birthDate" label="Data nașterii" type="date" state={state} defaultValue={v("birthDate")} sensitive />
            <SelectField name="gender" label="Gen" options={labelOptions(GENDER_LABELS)} state={state} defaultValue={v("gender")} />
          </>
        ) : null}
        <SelectField name="maritalStatus" label="Stare civilă" options={toOptions(MARITAL_STATUSES)} state={state} defaultValue={v("maritalStatus")} sensitive />
      </FormSection>
      <FormSection title="Act de identitate">
        <SelectField name="idDocType" label="Tip act" options={toOptions(ID_DOC_TYPES)} state={state} defaultValue={v("idDocType")} />
        <Field name="idSeries" label="Serie" state={state} defaultValue={v("idSeries")} sensitive />
        <Field name="idNumber" label="Număr" state={state} defaultValue={v("idNumber")} sensitive />
        <Field name="idIssuer" label="Emis de" state={state} defaultValue={v("idIssuer")} />
        <Field name="idIssuedOn" label="Data emiterii" type="date" state={state} defaultValue={v("idIssuedOn")} />
        <Field name="idExpiresOn" label="Data expirării" type="date" state={state} defaultValue={v("idExpiresOn")} hint="Expirarea apare în alerte." />
      </FormSection>
      {foreign ? (
        <FormSection title="Cetățean străin" description="Permisele apar în alerte înainte de expirare.">
          <Field name="residencePermitNo" label="Permis de ședere – număr" state={state} defaultValue={v("residencePermitNo")} />
          <Field name="residencePermitExpiresOn" label="Permis de ședere – expiră" type="date" state={state} defaultValue={v("residencePermitExpiresOn")} />
          <div />
          <Field name="workPermitNo" label="Aviz/permis de muncă – număr" state={state} defaultValue={v("workPermitNo")} />
          <Field name="workPermitIssuedOn" label="Aviz/permis de muncă – emis" type="date" state={state} defaultValue={v("workPermitIssuedOn")} />
          <Field name="workPermitExpiresOn" label="Aviz/permis de muncă – expiră" type="date" state={state} defaultValue={v("workPermitExpiresOn")} />
        </FormSection>
      ) : null}
      <FormSection title="Adrese și contact">
        <Field name="domicileAddress" label="Domiciliu" state={state} defaultValue={v("domicileAddress")} className="sm:col-span-2 lg:col-span-3" sensitive />
        <Field name="residenceAddress" label="Adresă de reședință (dacă diferă)" state={state} defaultValue={v("residenceAddress")} className="sm:col-span-2 lg:col-span-3" sensitive />
        <Field name="personalEmail" label="Email personal" type="email" state={state} defaultValue={v("personalEmail")} />
        <Field name="personalPhone" label="Telefon personal" type="tel" state={state} defaultValue={v("personalPhone")} />
        <div className="hidden lg:block" />
        <Field name="workEmail" label="Email de serviciu" type="email" state={state} defaultValue={v("workEmail")} />
        <Field name="workPhone" label="Telefon de serviciu" type="tel" state={state} defaultValue={v("workPhone")} />
        <div className="hidden lg:block" />
        <Field name="emergencyContactName" label="Contact pentru urgențe – nume" state={state} defaultValue={v("emergencyContactName")} />
        <Field name="emergencyContactPhone" label="Contact pentru urgențe – telefon" type="tel" state={state} defaultValue={v("emergencyContactPhone")} />
      </FormSection>
      <FormSection title="Studii">
        <SelectField name="educationLevel" label="Nivel" options={toOptions(EDUCATION_LEVELS)} state={state} defaultValue={v("educationLevel")} />
        <Field name="educationInstitution" label="Instituție" state={state} defaultValue={v("educationInstitution")} />
        <Field name="educationSpecialization" label="Specializare" state={state} defaultValue={v("educationSpecialization")} />
      </FormSection>
      <FormSection title="Cont bancar">
        <Field name="iban" label="IBAN" state={state} defaultValue={v("iban")} className="sm:col-span-2" sensitive hint="Se verifică cifrele de control; banca se completează automat." />
        <Field name="bankName" label="Banca" state={state} defaultValue={v("bankName")} />
      </FormSection>
    </>
  );
}
