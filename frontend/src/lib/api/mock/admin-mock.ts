/**
 * Administrador Qubico en el modo demo (Cambio 12): cuentas, versiones del prompt con su prueba, stats y actividad.
 * Datos 100 % sintéticos y en memoria; con NEXT_PUBLIC_API_MODE=http todo viene de routes_admin.py.
 */
import type {
  ActivationPreview,
  ActivityLogEntry,
  DayEvaluation,
  DayMetrics,
  DayTestCall,
  PromptTestDay,
  AdminStats,
  Company,
  AsrFailure,
  CriterionRejections,
  EvaluationMetrics,
  InviteInfo,
  PipelineRun,
  ProcessingStatus,
  FollowUpPromptPreview,
  PromptVersion,
  PromptVersionDetail,
  ReportPreview,
  ReportVersion,
  UserAccount,
} from "../admin-types";
import { ApiError } from "../admin-types";
import type { ApiClient } from "../client";
import type { Role, User } from "../types";
import { RUBRIC } from "./data";
import { acceptedPromptRules, includeProposals } from "./discrepancy-mock";
import { mockAiQuality } from "./quality-mock";

type AdminApi = Pick<
  ApiClient,
  | "getInvite"
  | "acceptInvite"
  | "forgotPassword"
  | "listAccounts"
  | "inviteUser"
  | "setAccountCompany"
  | "listCompanies"
  | "createCompany"
  | "renameCompany"
  | "listReportDays"
  | "getReportPreview"
  | "generateReport"
  | "uploadReport"
  | "downloadReport"
  | "setUserStatus"
  | "setAccountPermissions"
  | "resendInvite"
  | "sendPasswordReset"
  | "listModels"
  | "listPromptVersions"
  | "getPromptVersion"
  | "createPromptVersion"
  | "previewPromptFromFollowUp"
  | "createPromptFromFollowUp"
  | "updatePromptDraft"
  | "discardPromptDraft"
  | "estimatePromptTest"
  | "startPromptTest"
  | "stopPromptTest"
  | "listPromptDays"
  | "getDayTestCalls"
  | "getActivationPreview"
  | "estimateCauseAnalysis"
  | "startCauseAnalysis"
  | "getSegmentCalls"
  | "getCaseComparison"
  | "saveVerification"
  | "deleteVerification"
  | "getVerificationHome"
  | "getVerificationOverview"
  | "getVerificationProgress"
  | "previewAssign"
  | "assign"
  | "setAssignee"
  | "deleteAccount"
  | "setReviewed"
  | "getFullRun"
  | "startFullRun"
  | "activatePromptVersion"
  | "exportPromptVersion"
  | "getActivePrompt"
  | "getAdminStats"
  | "getAiQuality"
  | "getQualityGrid"
  | "listActivity"
  | "getProcessingStatus"
  | "listPipelineRuns"
  | "listAsrFailures"
>;

const MODELS = [
  { name: "gemini-demo", provider: "gemini" },
  { name: "sonnet-demo", provider: "anthropic" },
];

const BASE_PROMPT = [
  "Eres un evaluador de calidad de llamadas de retención de seguros (texto sintético de la demo).",
  "1. Un motivo incumple solo si hay evidencia explícita en la transcripción.",
  "2. Si la evidencia es ambigua, marca el criterio como dudoso.",
].join("\n");

const metrics = (match: number, extra = 0): EvaluationMetrics => ({
  references: [
    { kind: "client", n: 100, matchRate: match, uncertainRate: 6 - extra, aiOnlyFail: 21 - 3 * extra, aiMissedFail: 9, unvalidatedQuoteRate: 3.1 },
    { kind: "app_evaluators", n: 42, matchRate: match + 8, uncertainRate: 5, aiOnlyFail: 6, aiMissedFail: 3, unvalidatedQuoteRate: 2.4 },
  ],
  costPerCallUsd: 0.0041 + extra * 0.0002,
  latencyMsP50: 1700,
  latencyMsP95: 3200 + extra * 80,
  byCriterion: [
    { criterionId: 28, failCount: 22 - extra * 3 },
    { criterionId: 13, failCount: 14 },
    { criterionId: 18, failCount: 9 - extra },
  ],
  // Mosaico (sintético): cuadra con criterionScores de abajo.
  agreement: {
    byCall: {
      n: 100,
      agree: match,
      undecided: 6 - extra,
      promptFn: 9 + 4 * extra - (extra ? 2 : 0),
      promptFp: 100 - match - (6 - extra) - (9 + 4 * extra) - (extra ? 1 : 0),
      reviewer: extra ? 3 : 0,
      reviewerFn: extra ? 2 : 0,
      reviewerFp: extra ? 1 : 0,
    },
    byCallCriterion: {
      n: 3300,
      agree: 3300 - 70 - 12 - (extra ? 6 : 0),
      undecided: 12,
      promptFn: 38,
      promptFp: 32,
      reviewer: extra ? 6 : 0,
      reviewerFn: extra ? 4 : 0,
      reviewerFp: extra ? 2 : 0,
    },
    criteria: 33,
    // Acuerdo en criterios (sintético): suma byCall.agree.
    reasonMatch: {
      n: match,
      bothPass: Math.round(match * 0.43),
      same: Math.round(match * 0.19),
      partial: Math.round(match * 0.22),
      none: match - Math.round(match * 0.43) - Math.round(match * 0.19) - Math.round(match * 0.22),
    },
    causeAnalysis: { status: extra ? "done" : "none", costUsd: extra ? 4.2 : null, finishedAt: extra ? "2026-11-11T18:00:00" : null, disagreements: 100 - match - (6 - extra), findingsStored: !!extra },
  },
  // Datos sintéticos de demo (no son de la corredora): 50 llamadas aprobadas y 50 rechazadas por la planilla.
  criterionScores: {
    n: 100,
    callMatchRate: match / 100,
    callFpRate: (21 - 9 * extra) / 50,
    callFnRate: (9 + 4 * extra) / 50,
    callUncertainRate: (6 - extra) / 100,
    fpGoal: 0.05,
    fnGoal: 0.2,
    nCalls: 100,
    nApproved: 50,
    nRejected: 50,
    fpCount: 21 - 9 * extra,
    fnCount: 9 + 4 * extra,
    uncertainCount: 6 - extra,
    minSupport: 5,
    byCriterion: [
      { criterionId: 13, support: 12, tp: 8, fp: 6 - extra, fn: 4 },
      { criterionId: 18, support: 14, tp: 5, fp: 4 - extra, fn: 9 + 2 * extra },
      { criterionId: 25, support: 0, tp: 0, fp: 11 - 5 * extra, fn: 0 },
      { criterionId: 28, support: 3, tp: 2, fp: 20 - extra * 3, fn: 1 },
    ],
  },
});

