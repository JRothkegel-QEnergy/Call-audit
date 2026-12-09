import type { AnalysisApi } from "./analysis-types";
import type {
  Agent,
  AgentDetail,
  AgentStats,
  Alert,
  AlertStatus,
  EvaluatorAccount,
  EvaluatorStats,
  CaseDetail,
  CaseSummary,
  CorrectionReason,
  CriterionStats,
  DailyCallDays,
  DailyCalls,
  DiscrepancyClassification,
  DiscrepancyRow,
  EscalationReason,
  Feedback,
  ItemReview,
  Kpis,
  MyReviewRow,
  Note,
  OverrideReason,
  PendingApproval,
  Permission,
  QueueFilters,
  Role,
  RenunciationReasons,
  Rubric,
  User,
} from "./types";
import type {
  CatalogProduct,
  CatalogUpload,
  CatalogUploadSummary,
  FieldChange,
  ProductDetail,
  ProductFilters,
  ProductStatus,
  ProductSummary,
  ProductVersion,
  UploadAction,
  UploadItem,
} from "./catalog-types";
import type {
  ActivityLogEntry,
  CallList,
  QualityGrid,
  CaseComparison,
  SegmentCalls,
  VerificationOutcome,
  VerificationRecord,
  CaseAssignment,
  AssignInput,
  AssignPlan,
  FullRun,
  FullRunStatus,
  VerificationOverview,
  VerificationProgress,
  VerificationScope,
  VerifierSummary,
  VerificationSource,
  AdminStats,
  AdminStatsFilters,
  AiQuality,
  AsrFailure,
  DiscrepancyAnalysisRun,
  DiscrepancyEstimate,
  DiscrepancyOverview,
  DiscrepancyPattern,
  DiscrepancyPatternDetail,
  FollowUpPromptPreview,
  CauseEstimate,
  InviteInfo,
  ModelOption,
  PipelineRun,
  ProcessingStatus,
  PromptEstimate,
  PromptTestDay,
  DayCallChange,
  DayTestCalls,
  ActivationPreview,
  PromptVersion,
  PromptVersionDetail,
  UserAccount,
  Company,
  ReportDay,
  ReportPreview,
  ReportVersion,
} from "./admin-types";

/**
 * Interfaz única entre el front y el backend.
 *
 * Hoy la implementa `MockApi` (datos sintéticos en memoria). Cuando exista el backend
 * se agrega `HttpApi` contra FastAPI con la misma interfaz y se elige por
 * NEXT_PUBLIC_API_MODE, sin tocar las pantallas.
 */
export interface ApiClient extends AnalysisApi {
  // Sesión
  /** `demoRole` existe solo en el mock (enlaces de la demo en el login). */
  login(input: { email: string; password: string } | { demoRole: Role }): Promise<User>;
  // Invitación y restablecimiento de contraseña con enlace de un solo uso (Cambio 12, D-36)
  getInvite(token: string): Promise<InviteInfo>;
  acceptInvite(token: string, input: { password: string; acceptTerms: boolean }): Promise<User>;
  forgotPassword(email: string): Promise<void>;
  logout(): Promise<void>;
  currentUser(): Promise<User | null>;

  // Pauta
  getRubric(): Promise<Rubric>;
  getRenunciationReasons(): Promise<RenunciationReasons>;

  // Evaluador
  listQueue(filters?: QueueFilters): Promise<{ rows: CaseSummary[]; total: number; reviewedToday: number }>;
  listAgents(query?: string): Promise<Agent[]>;
  takeNextCase(filters?: QueueFilters): Promise<string | null>;
  getCase(caseId: string): Promise<CaseDetail>;
  submitReview(
    caseId: string,
    input: { items: ItemReview[]; badTranscriptTurns: number[]; reviewSeconds: number },
  ): Promise<void>;
  escalateCase(
    caseId: string,
    input: { reason: EscalationReason; comment: string; criterionId: number | null; atMs: number },
  ): Promise<void>;
  listMyReviews(): Promise<MyReviewRow[]>;

