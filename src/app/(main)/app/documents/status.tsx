import { Badge } from "@/components/ui/badge";

export const GENERATED_STATUS_LABELS = {
  generated: "Generat",
  awaiting_signature: "Așteaptă copia semnată",
  signed: "Semnat",
} as const;

export function GeneratedStatusBadge({ status }: { status: keyof typeof GENERATED_STATUS_LABELS }) {
  const variant = status === "signed" ? "success" : status === "awaiting_signature" ? "warning" : "secondary";
  return <Badge variant={variant}>{GENERATED_STATUS_LABELS[status]}</Badge>;
}

/** Whole days since a moment, in Romanian. */
export function ageText(from: Date, now = new Date()) {
  const days = Math.floor((now.getTime() - from.getTime()) / 86_400_000);
  return days <= 0 ? "azi" : days === 1 ? "de 1 zi" : `de ${days} zile`;
}