interface Record_ {
  meta: PromptVersion;
  content: string;
  history: PromptVersionDetail["history"];
  run: { status: "running" | "done" | "stopped"; startedAt: number; total: number; metrics: EvaluationMetrics | null; stoppedBy?: string; finishedAt?: string } | null;
}

const iso = (d = new Date()) => d.toISOString();
const meta = (version: string, status: PromptVersion["status"], changelog: string, extra: Partial<PromptVersion> = {}): PromptVersion => ({
  version,
  status,
  source: "yaml",
  model: "gemini-demo",
  changelog,
  rationale: null,
  createdBy: "Admin Qubico (demo)",
  createdAt: "2026-10-12T10:00:00",
  testedAt: status === "draft" ? null : "2026-10-12T11:00:00",
  activatedBy: null,
  activatedAt: null,
  activationReason: null,
  activatedWithoutTest: false,
  retiredAt: null,
  ...extra,
});

const DEMO_COMPANY = { id: "co-demo", name: "Empresa Ejemplo" };

const state = {
  accounts: [
    { id: "u-adm-1", name: "Admin Qubico (demo)", email: "admin@qubico-ejemplo.cl", role: "qubico_admin", status: "active", loginMethod: "password", permissions: [], lastLoginAt: "2026-10-22T08:10:00", createdBy: "Script inicial", createdAt: "2026-10-01T09:00:00", company: null },
    { id: "u-sup-1", name: "Jorge Lagos", email: "jorge.lagos@empresa-ejemplo.cl", role: "supervisor", status: "active", loginMethod: "password", permissions: ["manage_catalog"], lastLoginAt: "2026-10-21T17:40:00", createdBy: "Admin Qubico (demo)", createdAt: "2026-10-02T10:00:00", company: { id: "co-demo", name: "Empresa Ejemplo" } },
    { id: "u-aud-1", name: "Ana Pérez", email: "ana.perez@empresa-ejemplo.cl", role: "evaluator", status: "active", loginMethod: "password", permissions: ["view_model_io"], lastLoginAt: "2026-10-22T08:30:00", createdBy: "Jorge Lagos", createdAt: "2026-10-03T09:00:00", company: { id: "co-demo", name: "Empresa Ejemplo" } },
    { id: "u-aud-3", name: "Sofía Reyes", email: "sofia.reyes@empresa-ejemplo.cl", role: "evaluator", status: "invite_expired", loginMethod: "password", permissions: [], lastLoginAt: null, createdBy: "Jorge Lagos", createdAt: "2026-10-15T15:00:00", company: null },
  ] as UserAccount[],
  companies: [{ ...DEMO_COMPANY, userCount: 0, caseCount: 120, createdAt: "2026-10-01T09:00:00" }] as Company[],
  prompts: [
    { meta: meta("2.9", "retired", "Criterio de Johannes para el criterio 32.", { activatedAt: "2026-10-20T09:00:00", retiredAt: "2026-10-22T09:00:00" }), content: BASE_PROMPT, history: [], run: { status: "done", startedAt: 0, total: 100, metrics: metrics(68) } },
    { meta: meta("2.10", "active", "Exige frases exactas en el cierre.", { activatedAt: "2026-10-22T09:00:00", activationReason: "Sube la coincidencia con la planilla." }), content: `${BASE_PROMPT}\n3. Verifica las frases exactas del protocolo de cierre.`, history: [], run: { status: "done", startedAt: 0, total: 100, metrics: metrics(70, 1) } },
  ] as Record_[],
  activity: [
    { id: "a-1", at: "2026-10-22T09:00:00", actorId: "u-adm-1", actorName: "Admin Qubico (demo)", actorRole: "qubico_admin", action: "prompt_activated", target: "Prompt v2.10", details: "Sube la coincidencia con la planilla." },
  ] as ActivityLogEntry[],
  changedInApp: false,
};

let currentUser: () => User | null = () => null;
export function bindUser(fn: () => User | null) {
  currentUser = fn;
}

/** Rechazos por criterio de la demo: reparte los rechazos del día en unos pocos criterios, siempre igual. */
const demoCriteria = (rejected: number): CriterionRejections[] => {
  const spread: Record<number, [number, number]> = { 30: [0.5, 0.3], 7: [0.3, 0.1], 25: [0.25, 0.1], 12: [0.15, 0], 2: [0.05, 0] };
  return Object.values(RUBRIC.criteria)
    .sort((a, b) => a.id - b.id)
    .map((c) => {
      const [share, alone] = spread[c.id] ?? [0, 0];
      return { criterionId: c.id, description: c.name, rejected: Math.round(rejected * share), only: Math.round(rejected * alone) };
    });
};
const reportDay = (date: string, calls: number, reviewed: number, rejected: number): ReportPreview => ({
  date, calls, reviewed, approved: calls - rejected, rejected, notEvaluated: 0, criteria: demoCriteria(rejected), hasChanges: true, versions: [],
});
const reportVersion = (date: string, id: string, version: number, callCount: number, createdAt: string, createdBy: string): ReportVersion => ({
  id, version, callCount, createdAt, createdBy, fileName: `report_${date}_v${version}.xlsx`,
  canUpload: true, uploadedAt: null, uploadedBy: null,
});
/** Reportes diarios de la empresa de la demo. */
const reportDays: ReportPreview[] = [
  reportDay("2026-10-22", 42, 12, 15),
  {
    ...reportDay("2026-10-21", 40, 40, 13),
    versions: [reportVersion("2026-10-21", "rep-1", 1, 40, "2026-10-22T09:10:00", "Admin Qubico (demo)")],
  },
  {
    ...reportDay("2026-10-20", 38, 38, 11),
    hasChanges: false,
    versions: [reportVersion("2026-10-20", "rep-0", 1, 38, "2026-10-21T09:05:00", "Admin Qubico (demo)")],
  },
];
const findReportDay = (companyId: string, date: string) => {
  const day = companyId === DEMO_COMPANY.id ? reportDays.find((d) => d.date === date) : undefined;
  if (!day) throw new ApiError("no_calls");
  return day;
};