  // Supervisor 2: llamadas diarias (docs/ux/llamadas-diarias)
  listDailyCallDays(page: number): Promise<DailyCallDays>;
  /** `search`: filtros, orden y página tal como están en la URL. */
  listDailyCalls(date: string, search: string): Promise<DailyCalls>;
  saveSupervisorReview(
    caseId: string,
    input: { items: ItemReview[]; badTranscriptTurns: number[]; reviewSeconds: number; seenDecisionAt: string | null },
  ): Promise<void>;

  // Notas por caso y por criterio (Cambio 09 §3.3)
  addNote(caseId: string, input: { scope: "case" | "finding"; criterionId: number | null; text: string }): Promise<Note>;
  editNote(noteId: string, text: string): Promise<Note>;
  getDayStats(): Promise<{ reviewed: number; corrected: number; reviewSeconds: number; audioSeconds: number }>;

  // Supervisor
  getKpis(): Promise<Kpis>;
  listAlerts(status?: AlertStatus): Promise<Alert[]>;
  handleAlert(alertId: string, comment?: string): Promise<void>;
  listPendingApprovals(): Promise<PendingApproval[]>;
  approveReviews(caseIds: string[], opts: { batch: boolean }): Promise<void>;
  undoApprovals(caseIds: string[]): Promise<void>;
  reopenCase(caseId: string, input: { evaluatorId: string; comment: string }): Promise<void>;
  overrideReview(
    caseId: string,
    input: { items: { criterionId: number; verdict: "compliant" | "non_compliant" }[]; reason: OverrideReason; comment: string },
  ): Promise<void>;
  listAgentStats(query?: string): Promise<AgentStats[]>;
  getAgentDetail(agentId: string): Promise<AgentDetail>;
  saveFeedback(input: Omit<Feedback, "id" | "createdAt" | "supervisorName">): Promise<void>;
  listCriterionStats(): Promise<CriterionStats[]>;
  getCriterionHeatmap(): Promise<{ agents: Agent[]; rows: { criterionId: number; counts: number[] }[] }>;
  listEvaluatorStats(): Promise<EvaluatorStats[]>;
  listEvaluatorAccounts(): Promise<EvaluatorAccount[]>;
  /** Evaluadores activos (para reabrir un caso). */
  listActiveEvaluators(): Promise<{ id: string; name: string }[]>;
  inviteEvaluator(input: { name: string; email: string }): Promise<void>;
  resendEvaluatorInvite(accountId: string): Promise<void>;
  setAccountStatus(accountId: string, status: "active" | "deactivated"): Promise<void>;
  exportFiltered(input: { format: "csv" | "xlsx"; includePii: boolean; piiReason?: string }): Promise<void>;

  // Discrepancias con el cliente (Cambio 09 §3.1, solo supervisor)
  listDiscrepancies(): Promise<DiscrepancyRow[]>;
  classifyDiscrepancy(
    caseId: string,
    input: { classification: DiscrepancyClassification | null; criterionIds: number[]; note?: string },
  ): Promise<void>;
  setPresentation(caseId: string, presented: boolean): Promise<void>;

  // Catálogo de seguros (Cambio 11 §9, permiso manage_catalog)
  listProducts(filters?: ProductFilters): Promise<ProductSummary[]>;
  getProduct(productId: string): Promise<ProductDetail>;
  listProductVersions(productId: string): Promise<ProductVersion[]>;
  getProductVersion(
    productId: string,
    version: number,
  ): Promise<{ version: ProductVersion; product: CatalogProduct; changes: FieldChange[] }>;
  updateProduct(productId: string, input: { product: CatalogProduct; baseVersion: number; note?: string }): Promise<ProductDetail>;
  setProductStatus(productId: string, status: ProductStatus): Promise<void>;
  restoreProductVersion(productId: string, version: number, note?: string): Promise<ProductDetail>;
  uploadCatalog(file: File): Promise<{ uploadId: string }>;
  listCatalogUploads(): Promise<CatalogUploadSummary[]>;
  getCatalogUpload(uploadId: string): Promise<CatalogUpload>;
  retryCatalogUpload(uploadId: string): Promise<void>;
  updateUploadItem(uploadId: string, itemId: string, proposed: CatalogProduct): Promise<UploadItem>;
  decideUploadItem(
    uploadId: string,
    itemId: string,
    input: { action: UploadAction; fieldChoices?: Record<string, "keep" | "proposed">; note?: string; reason?: string },
  ): Promise<UploadItem>;
  createUploadItemsBatch(uploadId: string, itemIds: string[]): Promise<void>;
  discardCatalogUpload(uploadId: string): Promise<void>;
  getCatalogUploadFileUrl(uploadId: string): Promise<string>;

