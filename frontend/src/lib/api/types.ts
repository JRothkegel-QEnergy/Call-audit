/**
 * Tipos del dominio que consume el front.
 *
 * Son el contrato con el backend (FastAPI): el adaptador mock y el HTTP devuelven
 * exactamente estas formas. Los nombres siguen el glosario de
 * docs/ux/call-audit/03-arquitectura-informacion.md §4.2 y el contrato de capas
 * (.claude/rules/layer-contract.md).
 */

/**
 * `qubico_admin`: Administrador Qubico (Cambio 12). `qubico_viewer`: lectura Qubico, ve lo del admin pero no cambia
 * nada (G13 de docs/ux/admin-prompt-metrics/03-orden-y-detalle-brief.md).
 */
export type Role = "evaluator" | "supervisor" | "qubico_admin" | "qubico_viewer" | "qubico_verifier";

/** Roles que entran a las pantallas del admin (el de lectura solo mira). */
export const isAdminRole = (role: Role | undefined): boolean => role === "qubico_admin" || role === "qubico_viewer";

/** Veredicto del contrato de capas. `not_applicable` se muestra como "Cumple" (D-20, H-48). */
export type Verdict = "compliant" | "non_compliant" | "uncertain" | "not_applicable";

/** Veredicto de una llamada completa (decisión del motor o veredicto final). */
export type CallVerdict = "compliant" | "non_compliant" | "uncertain";

/** Estado del caso (03 §4.3). `awaiting_approval` es nuevo y está pendiente de validar con pipeline-architect (H-34). */
export type CaseStatus =
  | "pending"
  | "in_review"
  | "awaiting_approval"
  | "escalated"
  | "reopened"
  | "overridden"
  | "closed";

export type Speaker = "agent" | "customer" | "other";

/** Permisos por cuenta que activa Qubico. `view_model_io`: ver el panel "Prompt y respuesta del modelo" (D-22). */
export type Permission = "view_model_io" | "manage_catalog";

export interface User {
  id: string;
  name: string;
  email: string;
  role: Role;
  permissions: Permission[];
  /** Cliente de la instalación (un solo cliente en el MVP, H-62). */
  clientName?: string;
  lastLoginAt?: string | null;
  /** Empresa cuyas llamadas ve; null: sin empresa. Solo el admin Qubico ve todas. */
  company?: { id: string; name: string } | null;
}

export interface Agent {
  id: string;
  name: string;
  team: string;
}

export interface Criterion {
  /** Número del criterio en la pauta del cliente (ej. 28). */
  id: number;
  name: string;
  blockId: string;
  critical: boolean;
  /** Sección de la ficha del seguro relevante para este criterio (H-32: debe venir de la rúbrica). */
  productSheetSection?: ProductSheetSectionKey;
}

export interface RubricBlock {
  id: string;
  name: string;
  criterionIds: number[];
}

export interface Rubric {
  id: string;
  version: string;
  blocks: RubricBlock[];
  criteria: Record<number, Criterion>;
}

export interface TranscriptTurn {
  index: number;
  speaker: Speaker;
  startMs: number;
  endMs: number;
  /** Texto ya anonimizado (PII enmascarada en el pre-proceso). */
  text: string;
}

export interface Evidence {
  quote: string;
  startMs: number;
  endMs: number;
  /** false = la cita de la IA no aparece en la transcripción (regla 4 del proyecto). */
  quoteValidated: boolean;
}

/** Hallazgo propuesto por la IA para un criterio. Los criterios sin hallazgo se consideran `compliant`. */
export interface Finding {
  criterionId: number;
  verdict: Verdict;
  confidence: number;
  evidence: Evidence | null;
  /** Citas adicionales a `evidence` (desde v2.8 el criterio 3 lista cada objeción). */
  moreEvidence?: Evidence[];
  /** Criterio 18: motivos de renuncia que sí calzan con lo que dijo el cliente, del más al menos adecuado. */
  suggestedReasons?: SuggestedReason[];
  comment: string;
  /** Solo para el Supervisor 2: `verdict` es el resultado vigente y esto, lo que dijo Qubyt y quién lo cambió. */
  qubyt?: Verdict;
  history?: CriterionChange[];
}

