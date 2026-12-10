/**
 * Tipos del Administrador Qubico (Cambio 12). Misma forma que las respuestas de src/call_audit/api/routes_admin.py.
 */
import type { AccountStatus, Permission, Role, SuggestedReason, Typification } from "./types";

export interface UserAccount {
  id: string;
  name: string;
  email: string;
  role: Role;
  /** "invite_expired": invitada y el enlace venció (Cambio 12 §4.1). */
  status: AccountStatus | "invite_expired";
  loginMethod: "password";
  permissions: Permission[];
  lastLoginAt: string | null;
  createdBy: string;
  createdAt: string | null;
  /** Empresa cuyas llamadas ve; null: sin empresa (si no es admin, no ve llamadas). El admin Qubico nunca tiene. */
  company: CompanyRef | null;
}

export interface CompanyRef {
  id: string;
  name: string;
}

/** Empresa (S4P, ...): agrupa personas y llamadas. */
export interface Company extends CompanyRef {
  userCount: number;
  caseCount: number;
  createdAt: string;
}

/** Reporte diario (docs/ux/reporte-diario): un día de llamadas de una empresa. */
export interface ReportDay {
  date: string;
  calls: number;
  latestVersion: number | null;
  /** Cambió algo desde la última versión emitida. */
  hasChanges: boolean;
}

export interface ReportVersion {
  id: string;
  version: number;
  callCount: number;
  createdAt: string;
  createdBy: string;
  fileName: string;
  /** Es la última versión, no se ha subido y la empresa tiene SFTP. */
  canUpload: boolean;
  uploadedAt: string | null;
  uploadedBy: string | null;
}

export interface ReportPreview {
  date: string;
  calls: number;
  reviewed: number;
  approved: number;
  rejected: number;
  notEvaluated: number;
  /** Por criterio de la rúbrica, sobre las llamadas evaluadas del día (§3.2). */
  criteria: CriterionRejections[];
  hasChanges: boolean;
  versions: ReportVersion[];
}

export interface CriterionRejections {
  criterionId: number;
  description: string;
  /** Llamadas con el criterio en NO CUMPLE. */
  rejected: number;
  /** De esas, en cuántas es el único criterio en NO CUMPLE. */
  only: number;
}

export type PromptVersionStatus = "draft" | "testing" | "test_failed" | "tested" | "active" | "retired";
export type PromptSource = "yaml" | "text" | "bench" | "repo";

export interface ReferenceMetrics {
  kind: "client" | "app_evaluators";
  n: number;
  matchRate: number;
  uncertainRate: number;
  aiOnlyFail: number;
  aiMissedFail: number;
  unvalidatedQuoteRate: number;
}

export interface EvaluationMetrics {
  references: ReferenceMetrics[];
  costPerCallUsd: number;
  latencyMsP50: number;
  latencyMsP95: number;
  /** Cuántas llamadas marcó incumplidas cada criterio. */
  byCriterion: { criterionId: number; failCount: number }[];
  /** Contra la planilla de la corredora por criterio (golden_split.summary). Tasas como fracción 0-1. null si no hay marca por criterio. */
  criterionScores?: CriterionScores | null;
  /** Mosaico IA vs evaluador (docs/ux/admin-prompt-metrics/02-mosaico-propuesta.md §11). null sin planilla por criterio. */
  agreement?: Agreement | null;
}

/** Conteos enteros; agree + undecided + promptFn + promptFp + reviewer = n. */
export interface AgreementBreakdown {
  n: number;
  agree: number;
  undecided: number;
  /** Rojo: IA Sí / Evaluador No, no atribuido al evaluador. */
  promptFn: number;
  /** Amarillo: IA No / Evaluador Sí, no atribuido al evaluador. */
  promptFp: number;
  /** Azul = reviewerFn + reviewerFp. */
  reviewer: number;
  reviewerFn: number;
  reviewerFp: number;
  /** Solo en byCall: llamadas que el evaluador aprobó / rechazó (bases de FP y FN, 05-numeros-propuesta.md §3). */
  approved?: number;
  rejected?: number;
}

/** Desacuerdos por criterio de un criterio (05-numeros-propuesta.md §4.1-5). fn/fp sin el azul; el azul aparte. */
export interface AgreementCriterion {
  criterionId: number;
  fn: number;
  fp: number;
  reviewerFn: number;
  reviewerFp: number;
  undecided: number;
}

export interface CauseAnalysis {
  status: "none" | "running" | "done" | "failed";
  costUsd?: number | null;
  estimatedCostUsd?: number | null;
  finishedAt?: string | null;
  error?: string | null;
  /** Llamadas en desacuerdo con el evaluador. */
  disagreements: number;
  /** false en pruebas anteriores al loop (no guardaron hallazgos) y en la vigente: no se puede analizar la causa. */
  findingsStored: boolean;
}