  // Registro de accesos (D-13, L-18)
  logAgentSearch(agentId: string): Promise<void>;

  // Administrador Qubico (Cambio 12)
  listAccounts(): Promise<UserAccount[]>;
  inviteUser(input: { name: string; email: string; role: Role; permissions: Permission[]; companyId?: string }): Promise<void>;
  setAccountCompany(accountId: string, companyId: string | null): Promise<void>;
  listCompanies(): Promise<Company[]>;
  createCompany(name: string): Promise<Company>;
  renameCompany(companyId: string, name: string): Promise<void>;
  listReportDays(companyId: string): Promise<ReportDay[]>;
  getReportPreview(companyId: string, date: string): Promise<ReportPreview>;
  generateReport(companyId: string, date: string): Promise<ReportVersion>;
  /** Sube el Excel al SFTP de la empresa, que lo ve de inmediato. */
  uploadReport(reportId: string): Promise<ReportVersion>;
  downloadReport(reportId: string): Promise<{ blob: Blob; filename: string }>;
  setUserStatus(accountId: string, status: "active" | "deactivated"): Promise<void>;
  setAccountPermissions(accountId: string, permissions: Permission[]): Promise<void>;
  resendInvite(accountId: string): Promise<void>;
  sendPasswordReset(accountId: string): Promise<void>;
  listModels(): Promise<ModelOption[]>;
  listPromptVersions(): Promise<PromptVersion[]>;
  getPromptVersion(version: string): Promise<PromptVersionDetail>;
  createPromptVersion(input: {
    source: "yaml" | "text";
    content: string;
    version?: string;
    model: string;
    changelog: string;
    rationale: string | null;
  }): Promise<PromptVersion>;
  /** Cambio 18: la comparación por criterio con las reglas aceptadas aplicadas. No guarda nada ni gasta. */
  previewPromptFromFollowUp(input: { proposalIds: string[]; overrides?: Record<number, string> }): Promise<FollowUpPromptPreview>;
  /** Cambio 18: crea el borrador con las reglas aplicadas; 409 si cambió la vigente o alguna regla. */
  createPromptFromFollowUp(input: {
    baseVersion: string;
    proposalIds: string[];
    overrides: Record<number, string>;
    model: string;
    changelog: string;
    rationale: string | null;
  }): Promise<PromptVersion>;
  updatePromptDraft(
    version: string,
    input: { content: string; model: string; changelog: string; rationale: string | null },
  ): Promise<void>;
  discardPromptDraft(version: string): Promise<void>;
  /** Con `day` (AAAA-MM-DD): la prueba sobre ese día de llamadas, con el modelo del pipeline (26 §4.1). */
  estimatePromptTest(version: string, model?: string, day?: string): Promise<PromptEstimate>;
  startPromptTest(version: string, model?: string, day?: string): Promise<void>;
  listPromptDays(version: string): Promise<PromptTestDay[]>;
  getDayTestCalls(version: string, change: DayCallChange | "all", page: number): Promise<DayTestCalls>;
  getActivationPreview(version: string): Promise<ActivationPreview>;
  stopPromptTest(version: string): Promise<void>;
  /** Mosaico (E1): costo estimado y lanzamiento del análisis de causa de la prueba de la versión. */
  estimateCauseAnalysis(version: string, source?: VerificationSource): Promise<CauseEstimate>;
  startCauseAnalysis(version: string, source?: VerificationSource): Promise<void>;
  /** Verificación caso a caso (04-verificacion-propuesta.md §9). */
  getSegmentCalls(
    version: string,
    segment: CallList,
    criterion?: number | null,
    opts?: { vs?: string | null; sample?: number | null; scope?: VerificationScope },
  ): Promise<SegmentCalls>;
  getCaseComparison(
    version: string,
    caseId: string,
    segment?: CallList,
    criterion?: number | null,
    scope?: VerificationScope,
  ): Promise<CaseComparison>;
  saveVerification(
    caseId: string,
    criterionId: number,
    input: {
      /** Veredicto de calibración (23); el backend deriva el `outcome`. */
      verdict?: "compliant" | "non_compliant";
      outcome?: VerificationOutcome;
      note?: string | null;
      version: string;
      seenFirst: boolean;
      source?: VerificationSource;
    },
  ): Promise<VerificationRecord>;
  deleteVerification(caseId: string, criterionId: number): Promise<void>;
  /** Verificación con verificadores (docs/ux/admin-prompt-metrics/13-rol-verificador-asignacion.md). */
  getVerificationHome(): Promise<{ version: string | null; me?: VerifierSummary | null }>;
  getVerificationOverview(version: string, assignee?: string | null): Promise<VerificationOverview>;
  getVerificationProgress(version: string): Promise<VerificationProgress>;
  previewAssign(version: string, input: AssignInput): Promise<AssignPlan>;
  assign(version: string, input: AssignInput): Promise<AssignPlan>;
  /** Deja la llamada con exactamente estos Supervisores 2 (vacío = «Sin asignar»; AE22 A). */
  setAssignee(caseId: string, userIds: string[]): Promise<void>;
  /** «Eliminar cuenta» (AE24): baja lógica, el correo queda libre. */
  deleteAccount(accountId: string): Promise<void>;
  setReviewed(caseId: string, reviewed: boolean): Promise<CaseAssignment>;
  getFullRun(version: string): Promise<FullRunStatus>;
  startFullRun(version: string): Promise<FullRun>;
  /** `applyDay`: deja evaluadas con la versión las llamadas de su prueba sobre un día; `applyMissing`: días cuyas
   * llamadas fuera de la prueba se evalúan también (26 §5.2); `withoutTest`: activa un borrador sin probarlo (27). */
  activatePromptVersion(
    version: string,
    reason: string,
    opts?: { applyDay?: boolean; applyMissing?: string[]; withoutTest?: boolean },
  ): Promise<void>;
  /** «Descargar para el repo»: el zip con prompt.yaml, system.txt, lock y la entrada del CHANGELOG. */
  exportPromptVersion(version: string): Promise<Blob>;
  getActivePrompt(): Promise<{ version: string; since: string | null; changedInApp: boolean }>;
  getAdminStats(filters?: AdminStatsFilters): Promise<AdminStats>;
  /** Calidad de la IA por corrida contra el cliente (Cambio 15). */
  getAiQuality(): Promise<AiQuality>;
  getQualityGrid(seriesId: string): Promise<QualityGrid>;
  listActivity(): Promise<ActivityLogEntry[]>;

