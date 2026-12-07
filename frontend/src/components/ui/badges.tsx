import { Building2, Check, HelpCircle, Lock, X } from "lucide-react";
import type { CallVerdict, Verdict } from "@/lib/api/types";
import { cn } from "@/lib/cn";
import { CALL_VERDICT, ITEM_VERDICT, type Tone } from "@/lib/verdicts";

const ICON: Record<Tone, typeof Check> = { fail: X, doubt: HelpCircle, pass: Check };

/** Resultado de un criterio: rectangular (Cumple / No cumple / Dudoso). */
export function ItemVerdictBadge({ verdict }: { verdict: Verdict }) {
  const { label, tone } = ITEM_VERDICT[verdict];
  const Icon = ICON[tone];
  return (
    <span className={cn("vt", `vt-${tone}`)}>
      <Icon size={14} aria-hidden />
      {label}
    </span>
  );
}

/** Veredicto de la llamada: píldora (Cumple / No cumple / Dudosa). */
export function CallVerdictBadge({ verdict }: { verdict: CallVerdict }) {
  const { label, tone } = CALL_VERDICT[verdict];
  const Icon = ICON[tone];
  return (
    <span className={cn("ct", `ct-${tone}`)}>
      <Icon size={14} aria-hidden />
      {label}
    </span>
  );
}

/** Resultado de la llamada para el Supervisor 2: Aprobada / Rechazada, como en el reporte diario. */
export function OutcomeBadge({ verdict }: { verdict: "compliant" | "non_compliant" | null }) {
  if (!verdict) return <StatusBadge>Sin resultado</StatusBadge>;
  const rejected = verdict === "non_compliant";
  const Icon = rejected ? X : Check;
  return (
    <span className={cn("ct", rejected ? "ct-fail" : "ct-approved")}>
      <Icon size={14} aria-hidden />
      {rejected ? "Rechazada" : "Aprobada"}
    </span>
  );
}

export function StatusBadge({
  children,
  tone = "neutral",
  locked,
  title,
}: {
  children: React.ReactNode;
  tone?: "neutral" | "blue" | "ink" | "fail" | "doubt";
  locked?: boolean;
  title?: string;
}) {
  if (tone === "fail" || tone === "doubt") {
    return (
      <span className={cn("vt", `vt-${tone}`)} title={title}>
        {children}
      </span>
    );
  }
  return (
    <span className={cn("st", tone === "blue" && "st-blue", tone === "ink" && "st-ink")} title={title}>
      {locked && <Lock size={12} aria-hidden />}
      {children}
    </span>
  );
}

/** Fuente del dato: "Según IA" (contorno punteado) o "Confirmado" (sólido tinta). */
export function SourceBadge({ source }: { source: "ai" | "human" | "queue" | "client" }) {
  if (source === "client")
    return (
      <span
        className="src border-solid"
        title="Veredicto de la planilla de calidad. Aprobado = Cumple · Rechazado = No cumple."
      >
        <Building2 size={12} aria-hidden />
        Planilla de calidad
      </span>
    );
  if (source === "human")
    return (
      <span className="src src-human" title="Dato evaluado por una persona">
        Confirmado
      </span>
    );
  if (source === "queue") return <span className="src">Cola</span>;
  return (
    <span className="src" title="Dato aún sin evaluación humana">
      Según IA
    </span>
  );
}