const wait = <T>(fn: () => T, ms = 220) => new Promise<T>((resolve, reject) => setTimeout(() => {
  try {
    resolve(structuredClone(fn()));
  } catch (e) {
    reject(e);
  }
}, ms));

function log(action: string, target: string, details = "") {
  const u = currentUser();
  state.activity.unshift({ id: `a-${Date.now()}`, at: iso(), actorId: u?.id ?? "?", actorName: u?.name ?? "?", actorRole: (u?.role ?? "qubico_admin") as Role, action, target, details });
}

const key = (v: string) => v.split(".").map(Number);
const greater = (a: string, b: string) => {
  const [x, y] = [key(a), key(b)];
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0);
  return false;
};
const active = () => state.prompts.find((p) => p.meta.status === "active")!;

/** Cambio 18 en la demo: aplica las reglas aceptadas a un criterio sintético por criterio, como prompt_followup.py. */
function followUpPreview(ids: string[], overrides: Record<number, string>): FollowUpPromptPreview {
  const cur = active().meta.version;
  let next = `${cur.split(".")[0]}.${Number(cur.split(".")[1]) + 1}`;
  while (state.prompts.some((p) => p.meta.version === next)) next = `${next.split(".")[0]}.${Number(next.split(".")[1]) + 1}`;
  const byMotive = new Map<number, ReturnType<typeof acceptedPromptRules>>();
  for (const p of acceptedPromptRules(ids)) byMotive.set(p.criterionId, [...(byMotive.get(p.criterionId) ?? []), p]);
  const criteria = [...byMotive.entries()]
    .sort(([a], [b]) => a - b)
    .map(([criterionId, rules]) => {
      const before = `Criterio sintético del criterio ${criterionId} en la demo.`;
      let current = before;
      const results = rules.map((p) => {
        const action = p.proposal?.action ?? null;
        const text = (p.proposal?.editedText ?? p.proposal?.text ?? "").trim();
        let state: "applied" | "free_text" | "review" = action === "append" ? "applied" : "free_text";
        let reviewReason: string | null = null;
        if (action === "replace") {
          const words = (p.proposal?.find ?? "").split(/\s+/).filter(Boolean).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
          const found = words.length ? [...current.matchAll(new RegExp(words.join("\\s+"), "g"))] : [];
          if (found.length === 1) {
            current = current.slice(0, found[0].index) + text + current.slice(found[0].index! + found[0][0].length);
            state = "applied";
          } else {
            state = "review";
            reviewReason = found.length ? `«${p.proposal?.find}» aparece ${found.length} veces; edita el texto final.` : `No se encontró «${p.proposal?.find}» en el criterio actual.`;
          }
        } else current = `${current}\n${text}`;
        const note = `Patrón #${p.rank} (análisis de la demo) · aceptada por ${p.decision?.by ?? "?"}${p.decision?.note ? `: ${p.decision.note}` : ""}`;
        return { proposalId: p.id, patternRank: p.rank, patternTitle: p.title, action, find: p.proposal?.find ?? null, text, state, reviewReason, historyNote: note, acceptedBy: p.decision?.by ?? "?", acceptedAt: p.decision?.at ?? iso(), note: p.decision?.note ?? null };
      });
      const override = overrides[criterionId];
      const manual = override !== undefined && override.trim() !== current.trim();
      return {
        criterionId,
        title: rules[0].criterionName ?? `Criterio ${criterionId}`,
        before,
        generated: current,
        after: manual ? override.trim() : current,
        manual,
        rules: results.map((r) => (manual && r.state === "review" ? { ...r, state: "manual" as const, reviewReason: null } : r)),
      };
    });
  return {
    baseVersion: cur,
    baseIsActive: true,
    version: next,
    model: active().meta.model,
    changelog: `Reglas del análisis de discrepancias: ${criteria.length === 1 ? "criterio" : "criterios"} ${criteria.map((c) => c.criterionId).join(", ")}.`,
    rationale: criteria.flatMap((c) => c.rules.map((r) => `Criterio ${c.criterionId} · Patrón #${r.patternRank}: ${r.note ?? r.patternTitle}`)).join("\n"),
    criteria,
  };
}
const find = (version: string) => {
  const p = state.prompts.find((x) => x.meta.version === version);
  if (!p) throw new ApiError("not_found");
  return p;
};

/** La prueba de la demo avanza sola: ~1 llamada cada 100 ms. */
function settle(p: Record_) {
  if (!p.run || p.run.status !== "running") return;
  if (Date.now() - p.run.startedAt > p.run.total * 100) {
    p.run.status = "done";
    p.run.finishedAt = iso();
    p.run.metrics = metrics(73, 2);
    p.meta.status = "tested";
    p.meta.testedAt = iso();
    p.history.push({ at: iso(), actor: "Sistema", action: `Terminó la prueba · ${p.run.total} llamadas` });
  }
}

// --- Prueba sobre un día de llamadas (docs/ux/admin-prompt-metrics/26), sintética -------------------------------------