export interface Agreement {
  byCall: AgreementBreakdown;
  byCallCriterion: AgreementBreakdown;
  /** Criterios de la pauta (n de byCallCriterion = llamadas × criteria). */
  criteria: number;
  causeAnalysis: CauseAnalysis;
  /** Suma de lo verificado a mano por parte del mosaico (04-verificacion-propuesta.md §6.1). */
  verification?: Record<AgreementSegment, VerificationSummary>;
  /** Llamadas con al menos un desacuerdo por criterio, en total y por parte del mosaico (frase puente, §4.1-3). */
  bridge?: { calls: number } & Record<AgreementSegment, number>;
  byCriterion?: AgreementCriterion[];
  /** Universo a la vista (N-R1): llamadas de la prueba, medidas y por qué quedaron fuera. */
  scope?: { total: number; measured: number; errors: number; noReference: number };
  /** Reglas incluidas en esta versión que salen de un análisis de causa: de estas mismas llamadas (aviso N8 A). */
  sameCallRules?: number;
  /** Dentro de "agree": si también coinciden los criterios de rechazo (15-acuerdo-en-motivos-brief.md §8). n = byCall.agree. */
  reasonMatch?: { n: number } & Record<ReasonMatch, number>;
}

/** Tramos de las llamadas que coinciden con el evaluador según sus criterios de rechazo. */
export type ReasonMatch = "bothPass" | "same" | "partial" | "none";

/** Análisis por caso de una versión (06-ajustes-feedback.md §2): solo los criterios que no coinciden. */
export interface QualityGrid {
  listVersion: string | null;
  criteria: number[];
  calls: {
    caseId: string;
    callId: string;
    typification?: Typification | null;
    segment: AgreementSegment;
    reviewerVerdict: "compliant" | "non_compliant";
    aiVerdict: Verdict3;
    items: [number, "fn" | "fp" | "undecided" | "both", boolean][];
  }[];
}

/** Lista de llamadas: una parte del mosaico, un lado (falsas alarmas / rechazos no detectados) o todo desacuerdo. */
export type CallList = AgreementSegment | AgreeList | "fp" | "fn" | "disagree" | "changed" | "all";

/** Listas de cada tramo de «¿Coinciden también en los criterios?». */
export type AgreeList = "agreePass" | "agreeSame" | "agreePartial" | "agreeNone";

/** Cifras del Resumen de Discrepancias (10-resumen-mas-informacion.md), de la misma fuente que el mosaico. */
export interface Concentration {
  total: number;
  criteria: number;
  to50: number | null;
  to80: number | null;
  top: { criterionId: number; n: number }[];
}

export interface DiscrepancyInsights {
  disagreements: number;
  promptSide: {
    n: number;
    fn: number;
    fp: number;
    concentration: Concentration;
    /** Desacuerdos rojo + amarillo por destino de su patrón: prompt_rule, observation, unpatterned, calibrate_evaluator… */
    coverage: Record<string, number>;
    pendingRules: number;
    ceiling: { calls: number; agree: number; n: number };
  };
  reviewerSide: { n: number; concentration: Concentration; withCalibration: number; pendingCalibration: number };
  byAction: Record<string, number>;
  chronic: { n: number; of: number; versions: string[]; new: number } | null;
  chronicByCriterion: Record<string, number>;
  evolution: { version: string; calls: number; toAgree: number; fromAgree: number; p: number } | null;
  stability: { repeated: number; changed: number; versions: string[] } | null;
  sample: { size: number; reviewed: number; confirmed: number };
}

// --- Verificación caso a caso (docs/ux/admin-prompt-metrics/04-verificacion-propuesta.md §9) ---

export type AgreementSegment = "promptFn" | "promptFp" | "reviewer" | "undecided" | "agree";
export type VerificationOutcome =
  | "ai_error"
  | "reviewer_error"
  | "ambiguous"
  | "missing_info"
  /** Criterio en acuerdo (20-verificar-criterios-en-acuerdo, Y2 A): los dos tienen razón o los dos se equivocaron. */
  | "both_right"
  | "both_wrong";
/** none: la llamada no tiene desacuerdos por criterio que verificar. */
export type CallVerification = "pending" | "confirmed" | "ai_wrong" | "inconclusive" | "none";
export type Verdict3 = "compliant" | "non_compliant" | "uncertain";

export interface VerificationSummary {
  /** Llamadas de la parte con algo que verificar. */
  calls: number;
  reviewed: number;
  confirmed: number;
  aiWrong: number;
  inconclusive: number;
  pending: number;
  /** Wilson 95 % (proporción) de confirmed/reviewed (azul, verde) o aiWrong/reviewed (rojo, amarillo, gris). */
  ci95: [number, number] | null;
  /** Registros hechos con la explicación de la IA de análisis a la vista. */
  seenFirst: number;
  /** Criterios en acuerdo marcados «los dos se equivocaron» (20, Y4 A). */
  bothWrong?: number;
}

export interface SegmentDisagreement {
  criterionId: number;
  kind: "fn" | "fp" | "undecided";
  blue: boolean;
  outcome: VerificationOutcome | null;
}

