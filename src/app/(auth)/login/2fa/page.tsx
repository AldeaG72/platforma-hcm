import type { Metadata } from "next";
import { SecondFactorForm } from "./second-factor-form";

export const metadata: Metadata = { title: "Verificare în doi pași" };

export default function SecondFactorPage() {
  return <SecondFactorForm />;
}
