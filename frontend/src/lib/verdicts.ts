import type { CallVerdict, CaseStatus, ReviewFlag, Role, Verdict } from "./api/types";

export type Tone = "fail" | "doubt" | "pass";

/** Resultado por MOTIVO (D-20): Cumple / No cumple / Dudoso (D-109: misma palabra que la llamada). `not_applicable` se muestra como Cumple. */
export const ITEM_VERDICT: Record<Verdict, { label: string; tone: Tone }> = {
  non_compliant: { label: "No cumple", tone: "fail" },
  uncertain: { label: "Dudoso", tone: "doubt" },
  compliant: { label: "Cumple", tone: "pass" },
  not_applicable: { label: "Cumple", tone: "pass" },
};

/** Veredicto de LLAMADA: Cumple / No cumple / Dudosa. */
export const CALL_VERDICT: Record<CallVerdict, { label: string; tone: Tone }> = {
  non_compliant: { label: "No cumple", tone: "fail" },
  uncertain: { label: "Dudosa", tone: "doubt" },
  compliant: { label: "Cumple", tone: "pass" },
};

/** Estados del caso según el rol (03 §4.3). */
export function caseStatusLabel(
  status: CaseStatus,
  role: Role,
  opts?: { lockedByMe?: boolean; lockedByName?: string },
): string {
  switch (status) {
    case "pending":
      return "Pendiente";
    case "in_review":
      if (role === "evaluator") return opts?.lockedByMe ? "En evaluación por ti" : `En evaluación por ${opts?.lockedByName ?? "otra persona"}`;
      return `En evaluación · ${opts?.lockedByName ?? ""}`.trim();
    case "awaiting_approval":
      return role === "evaluator" ? "Esperando aprobación" : "Por aprobar";
    case "escalated":
      return "Escalado";
    case "reopened":
      return role === "evaluator" ? "Reabierto por el supervisor" : "Reabierto";
    case "overridden":
      return role === "evaluator" ? "Cambiado por el supervisor" : "Cambiado y cerrado";
    case "closed":
      return "Cerrado";
  }
}

export const REVIEW_FLAG_LABEL: Record<ReviewFlag, string> = {
  corrected_ai: "Corrigió a la IA",
  contradicted_critical: "Contradijo en un crítico",
  fast_review: "Evaluación rápida (menos de 60 s)",
  escalated: "Escaló el caso",
};