export interface SegmentCall {
  caseId: string;
  callId: string;
  callDate: string;
  /** Posición en el orden aleatorio fijo (1 = primera). */
  order: number;
  aiVerdict: Verdict3;
  reviewerVerdict: "compliant" | "non_compliant";
  disagreements: SegmentDisagreement[];
  verification: CallVerification;
  typification?: Typification | null;
  /** Lista «changed»: pasa a coincidir o deja de coincidir frente a `vs`. */
  group?: "toAgree" | "fromAgree";
  /** Corrida completa (13-rol-verificador): a quién está asignada y si se marcó «Sin observaciones». */
  assigneeName?: string | null;
  reviewedAt?: string | null;
  /** Bandejas del verificador (18): último registro de la llamada y su tipo de discrepancia. */
  lastReviewedAt?: string | null;
  discrepancy?: Discrepancy;
  /** Criterios en acuerdo marcados «los dos se equivocaron» (20, Y4 A). */
  bothWrong?: number;
  /** Evaluador de la planilla, tal como viene (p. ej. «valeria.salinas»); se muestra con `personName` (21, Z3 A). */
  evaluator?: string | null;
  /** Columna «Criterios rechazados» (23-modulo-de-calibracion, AB3-AB4). */
  rejectedCriteria?: RejectedCriterion[];
  /** Resultado de la calibración de la llamada (23 §7, AE15). */
  finalVerdict?: "compliant" | "non_compliant";
}

/** Calibración de un criterio (23): el veredicto correcto; null = sin calibrar. */
export type Calibration = "compliant" | "non_compliant";

/** Quién rechaza el criterio (23, AB3): `qubyt` azul, `reviewer` amarillo, `both` verde, `calibrated` gris (los dos lo
 * aprobaban y la calibración dijo No cumple). */
export interface RejectedCriterion {
  criterionId: number;
  kind: "qubyt" | "reviewer" | "both" | "calibrated";
  calibration: Calibration | null;
}

export interface SegmentCalls {
  version: string;
  evaluationId: string;
  /** Llamadas medibles de la prueba (el n del mosaico). */
  n: number;
  segment: CallList;
  criterion: number | null;
  /** Lista «changed»: la versión contra la que se compara. */
  vs?: string | null;
  /** Muestra fija: las primeras N en el orden aleatorio. */
  sample?: number | null;
  items: SegmentCall[];
  summary: VerificationSummary;
  /** Lista «all»: por criterio, llamadas del alcance con algo que verificar en él (incluye dudosas) y cuántas siguen
   * pendientes, sin aplicar el criterio filtrado. Más llamadas primero (16-lista-verificador-por-motivo, L2 A). */
  criterionCounts?: CriterionCount[];
  /** Corrida completa: llamadas por tipo de discrepancia, sin aplicar ese filtro (18, W6 A). */
  discrepancyCounts?: Record<Discrepancy, number>;
  /** Bandejas (21, Z1 A): por criterio, llamadas en que Qubyt lo rechaza y la planilla lo aprueba. */
  rejectedCounts?: CriterionCount[];
  /** Bandejas (21): llamadas por veredicto de Qubyt y del evaluador, cada uno sin su propio filtro. */
  verdictCounts?: { ai: Record<Verdict3, number>; reviewer: Record<"compliant" | "non_compliant", number> };
}

/** Bandeja del verificador (18, W1-W4): Por revisar o Revisadas. */
export type Tray = "pending" | "reviewed";

/** Orden por columna de las bandejas (19, X4 A). Sin orden, el de la bandeja. */
export type TraySort = "date" | "reviewed" | "ai" | "reviewer" | "final" | "call";
export type SortDirection = "asc" | "desc";

/** Tipo de discrepancia de la llamada (18, W6 A). «Posible error del evaluador» cae en el lado de su veredicto. */
export type Discrepancy = "fn" | "fp" | "undecided" | "criteria" | "none";

export interface CriterionCount {
  criterionId: number;
  calls: number;
  pending: number;
}

export interface VerificationRecord {
  outcome: VerificationOutcome;
  /** Veredicto de calibración vigente (23); los «Ambiguo» / «Falta información» viejos llegan como No cumple (AB5). */
  calibration?: Calibration | null;
  correct: "compliant" | "non_compliant" | null;
  note: string | null;
  by: string;
  at: string | null;
  seenFirst: boolean;
  versionAt: string;
  /** La planilla cambió después de registrar: hay que verificar de nuevo. */
  stale: boolean;
}

export interface CaseComparisonCriterion {
  criterionId: number;
  description: string;
  block: string;
  kind: "agree" | "fn" | "fp" | "undecided";
  blue: boolean;
  ai: {
    verdict: Verdict3;
    comment: string | null;
    evidence: { quote: string; startMs: number | null; quoteValidated?: boolean }[];
    /** Criterio 18: motivos de renuncia que sugiere la IA (prompt v2.8+). Vacío en los demás. */
    suggestedReasons?: SuggestedReason[];
  };
  reviewerFail: boolean;
  analysis: { patternId: string; title: string; cause: string; explanation: string } | null;
  verification: (VerificationRecord & { canChange?: boolean }) | null;
}

export interface CaseComparison {
  caseId: string;
  callId: string;
  callDate: string;
  durationMs: number;
  version: string;
  model: string;
  segment: AgreementSegment;
  listSegment: CallList;
  listCriterion: number | null;
  aiVerdict: Verdict3;
  /** observation: «Observacion Calidad» de la planilla (Cambio 23, AE27); null si no vino. */
  reviewer: { verdict: "compliant" | "non_compliant"; comment: string | null; evaluator: string | null; observation?: string | null };
  findingsAvailable: boolean;
  verification: CallVerification;
  /** Criterios en acuerdo marcados «los dos se equivocaron» (20, Y4 A). */
  bothWrong?: number;
  criteria: CaseComparisonCriterion[];
  position: {
    index: number | null;
    total: number;
    pending: number;
    prevCaseId: string | null;
    nextCaseId: string | null;
    nextPendingCaseId: string | null;
  };
  /** Corrida completa (13-rol-verificador): asignación de la llamada y si quien mira puede registrar. */
  assignment?: CaseAssignment;
  canRecord?: boolean;
  source?: VerificationSource;
  /** Solo para el admin en la corrida completa: a quién se puede reasignar. */
  verifiers?: { id: string; name: string }[];
}