/** Una persona cambió el resultado del criterio. */
export interface CriterionChange {
  role: Role;
  verdict: Verdict;
  comment: string;
  atMs: number | null;
}

export interface SuggestedReason {
  reason: string;
  quote: string;
  quoteValidated: boolean;
}

export type ReviewAction = "confirmed" | "corrected" | "accepted_unchanged" | "added";

export const CORRECTION_REASONS = [
  "Evidencia mal interpretada",
  "Error de transcripción",
  "Criterio ambiguo en la pauta",
  "Evidencia fuera del fragmento",
  "La situación no se dio en la llamada",
  "La IA no detectó el incumplimiento",
  "Otro",
] as const;
export type CorrectionReason = (typeof CORRECTION_REASONS)[number];

export const ESCALATION_REASONS = [
  "Duda de criterio",
  "Posible incumplimiento crítico",
  "Audio inaudible",
  "Otro",
] as const;
export type EscalationReason = (typeof ESCALATION_REASONS)[number];

export const OVERRIDE_REASONS = ["Criterio mal aplicado", "Evidencia mal interpretada", "Otro"] as const;
export type OverrideReason = (typeof OVERRIDE_REASONS)[number];

/** Decisión del evaluador sobre un criterio. */
export interface ItemReview {
  criterionId: number;
  action: ReviewAction;
  verdict: Verdict;
  correctionReason?: CorrectionReason;
  comment?: string;
  /** Solo para `added`: minuto donde el evaluador detectó el hallazgo. */
  atMs?: number;
}

export interface Review {
  caseId: string;
  evaluatorId: string;
  evaluatorName: string;
  items: ItemReview[];
  /** Turnos marcados como mal transcritos. */
  badTranscriptTurns: number[];
  finalVerdict: CallVerdict;
  reviewSeconds: number;
  submittedAt: string;
}

/**
 * Una corrida del modelo sobre la llamada (prompt único con metadatos, Cambio 09).
 * Reemplaza a las capas. Todo lo que trae es lo que efectivamente salió al modelo, ya anonimizado.
 */
export interface ModelRun {
  id: string;
  model: string;
  promptVersion: string;
  rubricVersion: string;
  runAt: string;
  latencyMs: number;
  costUsd: number;
  verdict: CallVerdict;
  appliedRule: string;
  /** Metadatos del caso y fichas de seguro tal como entraron al prompt, en columnas. */
  inputData: { section: string; rows: { field: string; value: string }[] }[];
  /** Prompt enviado, por secciones (system, reglas de revisión, mensaje de usuario). */
  promptSections: { title: string; text: string }[];
  /** Respuesta cruda del modelo (JSON). */
  rawResponse: unknown;
}

export interface Note {
  id: string;
  caseId: string;
  scope: "case" | "finding";
  criterionId: number | null;
  text: string;
  authorId: string;
  authorName: string;
  authorRole: Role;
  createdAt: string;
  editedAt: string | null;
}

/** Veredicto del cliente (ESTADO_CALIDAD): APROBADA → compliant, RECHAZADA → non_compliant. No tiene "Dudosa". */
export type ExternalVerdict = "compliant" | "non_compliant";

export type ProductSheetSectionKey = "customer" | "call" | "category" | "premium" | "refund" | "withdrawal" | "coverages";

/** Ficha del cliente: datos del titular desde la metadata del lote (Cambio 13). Sin enmascarar (D-41). */
export interface Customer {
  fullName: string | null;
  rut: string | null;
  birthDate: string | null;
  email: string | null;
  phone: string | null;
  flow: string | null;
}

export interface ProductSheet {
  productId: string;
  name: string;
  insurer: string;
  /** Datos de esta llamada, de la metadata del lote. */
  callData: { label: string; value: string }[];
  category: string;
  categoryRule: string;
  premiumType: string;
  premiumRefund: string;
  withdrawal: string;
  coverages: { name: string; detail: string }[];
  /** Renunciable / retenible según la metadata ("Sí", "No" o el valor tal como vino) y lo que contradice a la ficha. */
  customerCategory?: { renounceable: string | null; retainable: string | null } | null;
  categoryMismatch?: { field: "renounceable" | "retainable"; metadata: string }[];
  /** Catálogo versionado (Cambio 11): ficha y versión con que se validó la llamada, y la vigente hoy. */
  catalogId?: string | null;
  version?: number | null;
  latestVersion?: number | null;
  /** Ficha completa del catálogo (11-ficha-completa.md): secciones ya rotuladas por el backend. */
  detail?: SheetDetailSection[];
}