const DEMO_DAYS: PromptTestDay[] = [
  { day: "2026-12-04", label: "4 de diciembre", calls: 209, reviewed: 7, versions: { "2.10": 209 }, testedOn: [] },
  { day: "2026-12-03", label: "3 de diciembre", calls: 256, reviewed: 31, versions: { "2.10": 240, "2.9": 16 }, testedOn: [] },
  { day: "2026-12-02", label: "2 de diciembre", calls: 242, reviewed: 58, versions: { "2.9": 242 }, testedOn: [] },
];
const DAY_PER_CALL = 0.006;
type DayRun = { status: "running" | "done" | "stopped"; startedAt: number; day: PromptTestDay; stoppedBy?: string; finishedAt?: string };
const dayRuns = new Map<string, DayRun>();
/** Versiones activadas con «evaluar el día»: el día ya no tiene llamadas elegibles. */
const appliedDays = new Set<string>();

const dayMetrics = (n: number): DayMetrics => ({
  kind: "day",
  calls: n,
  errors: 0,
  verdicts: [
    { verdict: "compliant", base: 85, next: 163 },
    { verdict: "non_compliant", base: n - 88, next: n - 166 },
    { verdict: "uncertain", base: 3, next: 3 },
  ],
  changed: 78,
  toCompliant: 76,
  toNonCompliant: 2,
  criteriaOnly: 9,
  byCriterion: [
    { criterionId: 15, base: 84, next: 6 },
    { criterionId: 2, base: 20, next: 22 },
    { criterionId: 28, base: 14, next: 13 },
    { criterionId: 13, base: 11, next: 11 },
  ],
  evaluator: { n: 7, baseMatch: 4, nextMatch: 6 },
  costUsd: +(n * DAY_PER_CALL * 0.95).toFixed(4),
  costPerCallUsd: DAY_PER_CALL * 0.95,
  latencyMsAvg: 6200,
});

function dayEvaluationOf(version: string): DayEvaluation | null {
  const r = dayRuns.get(version);
  if (!r) return null;
  const total = r.day.calls;
  if (r.status === "running" && Date.now() - r.startedAt > total * 30) {
    r.status = "done";
    r.finishedAt = iso();
    const p = find(version);
    if (p.meta.status === "testing") Object.assign(p.meta, { status: "tested", testedAt: iso() });
    p.history.push({ at: iso(), actor: "Sistema", action: `Terminó la prueba sobre el ${r.day.label} · ${total} llamadas` });
  }
  const done = r.status === "done" ? total : Math.min(total, Math.floor((Date.now() - r.startedAt) / 30));
  return {
    id: `day-${version}`,
    purpose: "day",
    day: r.day.day,
    dayLabel: r.day.label,
    status: r.status,
    model: "gemini-demo",
    total,
    done,
    estimatedCostUsd: +(total * DAY_PER_CALL).toFixed(4),
    costUsd: +(done * DAY_PER_CALL * 0.95).toFixed(4),
    requestedBy: "Admin Qubico (demo)",
    stoppedBy: r.stoppedBy ?? null,
    startedAt: iso(new Date(r.startedAt)),
    finishedAt: r.finishedAt ?? null,
    error: null,
    metrics: r.status === "done" ? dayMetrics(total) : null,
  };
}

const DEMO_DAY_CALLS: DayTestCall[] = Array.from({ length: 87 }, (_, i) => {
  const change = i < 76 ? "to_compliant" : i < 78 ? "to_non_compliant" : "criteria";
  return {
    caseId: `case-day-${i}`,
    callId: String(880100 + i),
    agent: ["Ejecutivo Uno (demo)", "Ejecutiva Dos (demo)", "Ejecutivo Tres (demo)"][i % 3],
    baseVerdict: change === "to_non_compliant" ? "compliant" : "non_compliant",
    verdict: change === "to_compliant" ? "compliant" : "non_compliant",
    change,
    stopsFailing: change === "to_compliant" ? [15] : change === "criteria" ? [28] : [],
    startsFailing: change === "to_non_compliant" ? [2] : change === "criteria" ? [13] : [],
    app: i % 11 === 0 ? (change === "to_compliant" ? "compliant" : "non_compliant") : null,
  };
});

function evaluationOf(p: Record_): PromptVersionDetail["evaluation"] {
  if (!p.run) return null;
  settle(p);
  const done = p.run.status === "done" ? p.run.total : Math.min(p.run.total, Math.floor((Date.now() - p.run.startedAt) / 100));
  return {
    id: `ev-${p.meta.version}`,
    status: p.run.status,
    model: p.meta.model,
    total: p.run.total,
    done,
    estimatedCostUsd: +(p.run.total * 0.0041).toFixed(4),
    costUsd: +(done * 0.0041).toFixed(4),
    requestedBy: "Admin Qubico (demo)",
    stoppedBy: p.run.stoppedBy ?? null,
    startedAt: p.run.startedAt ? iso(new Date(p.run.startedAt)) : null,
    finishedAt: p.run.status === "running" ? null : (p.run.finishedAt ?? "2026-10-22T08:00:00.000Z"),
    error: null,
    metrics: p.run.metrics,
  };
}


// --- Procesamiento (Cambio 14): una pasada simulada que avanza con el reloj y vuelve a empezar cada 15 min -------
const LOOP_MS = 15 * 60_000;
const MOCK_START = Date.now();
const runAt = (fields: Partial<PipelineRun>, startedMsAgo: number, minutes: number): PipelineRun => ({
  id: 0,
  startedAt: iso(new Date(Date.now() - startedMsAgo)),
  finishedAt: iso(new Date(Date.now() - startedMsAgo + minutes * 60_000)),
  status: "done",
  stage: null,
  audios: 412,
  waitingMetadata: 37,
  batchSize: 100,
  remaining: 275,
  transcribeTotal: 100,
  transcribed: 100,
  asrErrors: 0,
  asrRateLimited: 0,
  validateTotal: 100,
  validated: 100,
  archived: 100,
  error: null,
  ...fields,
});