/** «test»: la prueba de la versión (validación). «full»: la corrida completa para los verificadores. */
export type VerificationSource = "test" | "full";

/** Filtro «Asignadas a» (V3): "me", "all", "unassigned" o el id de un verificador. */
export interface VerificationScope {
  source: VerificationSource;
  assignee: string | null;
  /** Bandeja de origen y filtro por discrepancia (18): Anterior/Siguiente recorren esa lista. */
  tray?: Tray | null;
  discrepancy?: Discrepancy | null;
  /** Orden por columna (19, X5 A): Anterior/Siguiente recorren la bandeja en ese orden. */
  sort?: TraySort | null;
  dir?: SortDirection | null;
  /** Filtros de las bandejas (21, Z1 A): criterio rechazado por Qubyt y veredictos. */
  rejected?: number | null;
  aiVerdict?: Verdict3 | null;
  reviewerVerdict?: "compliant" | "non_compliant" | null;
}

export interface VerifierSummary {
  assigned: number;
  pending: number;
  reviewed: number;
  reviewedToday: number;
  nextCaseId: string | null;
}

export interface CaseAssignment {
  assigneeId: string | null;
  /** Todos los Supervisores 2 de la llamada (AE22 A). */
  assigneeIds?: string[];
  assigneeName: string | null;
  mine: boolean;
  reviewedAt: string | null;
  reviewedBy: string | null;
}

export interface VerificationOverview {
  version: string;
  evaluationId: string;
  model: string;
  assignee: string;
  n: number;
  agreement: Agreement | null;
  /** Avance del alcance «Asignadas a» para el gráfico del Resumen (19, X1-X2 A). */
  progress?: { total: number; reviewed: number; pending: number };
  /** Cumple / No cumple según Qubyt por criterio en las llamadas del alcance (22, AA1-AA4). Sin los dudosos. */
  criteria?: CriteriaStats;
  me: VerifierSummary | null;
  verifiers: { id: string; name: string }[];
}

export interface CriterionStats {
  criterionId: number;
  evaluated: number;
  pass: number;
  fail: number;
}

export interface CriteriaStats {
  /** Llamadas que evaluó Qubyt (sin error). */
  calls: number;
  evaluated: number;
  pass: number;
  fail: number;
  byCriterion: CriterionStats[];
}

export interface ProgressCell {
  assigned: number;
  reviewed: number;
  pending: number;
}

export interface ProgressBlock extends ProgressCell {
  bySegment: Record<string, ProgressCell>;
  bySplit: Record<string, ProgressCell>;
}

export interface VerificationProgress {
  version: string;
  evaluationId: string;
  people: (ProgressBlock & { id: string; name: string; active: boolean; lastActivityAt: string | null })[];
  unassigned: ProgressBlock;
  total: ProgressBlock;
}

export interface DistributionPlan {
  calls: number;
  people: { id: string; name: string; calls: number; bySegment: Record<string, number> }[];
}

/** «Asignar llamadas» (24-asignar-cantidad-a-calibrador): origen «unassigned» o un calibrador; destino un calibrador o
 * null («Sin asignar»), con cantidad o null (parejo lo que quede). */
export interface AssignInput {
  source: string;
  to: { userId: string | null; count: number | null }[];
  /** Las mismas llamadas para todos los destinos (23 §7, AE22 A). */
  share?: boolean;
}

export interface AssignPlan {
  /** Llamadas que había en el origen. */
  available: number;
  calls: number;
  /** Al compartir (AE22b): cuántas de las que se comparten ya están calibradas. */
  reviewed?: number;
  people: { id: string | null; name: string; calls: number; bySegment: Record<string, number> }[];
}

export interface FullRun {
  id: string;
  status: "queued" | "running" | "done" | "failed" | "stopped";
  model: string;
  done: number;
  n: number;
  estimatedCostUsd: number | null;
  costUsd: number;
  errors: number;
  createdAt: string | null;
  finishedAt: string | null;
}

export interface FullRunStatus {
  run: FullRun | null;
  estimate: {
    version: string;
    model: string;
    calls: number;
    reused: number;
    missing: number;
    perCallUsd: number | null;
    totalUsd: number | null;
    minutes: number | null;
  };
}

export interface PromptLoopChain {
  id: string;
  status: string;
  rounds: { round: number; version: string; parentVersion: string | null; agreement: Agreement | null }[];
}

export interface CauseEstimate {
  model: string;
  criteria: number[];
  totalUsd: number | null;
}

export interface CriterionScore {
  criterionId: number;
  /** Llamadas en que la corredora marcó el criterio. */
  support: number;
  tp: number;
  fp: number;
  fn: number;
}