  // Procesamiento (Cambio 14)
  getProcessingStatus(): Promise<ProcessingStatus>;
  listPipelineRuns(limit?: number): Promise<PipelineRun[]>;
  listAsrFailures(): Promise<AsrFailure[]>;

  // Análisis de discrepancias (Cambio 16, solo qubico_admin)
  getDiscrepancyOverview(analysisId?: string): Promise<DiscrepancyOverview>;
  getDiscrepancyPattern(patternId: string): Promise<DiscrepancyPatternDetail>;
  estimateDiscrepancyAnalysis(input: { criteria: number[]; model: string }): Promise<DiscrepancyEstimate>;
  startDiscrepancyAnalysis(input: { criteria: number[]; model: string }): Promise<DiscrepancyAnalysisRun>;
  stopDiscrepancyAnalysis(analysisId: string): Promise<void>;
  listDiscrepancyAnalyses(): Promise<DiscrepancyAnalysisRun[]>;
  decideProposal(
    patternId: string,
    input: { decision: "accepted" | "discarded" | "pending"; text?: string; reason?: string; note?: string },
  ): Promise<DiscrepancyPattern>;
  discardObservations(input: { ids: string[]; reason: string }): Promise<DiscrepancyPattern[]>;
  setProposalFollowUp(patternId: string, status: "asked_client" | "calibrated" | "accepted"): Promise<DiscrepancyPattern>;
  getDiscrepancyFollowUp(): Promise<DiscrepancyPattern[]>;

  // Solo para la demo
  resetDemo(): Promise<void>;
}

export type { CorrectionReason };