function simulatedPass(): { run: PipelineRun | null; elapsed: number; cycle: number } {
  const since = Date.now() - MOCK_START;
  const cycle = Math.floor(since / LOOP_MS);
  const elapsed = since % LOOP_MS;
  // 0–5 s revisa el SFTP, 5–65 s transcribe, 65–105 s valida, 105–110 s archiva; después espera.
  if (elapsed > 110_000) return { run: null, elapsed, cycle };
  const k = (from: number, to: number, n: number) => Math.max(0, Math.min(n, Math.floor(((elapsed - from) / (to - from)) * n)));
  const stage = elapsed < 5_000 ? "listing" : elapsed < 65_000 ? "transcribing" : elapsed < 105_000 ? "validating" : "archiving";
  const transcribed = k(5_000, 65_000, 100);
  const errors = transcribed > 40 ? 2 : 0;
  const listed = stage !== "listing";
  return {
    elapsed,
    cycle,
    run: {
      ...runAt({}, elapsed, 0),
      id: 30 + cycle,
      finishedAt: null,
      status: "running",
      stage,
      audios: listed ? 412 : 0,
      waitingMetadata: listed ? 37 : 0,
      batchSize: listed ? 100 : 0,
      remaining: listed ? 275 : 0,
      transcribeTotal: listed ? 100 : 0,
      transcribed: transcribed - errors - (transcribed > 70 ? 1 : 0),
      asrErrors: errors,
      asrRateLimited: transcribed > 70 ? 1 : 0,
      validateTotal: elapsed >= 65_000 ? 97 : 0,
      validated: k(65_000, 105_000, 97),
      archived: 0,
    },
  };
}

function mockRuns(): PipelineRun[] {
  const { run, elapsed, cycle } = simulatedPass();
  const past = Array.from({ length: 19 }, (_, i) =>
    runAt(
      i === 2
        ? { status: "failed", error: "ConnectionError: no se pudo conectar al SFTP", transcribed: 0, transcribeTotal: 0, validated: 0, validateTotal: 0, archived: 0, batchSize: 0 }
        : i === 5
          ? { status: "interrupted", transcribed: 41, validated: 0, validateTotal: 0, archived: 0 }
          : { asrErrors: i % 4 === 0 ? 2 : 0, transcribed: i % 4 === 0 ? 98 : 100 },
      elapsed + (i + 1) * LOOP_MS,
      i === 2 ? 0.2 : 4 + (i % 3),
    ),
  ).map((r, i) => ({ ...r, id: 29 + cycle - i }));
  return run ? [run, ...past] : [runAt({ id: 30 + cycle }, elapsed, 2), ...past.slice(0, 19)];
}

const MOCK_FAILURES: AsrFailure[] = [
  { stem: "10000231_20261030_301122", error: "RuntimeError: el audio no tiene canal de voz", attempts: 3, lastAttemptAt: "2026-11-02T09:15:00" },
  { stem: "10000245_20261030_301190", error: "TimeoutError: el proveedor de ASR no respondió en 600 s", attempts: 1, lastAttemptAt: "2026-11-02T09:16:00" },
];