export interface CriterionScores {
  n: number;
  callMatchRate: number | null;
  callFpRate: number | null;
  callFnRate: number | null;
  callUncertainRate: number | null;
  fpGoal: number;
  fnGoal: number;
  nCalls?: number;
  nApproved?: number;
  nRejected?: number;
  fpCount?: number;
  fnCount?: number;
  uncertainCount?: number;
  minSupport: number;
  byCriterion: CriterionScore[];
}

export interface PromptEvaluation {
  id: string;
  status: "queued" | "running" | "done" | "failed" | "stopped";
  model: string;
  total: number;
  done: number;
  estimatedCostUsd: number | null;
  costUsd: number;
  requestedBy: string | null;
  stoppedBy: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  error: string | null;
  metrics: EvaluationMetrics | null;
}

export interface PromptVersion {
  version: string;
  status: PromptVersionStatus;
  source: PromptSource;
  model: string;
  changelog: string;
  rationale: string | null;
  createdBy: string;
  createdAt: string | null;
  testedAt: string | null;
  activatedBy: string | null;
  activatedAt: string | null;
  activationReason: string | null;
  /** Un admin la activó sin probar (27-activar-sin-prueba.md). */
  activatedWithoutTest?: boolean;
  retiredAt: string | null;
  evaluation?: PromptEvaluation | null;
}

export type PromptDiff =
  | { kind: "text"; base: string; next: string }
  | {
      kind: "rules";
      rules: { id: string; title: string; before: string | null; after: string | null; origin: string | null; note: string | null }[];
    };

export interface PromptReaderItem {
  id: string;
  /** Solo los criterios de la pauta: traen number, official y (opcional) criterion en vez de text. */
  number: number | null;
  text: string | null;
  official: string | null;
  criterion: string | null;
  /** Pregunta abierta con la corredora; no va en el prompt. */
  pending: string | null;
  /** origin ya viene con su label («Texto oficial», «Script del cliente», ...). */
  history: { version: string; origin: string; note: string | null }[];
}

export interface PromptReaderSpec {
  version: string;
  date: string | null;
  /** heading sin los «#»; null en la intro. level 2 o 3 según «##» / «###». */
  sections: { id: string; heading: string | null; level: 2 | 3; items: PromptReaderItem[] }[];
  jsonOutputInstruction: string | null;
}

export interface PromptVersionDetail {
  meta: PromptVersion;
  /** Lo editable: el prompt.yaml o el texto del system prompt sin la instrucción de salida. */
  content: string;
  systemText: string;
  /** El prompt.yaml ordenado para la pestaña «Leer»; null si se subió como texto o el yaml no se pudo leer. */
  spec: PromptReaderSpec | null;
  activeVersion: string;
  diff: PromptDiff | null;
  evaluation: PromptEvaluation | null;
  /** Última prueba sobre un día de llamadas y última evaluación de lo que faltaba (docs/ux/admin-prompt-metrics/26). */
  dayEvaluation?: DayEvaluation | null;
  applyEvaluation?: DayEvaluation | null;
  /** Hay una prueba de la versión en cola o corriendo, de cualquier tipo: no se puede probar otra ni activar. */
  testRunning?: boolean;
  /** La vigente medida con sus corridas actuales sobre el mismo conjunto (sin gastar). */
  activeMetrics: EvaluationMetrics | null;
  /** Cadena del loop de mejora al que pertenece la versión (E4); null si no es de un loop. */
  loop?: PromptLoopChain | null;
  history: { at: string; actor: string; action: string }[];
}

export interface PromptEstimate {
  calls: number;
  model: string;
  perCallUsd: number | null;
  totalUsd: number | null;
  minutes: number | null;
  /** Con prueba sobre un día: el día (AAAA-MM-DD). */
  day?: string;
}

/** Un día de llamadas diarias que se puede probar (26 §4.1). */
export interface PromptTestDay {
  day: string;
  /** «4 de diciembre». */
  label: string;
  calls: number;
  /** Ya evaluadas o en evaluación por una persona: no cambian al activar. */
  reviewed: number;
  /** Versión del prompt de su evaluación vigente → cuántas llamadas. */
  versions: Record<string, number>;
  /** Cuándo se probó esta versión sobre ese día (ISO), si ya se probó. */
  testedOn: string[];
}

export interface DayMetrics {
  kind: "day";
  calls: number;
  errors: number;
  verdicts: { verdict: "compliant" | "non_compliant" | "uncertain"; base: number; next: number }[];
  changed: number;
  toCompliant: number;
  toNonCompliant: number;
  /** Mismo veredicto, distintos criterios que fallan. */
  criteriaOnly: number;
  byCriterion: { criterionId: number; base: number; next: number }[];
  /** Coincidencia con el veredicto de una persona en las llamadas que ya evaluó. */
  evaluator: { n: number; baseMatch: number; nextMatch: number } | null;
  costUsd: number;
  costPerCallUsd: number;
  latencyMsAvg: number;
  /** Solo en la evaluación de lo que faltaba: cuántas quedaron con la versión. */
  applied?: number;
}

/** Prueba sobre un día ("day") o evaluación al activar de lo que no estaba en ella ("apply"). */
export interface DayEvaluation extends Omit<PromptEvaluation, "metrics"> {
  purpose: "day" | "apply";
  day: string | null;
  dayLabel: string | null;
  metrics: DayMetrics | null;
}

export type DayCallChange = "to_compliant" | "to_non_compliant" | "verdict" | "criteria";