export interface SheetDetailTable {
  title: string;
  columns: { key: string; label: string }[];
  rows: Record<string, string>[];
}

export interface SheetDetailSection {
  key: string;
  title: string;
  rows?: { label: string; value: string }[];
  tables?: SheetDetailTable[];
  texts?: { title: string; text: string }[];
}

export interface CaseSummary {
  id: string;
  callId: string;
  callDate: string;
  agent: Agent;
  products: string[];
  engineVerdict: CallVerdict;
  /** Muestra "cumple" incluida al azar como control (HU-AUD-07). */
  sampleCompliant: boolean;
  nonCompliantCount: number;
  uncertainCount: number;
  durationMs: number;
  queuedAt: string;
  status: CaseStatus;
  lockedBy: { id: string; name: string } | null;
  assignedEvaluatorId: string | null;
  hasCritical: boolean;
  /** Veredicto del cliente a nivel de llamada (D-25). Opcional; el backend no lo envía al rol evaluador (D-24, H-58). */
  externalQualityVerdict: ExternalVerdict | null;
}

/** Qué tipificó el ejecutivo (09-info-llamada-y-tipificacion.md). outcome null: el lote no la trae. */
/** Lista oficial de motivos de renuncia, en el orden del prompt de la capa 2 (fuente única). */
export interface RenunciationReasons {
  promptVersion: string;
  reasons: string[];
}

export interface Typification {
  outcome: string | null;
  reason: string | null;
  /** El sistema asumió Retención porque el lote no traía la tipificación (solo lotes desde el 13-nov). */
  assumed: boolean;
  musANeto?: string | null;
}

export interface CaseDetail extends CaseSummary {
  audioUrl: string | null;
  transcript: TranscriptTurn[];
  findings: Finding[];
  productSheets: ProductSheet[];
  /** null: la llamada no trae datos del cliente en la metadata (o se importó antes del Cambio 13). */
  customer?: Customer | null;
  typification?: Typification | null;
  /** Corridas del modelo; la primera es la vigente. Comparar modelos (más de una) queda para después. */
  modelRuns: ModelRun[];
  rubricId: string;
  rubricVersion: string;
  review: Review | null;
  notes: Note[];
  /** Veredicto del cliente por criterio (a futuro, D-25). `null` = no vino. Solo para supervisor. */
  externalItemVerdicts: { criterionId: number; verdict: ExternalVerdict }[] | null;
  /** Comentario libre del cliente, ya enmascarado. Solo para supervisor. */
  externalComment: string | null;
  /** «Observacion Calidad» de la planilla: lo que anotó el evaluador de la corredora. Solo supervisor y admin. */
  externalQualityObservation: string | null;
  /** Solo para el Supervisor 2 (docs/ux/llamadas-diarias §5): resultado vigente por criterio. */
  current?: CurrentResult;
}

export interface CurrentResult {
  /** null: Qubyt no pudo evaluarla y nadie la evaluó. */
  verdict: "compliant" | "non_compliant" | null;
  criteria: Record<number, Verdict>;
  qubyt: Record<number, Verdict>;
  history: Record<number, CriterionChange[]>;
  evaluated: boolean;
  evaluatedBy: string | null;
  /** Última decisión de una persona: se devuelve al guardar para no pisar otra más nueva. */
  decidedAt: string | null;
  badTranscriptTurns: number[];
}

export interface DayTotals {
  calls: number;
  rejected: number;
  approved: number;
  noResult: number;
  evaluated: number;
  notEvaluated: number;
}

export interface DailyCallDays {
  total: number;
  pageSize: number;
  rows: (DayTotals & { date: string })[];
}

export interface DailyCall {
  caseId: string;
  callId: string;
  callDate: string;
  typification: Typification | null;
  verdict: "compliant" | "non_compliant" | null;
  rejected: number[];
  approved: number[];
  evaluated: boolean;
  evaluatedBy: string | null;
  modified: boolean;
}