export const adminMock: AdminApi = {
  getInvite: (token) =>
    wait((): InviteInfo => (token === "vencido" ? { state: "expired", expiresAt: "2026-10-20T10:00:00" } : { state: "valid", kind: "invite", name: "Persona Invitada", email: "invitada@empresa-ejemplo.cl", role: "evaluator", invitedBy: "Jorge Lagos", expiresAt: iso(new Date(Date.now() + 72 * 3600_000)) })),
  acceptInvite: (_token, input) =>
    wait(() => {
      if (input.password.length < 12) throw new ApiError("short_password");
      if (!input.acceptTerms) throw new ApiError("terms_required");
      return { id: "u-aud-new", name: "Persona Invitada", email: "invitada@empresa-ejemplo.cl", role: "evaluator", permissions: [] } as User;
    }),
  forgotPassword: () => wait(() => undefined),

  listAccounts: () => wait(() => state.accounts),
  inviteUser: (input) =>
    wait(() => {
      if (state.accounts.some((a) => a.email === input.email.toLowerCase())) throw new ApiError("duplicate_email");
      const company = state.companies.find((c) => c.id === input.companyId);
      if (input.companyId && !company) throw new ApiError("company_not_found");
      state.accounts.push({ id: `u-${Date.now()}`, name: input.name, email: input.email.toLowerCase(), role: input.role, status: "invited", loginMethod: "password", permissions: input.permissions, lastLoginAt: null, createdBy: currentUser()?.name ?? "?", createdAt: iso(), company: company && input.role !== "qubico_admin" ? { id: company.id, name: company.name } : null });
      log("account_invited", input.email, `Rol: ${input.role}`);
    }),
  setAccountCompany: (id, companyId) =>
    wait(() => {
      const a = state.accounts.find((x) => x.id === id);
      if (!a) throw new ApiError("not_found");
      if (a.role === "qubico_admin") throw new ApiError("admin_has_no_company");
      const company = companyId ? state.companies.find((c) => c.id === companyId) : null;
      if (companyId && !company) throw new ApiError("company_not_found");
      a.company = company ? { id: company.id, name: company.name } : null;
      log("account_company_changed", a.email, company?.name ?? "sin empresa");
    }),
  listCompanies: () =>
    wait(() =>
      state.companies
        .map((c) => ({ ...c, userCount: state.accounts.filter((a) => a.company?.id === c.id).length }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    ),
  createCompany: (name) =>
    wait(() => {
      const clean = name.trim();
      if (!clean) throw new ApiError("invalid");
      if (state.companies.some((c) => c.name === clean)) throw new ApiError("duplicate_name");
      const company: Company = { id: `co-${Date.now()}`, name: clean, userCount: 0, caseCount: 0, createdAt: iso() };
      state.companies.push(company);
      log("company_created", clean);
      return company;
    }),
  renameCompany: (id, name) =>
    wait(() => {
      const clean = name.trim();
      const company = state.companies.find((c) => c.id === id);
      if (!company) throw new ApiError("not_found");
      if (!clean) throw new ApiError("invalid");
      if (state.companies.some((c) => c.name === clean && c.id !== id)) throw new ApiError("duplicate_name");
      log("company_renamed", clean, `Antes: ${company.name}`);
      company.name = clean;
      for (const a of state.accounts) if (a.company?.id === id) a.company.name = clean;
    }),
  listReportDays: (companyId) =>
    wait(() =>
      (companyId === DEMO_COMPANY.id ? reportDays : []).map((d) => ({
        date: d.date,
        calls: d.calls,
        latestVersion: d.versions[0]?.version ?? null,
        hasChanges: d.versions.length > 0 && d.hasChanges,
      })),
    ),
  getReportPreview: (companyId, date) => wait(() => findReportDay(companyId, date)),
  generateReport: (companyId, date) =>
    wait(() => {
      const day = findReportDay(companyId, date);
      if (!day.hasChanges) throw new ApiError("no_changes");
      const version = reportVersion(date, `rep-${Date.now()}`, day.versions.length + 1, day.calls, iso(), currentUser()?.name ?? "?");
      for (const v of day.versions) v.canUpload = false;
      day.versions.unshift(version);
      day.hasChanges = false;
      log("report_generated", `${date} v${version.version}`);
      return version;
    }),
  uploadReport: (id) =>
    wait(() => {
      const version = reportDays.flatMap((d) => d.versions).find((v) => v.id === id);
      if (!version?.canUpload) throw new ApiError("cannot_upload");
      Object.assign(version, { canUpload: false, uploadedAt: iso(), uploadedBy: currentUser()?.name ?? "?" });
      log("report_uploaded", version.fileName);
      return version;
    }),
  downloadReport: () => wait(() => ({ blob: new Blob(["ID_LLAMADA;ESTADO_CALIDAD\r\n"], { type: "text/csv" }), filename: "reporte-demo.csv" })),
  setUserStatus: (id, status) =>
    wait(() => {
      const a = state.accounts.find((x) => x.id === id);
      if (!a) throw new ApiError("not_found");
      if (a.id === currentUser()?.id) throw new ApiError("self");
      if (a.role === "qubico_admin" && status === "deactivated" && state.accounts.filter((x) => x.role === "qubico_admin" && x.status === "active").length <= 1)
        throw new ApiError("last_admin");
      a.status = status;
      log(status === "active" ? "account_reactivated" : "account_deactivated", a.email);
    }),
  setAccountPermissions: (id, permissions) =>
    wait(() => {
      const a = state.accounts.find((x) => x.id === id)!;
      a.permissions = permissions;
      log("permission_changed", a.email, permissions.join(", ") || "sin permisos");
    }),
  resendInvite: (id) =>
    wait(() => {
      const a = state.accounts.find((x) => x.id === id)!;
      a.status = "invited";
      log("invite_resent", a.email);
    }),
  sendPasswordReset: (id) => wait(() => log("password_reset_sent", state.accounts.find((x) => x.id === id)!.email)),

  listModels: () => wait(() => MODELS),
  listPromptVersions: () =>
    wait(() =>
      [...state.prompts].sort((a, b) => (greater(a.meta.version, b.meta.version) ? -1 : 1)).map((p) => ({ ...p.meta, evaluation: evaluationOf(p) })),
    ),
  getPromptVersion: (version) =>
    wait((): PromptVersionDetail => {
      const p = find(version);
      const cur = active();
      return {
        meta: p.meta,
        content: p.content,
        systemText: p.content,
        spec: null,
        activeVersion: cur.meta.version,
        diff: cur === p ? null : { kind: "text", base: cur.content, next: p.content },
        evaluation: evaluationOf(p),
        dayEvaluation: dayEvaluationOf(p.meta.version),
        applyEvaluation: null,
        testRunning: p.run?.status === "running" || dayRuns.get(p.meta.version)?.status === "running",
        activeMetrics: cur.run?.metrics ?? null,
        loop:
          p.meta.version === cur.meta.version
            ? null
            : {
                id: "loop-demo",
                status: "running",
                rounds: [
                  { round: 0, version: cur.meta.version, parentVersion: null, agreement: cur.run?.metrics?.agreement ?? null },
                  { round: 1, version: p.meta.version, parentVersion: cur.meta.version, agreement: p.run?.status === "done" ? (p.run.metrics?.agreement ?? null) : null },
                ],
              },
        history: p.history,
      };
    }),
  createPromptVersion: (input) =>
    wait(() => {
      const version = input.source === "yaml" ? (/^version:\s*"?([\d.]+)"?/m.exec(input.content)?.[1] ?? "") : (input.version ?? "");
      const errors: string[] = [];
      if (!/^\d+\.\d+$/.test(version)) errors.push("Escribe la versión como X.Y, por ejemplo 2.11.");
      else if (!greater(version, active().meta.version)) errors.push(`La versión debe ser mayor que la vigente (v${active().meta.version}).`);
      if (state.prompts.some((p) => p.meta.version === version)) errors.push(`Ya existe la versión v${version}.`);
      if (!input.changelog.trim()) errors.push("Cuenta qué cambió en esta versión.");
      if (errors.length) throw new ApiError("invalid_prompt", errors);
      const record: Record_ = {
        meta: meta(version, "draft", input.changelog.trim(), { source: input.source, model: input.model, rationale: input.rationale, createdBy: currentUser()?.name ?? "?", createdAt: iso() }),
        content: input.content,
        history: [{ at: iso(), actor: currentUser()?.name ?? "?", action: "Creó el borrador" }],
        run: null,
      };
      state.prompts.push(record);
      log("prompt_published", `Prompt v${version}`, input.changelog);
      return record.meta;
    }),
  previewPromptFromFollowUp: (input) => wait(() => followUpPreview(input.proposalIds, input.overrides ?? {})),
  createPromptFromFollowUp: (input) =>
    wait(() => {
      const preview = followUpPreview(input.proposalIds, input.overrides);
      if (preview.baseVersion !== input.baseVersion) throw new ApiError("base_changed");
      if (preview.criteria.some((c) => c.rules.some((r) => r.state === "review"))) throw new ApiError("review_pending");
      const cur = active();
      const added = preview.criteria.map((c) => `Criterio ${c.criterionId} · Criterio: ${c.after}`).join("\n");
      const record: Record_ = {
        meta: meta(preview.version, "draft", input.changelog.trim(), { source: cur.meta.source, model: input.model, rationale: input.rationale, createdBy: currentUser()?.name ?? "?", createdAt: iso() }),
        content: `${cur.content}\n${added}`,
        history: [{ at: iso(), actor: currentUser()?.name ?? "?", action: "Creó el borrador" }],
        run: null,
      };
      state.prompts.push(record);
      includeProposals(input.proposalIds, preview.version);
      const manual = preview.criteria.filter((c) => c.manual).length;
      log("prompt_published", `Prompt v${preview.version}`, `Creó el borrador v${preview.version} desde Seguimiento con ${input.proposalIds.length} reglas (${manual} editadas a mano).`);
      return record.meta;
    }),
  updatePromptDraft: (version, input) =>
    wait(() => {
      const p = find(version);
      if (p.meta.status !== "draft") throw new ApiError("invalid_prompt", ["La versión ya no se puede editar: crea una versión nueva."]);
      Object.assign(p.meta, { model: input.model, changelog: input.changelog, rationale: input.rationale });
      p.content = input.content;
    }),
  discardPromptDraft: (version) =>
    wait(() => {
      state.prompts = state.prompts.filter((p) => !(p.meta.version === version && p.meta.status === "draft"));
    }),
  estimatePromptTest: (_version, model, day) =>
    wait(() => {
      const d = day ? DEMO_DAYS.find((x) => x.day === day) : undefined;
      if (d) return { calls: d.calls, model: "gemini-demo", perCallUsd: DAY_PER_CALL, totalUsd: +(d.calls * DAY_PER_CALL).toFixed(4), minutes: +(d.calls / 50).toFixed(1), day };
      return { calls: 100, model: model ?? "gemini-demo", perCallUsd: model === "sonnet-demo" ? 0.019 : 0.0041, totalUsd: model === "sonnet-demo" ? 1.9 : 0.41, minutes: 0.2 };
    }),
  listPromptDays: (version) =>
    wait(() => {
      const r = dayRuns.get(version);
      return DEMO_DAYS.map((d) => ({ ...d, testedOn: r?.status === "done" && r.day.day === d.day ? [r.finishedAt ?? iso()] : [] }));
    }),
  getDayTestCalls: (_version, change, page) =>
    wait(() => {
      const rows = DEMO_DAY_CALLS.filter((r) => change === "all" || r.change === change);
      return { total: rows.length, page, pageSize: 25, rows: rows.slice((page - 1) * 25, page * 25) };
    }),
  getActivationPreview: (version) =>
    wait((): ActivationPreview => {
      const p = find(version);
      const r = dayRuns.get(version);
      const day = r?.status === "done" ? r.day : null;
      const applied = appliedDays.has(version);
      return {
        referenceTested: p.run?.status === "done",
        pipelineModel: "gemini-demo",
        dayTest: day
          ? {
              id: `day-${version}`,
              day: day.day,
              label: day.label,
              calls: day.calls,
              model: "gemini-demo",
              modelMatches: true,
              baseVersions: day.versions,
              eligible: applied ? 0 : day.calls - 8,
              toCompliant: applied ? 0 : 73,
              toNonCompliant: applied ? 0 : 2,
              skipped: { reviewed: 8, changedSince: 0, error: 0 },
              reportGenerated: true,
              pipelineRunning: false,
              missing: [
                { day: day.day, label: day.label, calls: 12, sameDay: true, totalUsd: 0.072 },
                { day: "2026-12-05", label: "5 de diciembre", calls: 180, sameDay: false, totalUsd: 1.08 },
              ],
              moreMissingDays: 0,
            }
          : null,
      };
    }),
  startPromptTest: (version, _model, day) =>
    wait(() => {
      const p = find(version);
      const d = day ? DEMO_DAYS.find((x) => x.day === day) : undefined;
      if (d) {
        if (p.meta.status === "draft" || p.meta.status === "test_failed") p.meta.status = "testing";
        dayRuns.set(version, { status: "running", startedAt: Date.now(), day: d });
        p.history.push({ at: iso(), actor: currentUser()?.name ?? "?", action: `Inició la prueba sobre el ${d.label} · ${d.calls} llamadas` });
        log("prompt_day_tested", `Prompt v${version}`, `${d.label} · ${d.calls} llamadas`);
        return;
      }
      if (p.meta.status === "draft" || p.meta.status === "test_failed") p.meta.status = "testing";
      p.run = { status: "running", startedAt: Date.now(), total: 100, metrics: null };
      p.history.push({ at: iso(), actor: currentUser()?.name ?? "?", action: "Inició la prueba (la versión queda inmutable)" });
      log("prompt_tested", `Prompt v${version}`, "100 llamadas");
    }),
  estimateCauseAnalysis: () => wait(() => ({ model: "claude-sonnet-5-5", criteria: [12], totalUsd: 4.2 })),
  startCauseAnalysis: () => wait(() => undefined),
  // La verificación caso a caso necesita los resultados guardados de una prueba real: en la demo no está.
  getSegmentCalls: () => Promise.reject(new ApiError("not_available")),
  getCaseComparison: () => Promise.reject(new ApiError("not_available")),
  saveVerification: () => Promise.reject(new ApiError("not_available")),
  deleteVerification: () => Promise.reject(new ApiError("not_available")),
  // Verificadores (13-rol-verificador): igual que la verificación, solo con datos reales.
  getVerificationHome: () => wait(() => ({ version: null })),
  getVerificationOverview: () => Promise.reject(new ApiError("not_available")),
  getVerificationProgress: () => Promise.reject(new ApiError("not_available")),
  previewAssign: () => Promise.reject(new ApiError("not_available")),
  assign: () => Promise.reject(new ApiError("not_available")),
  setAssignee: () => Promise.reject(new ApiError("not_available")),
  deleteAccount: () => Promise.reject(new ApiError("not_available")),
  setReviewed: () => Promise.reject(new ApiError("not_available")),
  getFullRun: () => Promise.reject(new ApiError("not_available")),
  startFullRun: () => Promise.reject(new ApiError("not_available")),
  stopPromptTest: (version) =>
    wait(() => {
      const p = find(version);
      const d = dayRuns.get(version);
      if (d?.status === "running") Object.assign(d, { status: "stopped", stoppedBy: currentUser()?.name, finishedAt: iso() });
      else if (p.run) Object.assign(p.run, { status: "stopped", stoppedBy: currentUser()?.name, finishedAt: iso() });
      if (p.meta.status === "testing") p.meta.status = "test_failed";
      log("prompt_test_stopped", `Prompt v${version}`);
    }),
  activatePromptVersion: (version, reason, opts) =>
    wait(() => {
      const p = find(version);
      const rollback = p.meta.status === "retired";
      const untested = opts?.withoutTest ?? false;
      if (untested && !["draft", "test_failed"].includes(p.meta.status))
        throw new ApiError("invalid_prompt", ["Solo se activa sin probar un borrador o una versión con error de prueba."]);
      if (!reason.trim())
        throw new ApiError("invalid_prompt", [untested ? "Escribe por qué la activas sin probar." : "Escribe la razón de la activación."]);
      const cur = active();
      if (cur !== p) {
        Object.assign(cur.meta, { status: "retired", retiredAt: iso() });
        cur.history.push({ at: iso(), actor: currentUser()?.name ?? "?", action: `Retirada al activar v${version}` });
      }
      Object.assign(p.meta, { status: "active", activatedAt: iso(), activatedBy: currentUser()?.name ?? null, activationReason: reason, retiredAt: null });
      if (untested) {
        p.meta.activatedWithoutTest = true;
        p.history.push({ at: iso(), actor: currentUser()?.name ?? "?", action: `Activó la versión sin probar · Motivo: ${reason.trim()}` });
      }
      state.changedInApp = true;
      log(untested ? "prompt_activated_untested" : rollback ? "prompt_rolled_back" : "prompt_activated", `Prompt v${version}`, reason);
      const d = dayRuns.get(version);
      if (opts?.applyDay && d?.status === "done" && !appliedDays.has(version)) {
        appliedDays.add(version);
        p.history.push({ at: iso(), actor: currentUser()?.name ?? "?", action: `Evaluó con v${version} ${d.day.calls - 8} llamadas del ${d.day.label} (prueba sin costo nuevo). No cambió 8.` });
        log("prompt_day_applied", `Prompt v${version}`, `${d.day.label} · ${d.day.calls - 8} llamadas`);
      }
    }),
  exportPromptVersion: (version) => wait(() => new Blob([find(version).content], { type: "text/plain" })),
  getActivePrompt: () => wait(() => ({ version: active().meta.version, since: active().meta.activatedAt, changedInApp: state.changedInApp })),
  getAdminStats: (f) =>
    wait((): AdminStats => {
      const matches = (!f?.model || f.model === "gemini-demo") && (!f?.prompt || f.prompt === "2.10");
      return {
        filters: {
          models: [{ id: "gemini-demo", label: "Gemini demo" }],
          promptVersions: ["2.10"],
          range: matches ? { from: "2026-10-15", to: "2026-10-21" } : null,
          lastRunAt: matches ? "2026-10-21T05:55:00" : null,
        },
        operation: {
          callsProcessed: matches ? 8420 : 0,
          minutesProcessed: matches ? 81_340 : 0,
          medianHoursToResult: null,
          batchesWithError: matches ? 2 : 0,
          humanQueue: 142,
          oldestQueueHours: 3,
          reviewedPerDay: 181,
          daily: matches ? [1180, 1240, 1205, 1190, 1260, 1170, 1175].map((calls, i) => ({ date: `2026-10-${String(15 + i).padStart(2, "0")}`, calls })) : [],
          dailyBucket: "day",
          failedBatches: matches ? [{ batchId: "v2.10 automático", at: "2026-10-20T05:55:00", stage: "modelo", calls: 1 }] : [],
        },
        cost: matches
          ? [{ model: "gemini-demo", promptVersion: "2.10", calls: 6200, totalUsd: 25.4, perCallUsd: 0.0041, tokensIn: null, tokensOut: null, latencyMsAvg: 1750, latencyMsP95: 3280 }]
          : [],
      };
    }),
  getAiQuality: () => wait(() => mockAiQuality),
  getQualityGrid: () => Promise.reject(new ApiError("not_available")),
  listActivity: () => wait(() => state.activity),
  getProcessingStatus: () =>
    wait((): ProcessingStatus => {
      const { run, elapsed } = simulatedPass();
      const [latest] = mockRuns();
      return {
        state: run ? "running" : "idle",
        stage: run?.stage ?? null,
        lastHeartbeatAt: iso(new Date(Date.now() - (elapsed % 30_000))),
        nextRunAt: iso(new Date(Date.now() - elapsed + LOOP_MS)),
        loopSeconds: LOOP_MS / 1000,
        currentRun: run,
        lastRun: run ? mockRuns()[1] : latest,
        otherTasks: { catalogUploadsQueued: 0, promptEvaluation: run ? { version: "2.11", processed: 40, n: 120 } : null },
      };
    }, 120),
  listPipelineRuns: (limit = 20) => wait(() => mockRuns().slice(0, limit), 120),
  listAsrFailures: () => wait(() => MOCK_FAILURES, 120),
};