export interface DayTestCall {
  caseId: string;
  callId: string | null;
  agent: string | null;
  baseVerdict: string;
  verdict: string;
  change: DayCallChange;
  stopsFailing: number[];
  startsFailing: number[];
  /** Veredicto de la persona que la evaluó, si alguien la evaluó. */
  app: string | null;
}

export interface DayTestCalls {
  total: number;
  page: number;
  pageSize: number;
  rows: DayTestCall[];
}

/** Lo que pasaría al activar (26 §5.2), calculado al abrir el diálogo. */
export interface ActivationPreview {
  referenceTested: boolean;
  pipelineModel: string;
  dayTest: {
    id: string;
    day: string;
    label: string;
    calls: number;
    model: string;
    modelMatches: boolean;
    baseVersions: Record<string, number>;
    eligible: number;
    toCompliant: number;
    toNonCompliant: number;
    skipped: { reviewed: number; changedSince: number; error: number };
    reportGenerated: boolean;
    pipelineRunning: boolean;
    missing: { day: string; label: string; calls: number; sameDay: boolean; totalUsd: number | null }[];
    moreMissingDays: number;
  } | null;
}

export interface ModelOption {
  name: string;
  provider: string;
}

export type StatsPeriod = "7d" | "30d";

export interface AdminStatsFilters {
  period?: StatsPeriod;
  model?: string;
  prompt?: string;
}

export interface AdminStats {
  filters: {
    models: { id: string; label: string }[];
    promptVersions: string[];
    /** Periodo elegido o, en todo el historial, primera y última corrida. Null si no hay corridas. */
    range: { from: string; to: string } | null;
    lastRunAt: string | null;
  };
  operation: {
    callsProcessed: number;
    minutesProcessed: number;
    medianHoursToResult: number | null;
    batchesWithError: number;
    humanQueue: number;
    oldestQueueHours: number;
    reviewedPerDay: number;
    daily: { date: string; calls: number }[];
    dailyBucket: "day" | "week";
    failedBatches: { batchId: string; at: string | null; stage: string; calls: number }[];
  };
  cost: {
    model: string;
    promptVersion: string;
    calls: number;
    totalUsd: number;
    perCallUsd: number;
    tokensIn: number | null;
    tokensOut: number | null;
    latencyMsAvg: number;
    latencyMsP95: number;
  }[];
}

/** Una corrida comparable en «Calidad de la IA» (Cambio 15, D-54): modelo + versión + run_label, o una prueba. */
export interface QualitySeries {
  id: string;
  model: string;
  modelLabel: string;
  /** Color fijo por modelo (--series-1..6), en el orden de models.toml (H-100). */
  colorIndex: number;
  promptVersion: string;
  runLabel: string;
  /** `full_run`: corrida completa para verificación, medida solo en sus llamadas de validación. */
  source: "run" | "prompt_test" | "full_run";
  isCurrent: boolean;
  ranAt: string | null;
  costPerCallUsd: number | null;
  /** Versión cuya lista de llamadas (/admin/prompts/[v]/calls) es esta prueba; null si no hay lista. */
  listVersion: string | null;
  /** Medida sobre las llamadas de validación, con las mismas cifras del mosaico (05-numeros-propuesta.md §5). */
  agreement: Agreement;
  /** Solo en la corrida completa en curso: llamadas de validación con resultado (`done`) de las que trae (`total`). */
  progress: { done: number; total: number } | null;
}

export interface AiQuality {
  series: QualitySeries[];
  criteria: { id: number; name: string; minor: boolean }[];
  goals: { falsePositivePct: number; falseNegativePct: number };
  promptTestRunning: { version: string; done: number; total: number } | null;
  /** Corrida completa en curso (14-corrida-en-curso.md): avance total y en validación; `seriesId` si ya tiene cifras. */
  fullRunRunning: { version: string; seriesId: string | null; done: number; total: number; validation: { done: number; total: number } } | null;
}

export interface ActivityLogEntry {
  id: string;
  at: string | null;
  actorId: string;
  actorName: string;
  actorRole: Role;
  action: string;
  target: string;
  details: string;
}

export interface InviteInfo {
  state: "valid" | "expired" | "used" | "revoked";
  kind?: "invite" | "reset";
  name?: string;
  email?: string;
  role?: Role;
  invitedBy?: string | null;
  expiresAt?: string | null;
}

/** Error de la API con la lista de errores de validación (prompt.yaml inválido). */
export class ApiError extends Error {
  errors: string[];
  constructor(code: string, errors: string[] = []) {
    super(code);
    this.errors = errors;
  }
}

/** Procesamiento (Cambio 14): estado del worker y avance de la pasada. Misma forma que /api/admin/processing. */
export type WorkerState = "running" | "idle" | "stale" | "last_failed" | "no_data";
export type PipelineStage = "listing" | "transcribing" | "validating" | "archiving";

export interface PipelineRun {
  id: number;
  startedAt: string | null;
  finishedAt: string | null;
  status: "running" | "done" | "failed" | "interrupted";
  stage: PipelineStage | null;
  audios: number;
  waitingMetadata: number;
  batchSize: number;
  remaining: number;
  transcribeTotal: number;
  transcribed: number;
  asrErrors: number;
  asrRateLimited: number;
  validateTotal: number;
  validated: number;
  archived: number;
  error: string | null;
}