export interface DailyCalls {
  date: string;
  summary: DayTotals;
  types: string[];
  rejectedCriteria: number[];
  total: number;
  pageSize: number;
  rows: DailyCall[];
}

export interface MyReviewRow {
  caseId: string;
  callId: string;
  callDate: string;
  submittedAt: string;
  status: CaseStatus;
  myVerdict: CallVerdict | null;
  note: string;
}

export type AlertKind = "escalation" | "critical_confirmed";
export type AlertStatus = "new" | "seen" | "handled";

export interface Alert {
  id: string;
  kind: AlertKind;
  status: AlertStatus;
  caseId: string;
  callId: string;
  criterionId: number | null;
  atMs: number | null;
  reason: string;
  comment: string | null;
  raisedBy: string;
  createdAt: string;
  handledComment?: string;
}

export type ReviewFlag = "corrected_ai" | "contradicted_critical" | "fast_review" | "escalated";

export interface PendingApproval {
  caseId: string;
  callId: string;
  evaluatorId: string;
  evaluatorName: string;
  submittedAt: string;
  finalVerdict: CallVerdict;
  reviewSeconds: number;
  flags: ReviewFlag[];
  correctionReasons: CorrectionReason[];
}

export interface Kpis {
  processed: number;
  engineCompliantPct: number;
  engineNonCompliantPct: number;
  engineUncertainPct: number;
  finalCompliancePct: number;
  pendingCases: number;
  oldestPendingHours: number;
  criticalConfirmed: number;
  criticalUnhandled: number;
  dailyCompliance: { date: string; pct: number }[];
  topCriteria: { criterionId: number; pct: number }[];
}

export interface AgentStats {
  agent: Agent;
  audited: number;
  finalCompliancePct: number;
  topCriteria: number[];
  trendPts: number;
  pendingFollowUps: number;
}

export type FollowUpStatus = "pending" | "with_feedback" | "handled";

export interface AgentCallRow {
  caseId: string;
  callId: string;
  criterionId: number;
  followUp: FollowUpStatus;
}

export interface Feedback {
  id: string;
  agentId: string;
  supervisorName: string;
  createdAt: string;
  text: string;
  commitment: string;
  followUpDate: string | null;
  caseIds: string[];
}

export interface AgentDetail {
  stats: AgentStats;
  confirmedCalls: AgentCallRow[];
  aiOnlyCalls: { caseId: string; callId: string; engineVerdict: CallVerdict }[];
  feedback: Feedback[];
}

export interface CriterionStats {
  criterionId: number;
  count: number;
  pct: number;
  deltaPts: number;
}

export interface EvaluatorStats {
  evaluatorId: string;
  name: string;
  casesPerDay: number;
  avgReviewSeconds: number;
  correctsAiPct: number;
  reopenedOrChangedPct: number;
  escalationsPct: number;
}

export type AccountStatus = "invited" | "active" | "deactivated";
/** Solo correo y contraseña; el SSO quedó fuera del MVP (D-28). */
export type LoginMethod = "password";

export interface EvaluatorAccount {
  id: string;
  name: string;
  email: string;
  status: AccountStatus;
  loginMethod: LoginMethod;
}

/** Ramas del árbol de discrepancias (09 §4). */
export type DiscrepancyBranch = "ai_only_fail" | "ai_missed_fail" | "ai_uncertain" | "match";
export type DiscrepancyClassification = "ai_correct" | "ai_wrong";

export interface DiscrepancyRow {
  caseId: string;
  callId: string;
  callDate: string;
  agentName: string;
  aiVerdict: CallVerdict;
  clientVerdict: ExternalVerdict;
  appEvaluatorVerdict: CallVerdict | null;
  branch: DiscrepancyBranch;
  /** Criterios que la IA marcó No cumple. */
  aiFailCriteria: number[];
  classification: DiscrepancyClassification | null;
  classifiedCriteria: number[];
  presentation: "pending" | "presented" | null;
  notesCount: number;
}

export interface QueueFilters {
  agentId?: string;
  engineVerdict?: CallVerdict | "sample";
  blockId?: string;
  callId?: string;
  /** Fecha de la llamada (AAAA-MM-DD). */
  callDate?: string;
  /** Llamadas con este criterio en No cumple o Dudoso. */
  criterionId?: number;
}
