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
  DiscrepancyClassification,
  DiscrepancyRow,
  EscalationReason,
  Feedback,
  ItemReview,
  Kpis,
  LoginMethod,
  MyReviewRow,
  Note,
  OverrideReason,
  PendingApproval,
  QueueFilters,
  Role,
  PromptSection,
  PromptVersion,
  PromptVersionDetail,
  ActivityLogEntry,
  AdminStats,
  Permission,
  Rubric,
  User,
  UserAccount,
} from "./types";

/**
 * Interfaz única entre el front y el backend.
 *
 * Hoy la implementa `MockApi` (datos sintéticos en memoria). Cuando exista el backend
 * se agrega `HttpApi` contra FastAPI con la misma interfaz y se elige por
 * NEXT_PUBLIC_API_MODE, sin tocar las pantallas.
 */
export interface ApiClient {
  // Sesión
  /** `demoRole` existe solo en el mock (enlaces de la demo en el login). */
  login(input: { email: string; password: string } | { demoRole: Role }): Promise<User>;
  logout(): Promise<void>;
  currentUser(): Promise<User | null>;

  // Pauta
  getRubric(): Promise<Rubric>;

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

  // Notas por caso y por motivo (Cambio 09 §3.3)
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
  inviteEvaluator(input: { name: string; email: string; loginMethod: LoginMethod }): Promise<void>;
  setAccountStatus(accountId: string, status: "active" | "deactivated"): Promise<void>;
  exportFiltered(input: { format: "csv" | "xlsx"; includePii: boolean; piiReason?: string }): Promise<void>;

  // Discrepancias con el cliente (Cambio 09 §3.1, solo supervisor)
  listDiscrepancies(): Promise<DiscrepancyRow[]>;
  classifyDiscrepancy(
    caseId: string,
    input: { classification: DiscrepancyClassification | null; criterionIds: number[]; note?: string },
  ): Promise<void>;
  setPresentation(caseId: string, presented: boolean): Promise<void>;

  // Administrador Qubico (Cambio 10)
  listAccounts(): Promise<UserAccount[]>;
  inviteUser(input: { name: string; email: string; role: Role; loginMethod: LoginMethod; permissions: Permission[]; reauthToken?: string }): Promise<void>;
  setUserStatus(accountId: string, status: "active" | "deactivated", reauthToken?: string): Promise<void>;
  setAccountPermissions(accountId: string, permissions: Permission[]): Promise<void>;
  resendInvite(accountId: string): Promise<void>;
  resetMfa(accountId: string): Promise<void>;
  /** Re-autenticación con el código MFA; devuelve un token de un solo uso. */
  reauthenticate(code: string): Promise<string>;
  listPromptVersions(): Promise<PromptVersion[]>;
  getPromptVersion(version: string): Promise<PromptVersionDetail>;
  createPromptDraft(input: { version: string; model: string; changelog: string; rationale: string | null; sections: PromptSection[] }): Promise<void>;
  updatePromptDraft(version: string, input: { model: string; changelog: string; rationale: string | null; sections: PromptSection[] }): Promise<void>;
  discardPromptDraft(version: string): Promise<void>;
  startPromptEvaluation(version: string): Promise<void>;
  /** Activa una versión probada o vuelve a una retirada que fue probada. */
  activatePromptVersion(version: string, input: { reason: string; reauthToken: string }): Promise<void>;
  /** Versión vigente y desde cuándo (para el aviso a supervisores). */
  getActivePrompt(): Promise<{ version: string; since: string; changedInApp: boolean }>;
  getAdminStats(): Promise<AdminStats>;
  listActivity(): Promise<ActivityLogEntry[]>;

  // Registro de accesos (D-13, L-18)
  logAgentSearch(agentId: string): Promise<void>;

  // Solo para la demo
  resetDemo(): Promise<void>;
}

export type { CorrectionReason };