export interface AsrFailure {
  stem: string;
  error: string;
  attempts: number;
  lastAttemptAt: string | null;
}

export interface ProcessingStatus {
  state: WorkerState;
  stage: PipelineStage | null;
  lastHeartbeatAt: string | null;
  nextRunAt: string | null;
  loopSeconds: number | null;
  currentRun: PipelineRun | null;
  lastRun: PipelineRun | null;
  otherTasks: {
    catalogUploadsQueued: number;
    promptEvaluation: { version: string; processed: number; n: number } | null;
    /** Análisis de discrepancias en curso (Cambio 16): criterios terminados de los pedidos. */
    discrepancyAnalysis?: { id: string; done: number; total: number } | null;
  };
}

/** Análisis de discrepancias (Cambio 16). Misma forma que src/call_audit/api/routes_discrepancies.py. */
/** criterion y evaluator vienen del prompt de análisis v1.0.0; la v1.1.0 usa rule_text, ai_application, evaluador y
 * motive_overlap. */
export type DiscrepancyCause =
  | "rule_text"
  | "ai_application"
  | "evaluator"
  | "motive_overlap"
  | "criterion"
  | "transcript"
  | "missing_data";
export type DiscrepancyDirection = "fp" | "fn" | "uncertain" | "mixed";
export type ProposalType = "prompt_rule" | "client_question" | "calibrate_evaluator" | "data_request";
export type ProposalAction = "append" | "replace";
/** Resultado de aplicar una regla al criterio (Cambio 18 §8.4). */
export type RuleApplyState = "applied" | "manual" | "free_text" | "review";
export type ProposalStatus = "pending" | "accepted" | "discarded" | "included" | "asked_client" | "calibrated";
export type DiscrepancyAnalysisStatus = "queued" | "running" | "done" | "stopped" | "failed";

export interface Layer2Series {
  model: string;
  promptVersion: string;
  runLabel: string;
}

export interface DiscrepancyCriterionRow {
  criterionId: number;
  name: string;
  clientFails: number;
  aiFails: number;
  matchFail: number;
  fp: number;
  fn: number;
  aiUncertain: number;
  disagreements: number;
  manualItems: number;
  /** null = el análisis mostrado no incluyó este criterio («sin analizar»). */
  patterns: number | null;
  /** Casos del criterio que quedaron en un patrón (Cambio 19); null = sin analizar. */
  explained: KindCounts | null;
  /** fp + fn + IA dudosa del criterio enviados al análisis; null = sin analizar. */
  analyzedCases: number | null;
  summary: string | null;
}

export interface KindCounts {
  fp: number;
  fn: number;
  uncertain: number;
}

/** Qué campos del prompt de análisis v1.1+ trae el análisis (Cambio 19 §7.9). */
export interface DiscrepancyCapabilities {
  whoIsRight: boolean;
  expectedFix: boolean;
  sideEffects: boolean;
  concentration: boolean;
  tentative: boolean;
}

export type WhoIsRight = "evaluador" | "ia" | "ambiguo";
export type ActionGroup = "prompt_rule" | "calibrate_evaluator" | "company" | "none" | "observation" | "unpatterned";

/** Cifras del resumen (Cambio 19 §7.3), en casos (criterio × llamada), sin IA. */
export interface DiscrepancySummary {
  disagreements: number;
  criteriaWithDisagreements: number;
  criteriaNotAnalyzed: number | null;
  analyzedCases: number;
  explainedCases: number;
  byAction: Record<ActionGroup, number>;
  byWhoIsRight: Record<WhoIsRight | "unpatterned", number> | null;
  pendingProposals: number;
  pendingCases: number;
  staleCases: number;
  /** Fuente única con el Resumen (R1 A): desacuerdos del criterio 1 (capa 1) que quedan fuera de las cifras. */
  layer1Cases?: number;
  sameSource?: boolean;
}

export interface DiscrepancyEvaluatorRow {
  evaluator: string;
  calls: number;
  clientCallFails: number;
  callMatch: number;
  clientFails: number;
  fp: number;
  fn: number;
}

export interface DiscrepancyAnalysisRun {
  id: string;
  status: DiscrepancyAnalysisStatus;
  createdBy: string | null;
  createdAt: string | null;
  finishedAt: string | null;
  model: string;
  analysisPromptVersion: string;
  layer2Series: Layer2Series | null;
  criteria: number[];
  doneCriteria: number[];
  failedCriteria: { criterionId: number; error: string }[];
  estimatedUsd: number | null;
  costUsd: number;
  error: string | null;
  stoppedBy: string | null;
  /** Solo en el historial: patrones (sin observaciones). */
  patterns?: number;
  /** Solo en el overview. */
  capabilities?: DiscrepancyCapabilities;
  sourceEvaluationId?: string | null;
  /** null: antiguo (sobre la vigente); "rules": del loop; "attribution": análisis de causa de una prueba. */
  purpose?: "rules" | "attribution" | null;
  /** Versión y set de la prueba de donde salió (solo en el análisis que se muestra). */
  sourceVersion?: string | null;
  sourceSplit?: string | null;
}

export interface DiscrepancyQuote {
  call_id: string;
  text: string;
  validated?: boolean;
}

export interface DiscrepancyPattern {
  id: string;
  analysisId: string;
  criterionId: number;
  criterionName: string | null;
  rank: number;
  title: string;
  explanation: string;
  direction: DiscrepancyDirection | null;
  cause: DiscrepancyCause | null;
  quotes: DiscrepancyQuote[];
  confidence: number | null;
  caseCount: number;
  reviewerDisagreements: number;
  isObservation: boolean;
  /** Texto base de una observación (Cambio 20, D-94); null en los patrones. */
  observationText: string | null;
  kindCounts: KindCounts;
  /** Campos del prompt de análisis v1.1+; null = sin dato en este análisis. */
  whoIsRight: WhoIsRight | null;
  expectedFix: string[] | null;
  sideEffects: string | null;
  concentration: string | null;
  tentative: boolean | null;
  proposal: {
    type: ProposalType;
    /** Cómo se aplica una regla del prompt (análisis v1.3.0, Cambio 18). null = texto libre (propuestas anteriores). */
    action?: ProposalAction | null;
    /** Frase literal del criterio que reemplaza, con action "replace". */
    find?: string | null;
    text: string;
    editedText: string | null;
  } | null;
  status: ProposalStatus;
  decision: {
    by: string | null;
    at: string | null;
    reason: string | null;
    note: string | null;
    includedInVersion: string | null;
    versionStatus: PromptVersionStatus | null;
  } | null;
}

export interface DiscrepancyCase {
  caseId: string | null;
  callId: string;
  callDate: string | null;
  kind: "fp" | "fn" | "ai_uncertain" | "match_fail";
  aiVerdict: string;
  aiComment: string;
  aiQuote: string | null;
  aiQuoteMs: number | null;
  clientFail: boolean;
  clientComment: string | null;
  manualVerdict: string | null;
  manualSidesWith: "ai" | "excel" | "none" | null;
  evaluator: string | null;
  /** La propuesta lo corregiría, según el análisis; null = sin dato. */
  expectedFix: boolean | null;
}

export interface DiscrepancyPatternDetail extends DiscrepancyPattern {
  cases: DiscrepancyCase[];
  criterionSummary: string | null;
  readOnly: boolean;
}

export interface DiscrepancyModelOption {
  name: string;
  label: string;
  /** El servidor tiene la API key del proveedor. */
  available: boolean;
  priced: boolean;
}

export interface DiscrepancyOverview {
  currentSeries: Layer2Series | null;
  calls: number;
  cases: number;
  manualCases: number;
  /** Llamadas fuera de la tabla, por razón («sin corrida vigente», «la corrida vigente terminó con error», «sin marca por criterio del cliente»). */
  callsOutside: Record<string, number>;
  callMatch: { agree: number; total: number };
  criteria: DiscrepancyCriterionRow[];
  evaluators: DiscrepancyEvaluatorRow[] | null;
  analysis: DiscrepancyAnalysisRun | null;
  summary: DiscrepancySummary;
  followUp: { accepted: number; resolved: number; discarded: number };
  readOnly: boolean;
  running: DiscrepancyAnalysisRun | null;
  stale: { currentSeriesChanged: boolean; currentSeries: Layer2Series | null; newReviews: number } | null;
  patterns: DiscrepancyPattern[];
  models: DiscrepancyModelOption[];
  defaultModel: string;
  /** Última prueba de versión sobre validación: cabecera, mosaico y desacuerdos por criterio del Resumen (§4). */
  /** Cifras del Resumen según el análisis elegido (06-ajustes-feedback.md §4.1). `missing`: la versión del análisis
   * no tiene prueba en validación. `isCurrent`: la vigente medida en validación (análisis antiguos). */
  quality?:
    | {
        version: string;
        model: string;
        finishedAt: string | null;
        listVersion: string | null;
        isCurrent?: boolean;
        evaluationId?: string;
        agreement: Agreement;
        insights?: DiscrepancyInsights | null;
        missing?: undefined;
      }
    | { version: string; missing: true }
    | null;
}

export interface DiscrepancyEstimate {
  model: string;
  criteria: number[];
  cases: number;
  discardedProposals: number;
  totalUsd: number | null;
  minutes: number | null;
}

/** Versión del prompt desde Seguimiento (Cambio 18 §8.8). Misma forma que src/call_audit/prompt_followup.py. */
export interface FollowUpRuleResult {
  proposalId: string;
  patternRank: number;
  patternTitle: string;
  action: ProposalAction | null;
  find: string | null;
  text: string;
  state: RuleApplyState;
  reviewReason: string | null;
  historyNote: string;
  acceptedBy: string;
  acceptedAt: string;
  note: string | null;
}

export interface FollowUpCriterionChange {
  criterionId: number;
  title: string;
  before: string;
  /** El texto que sale de aplicar las reglas, sin la edición manual («Volver al texto generado»). */
  generated: string;
  /** El texto final: el generado o el editado a mano. */
  after: string;
  manual: boolean;
  rules: FollowUpRuleResult[];
}

export interface FollowUpPromptPreview {
  baseVersion: string;
  /** false cuando las reglas salen del loop de mejora y la base es la versión probada. */
  baseIsActive: boolean;
  version: string;
  model: string;
  changelog: string;
  rationale: string;
  criteria: FollowUpCriterionChange[];
}
