"use client";

import { Bot, ChevronLeft, Cloud, Info, PanelRight, StickyNote } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { AudioPlayer } from "@/components/call/audio-player";
import { useAudio } from "@/components/call/use-audio";
import { EscalateDialog, OverrideDialog, ReopenDialog } from "@/components/call/call-dialogs";
import { ModelPanel } from "@/components/call/model-panel";
import { NoteEditor, NoteList } from "@/components/call/notes";
import { CUSTOMER_CRITERIA, ProductSheetColumn, ProductSheetContent } from "@/components/call/product-sheet";
import { RubricChecklist } from "@/components/call/rubric-checklist";
import { Transcript } from "@/components/call/transcript";
import {
  type AddedFinding,
  type DetailMode,
  type ItemWork,
  actionableOrder,
  buildReviewItems,
  currentFindings,
  evidenceList,
  finalVerdictOf,
  findingFor,
  pendingUncertain,
} from "@/components/call/work";
import { useNavCounts } from "@/components/shell/nav-counts";
import { CallVerdictBadge, OutcomeBadge, StatusBadge } from "@/components/ui/badges";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/dialog";
import { ErrorState, LoadingState } from "@/components/ui/states";
import { api, isRealMode } from "@/lib/api";
import { cn } from "@/lib/cn";
import { isAdminRole } from "@/lib/api/types";
import { ApiError } from "@/lib/api/admin-types";
import type { CallVerdict, CaseDetail, CurrentResult, Note, Rubric, Verdict } from "@/lib/api/types";
import { durationText, shortDate } from "@/lib/format";
import { usePreferences } from "@/lib/preferences";
import { SHORTCUTS_ENABLED } from "@/lib/shortcuts";
import { criterionParam, loadRubric } from "@/lib/rubric";
import { useSession } from "@/lib/session";
import { AnalysisBanner } from "@/components/admin/quality-banner";
import { RenunciationReasonsButton } from "@/components/call/renunciation-reasons";
import { TypificationLine } from "@/components/call/typification";
import { QualityObservation } from "@/components/call/quality-observation";
import { dayParam } from "@/components/day-filter";
import { useAsync } from "@/lib/use-async";
import { caseStatusLabel } from "@/lib/verdicts";

const BACK: Record<string, [string, string]> = {
  queue: ["/queue", "Cola"],
  reviews: ["/reviews", "Evaluaciones"],
  alerts: ["/alerts", "Alertas"],
  "my-reviews": ["/my-reviews", "Mis evaluaciones"],
  agents: ["/agents", "Ejecutivos"],
  discrepancies: ["/discrepancies", "Discrepancias"],
};

const nowMs = () => Date.now();
const secondsSince = (start: number) => Math.round((Date.now() - start) / 1000);

function scrollToItem(criterionId: number) {
  requestAnimationFrame(() => {
    const el = document.getElementById(`item-${criterionId}`);
    const col = el?.closest(".col");
    if (el && col) col.scrollTop += el.getBoundingClientRect().top - col.getBoundingClientRect().top - 56;
    const rel = document.querySelector<HTMLElement>("[data-relevant]");
    const col2 = rel?.closest(".col");
    if (rel && col2) col2.scrollTop += rel.getBoundingClientRect().top - col2.getBoundingClientRect().top - 90;
  });
}

export function CallDetail({ id }: { id: string }) {
  const params = useSearchParams();
  const loaded = useAsync(async () => {
    const [rubric, data] = await Promise.all([loadRubric(), api.getCase(id)]);
    // El Supervisor 2 parte del resultado vigente, el mismo de la lista, y no del de Qubyt.
    if (data.current) data.findings = currentFindings(rubric, data.findings, data.current);
    return { rubric, data };
  }, [id]);

  if (loaded.status === "error") return <ErrorState what="el caso" onRetry={() => void loaded.reload()} />;
  if (!loaded.data || loaded.status === "loading") return <LoadingState />;
  return (
    <CallWorkspace
      key={id}
      rubric={loaded.data.rubric}
      data={loaded.data.data}
      from={params.get("from") ?? undefined}
      day={dayParam(params.get("date"))}
      dailyBack={params.get("back")?.startsWith("/daily-calls") ? params.get("back")! : undefined}
      queueCriterion={params.get("from") === "queue" ? criterionParam(params.get("criterion")) : undefined}
      startAtMs={params.get("t") ? Number(params.get("t")) : undefined}
      qualitySeries={params.get("serie")}
      analysisPattern={params.get("pattern")}
      analysisMotive={params.get("motivo") ? Number(params.get("motivo")) : null}
      service={
        params.get("from") === "analysis"
          ? {
              criterion: params.get("criterion") ? Number(params.get("criterion")) : null,
              source: params.get("source"),
              reference: params.get("ref"),
              // Solo rutas de la sección: «Volver» nunca lleva fuera de la app.
              back: params.get("back")?.startsWith("/analysis") ? params.get("back")! : "/analysis",
            }
          : null
      }
    />
  );
}

function CallWorkspace({
  rubric,
  data,
  from,
  day,
  dailyBack,
  queueCriterion,
  startAtMs,
  qualitySeries,
  analysisPattern,
  analysisMotive,
  service,
}: {
  rubric: Rubric;
  data: CaseDetail;
  from?: string;
  /** Filtro por día de la bandeja de origen: la siguiente llamada y «Volver» lo conservan. */
  day?: string;
  /** Supervisor 2: la lista del día de la que viene, con sus filtros. */
  dailyBack?: string;
  /** Filtro por criterio de la Cola: se conserva igual que el día. */
  queueCriterion?: number;
  startAtMs?: number;
  /** Abierta desde «Calidad de la IA» (Cambio 15): la corrida que se estaba mirando. */
  qualitySeries?: string | null;
  /** Abierta desde un patrón del «Análisis de discrepancias» (Cambio 16, D-65): el patrón y su criterio. */
  analysisPattern?: string | null;
  analysisMotive?: number | null;
  /** Abierta desde «Calidad del servicio» (docs/ux/vistas-supervisor, F-6): criterio, fuente y la cifra de origen. */
  service?: { criterion: number | null; source: string | null; back: string; reference: string | null } | null;
}) {
  const router = useRouter();
  const { user } = useSession();
  const { prefs } = usePreferences();
  const { refresh } = useNavCounts();
  const role = user!.role;

  const mode: DetailMode = useMemo(() => {
    if (isAdminRole(role)) return "readonly";
    if (role === "qubico_verifier") return "evaluator"; // en cualquier estado, sin tomar la llamada
    if (role === "supervisor") return data.status === "awaiting_approval" ? "supervisor" : "readonly";
    const lockedByOther = data.lockedBy && data.lockedBy.id !== user!.id;
    if (lockedByOther) return "readonly";
    if (["pending", "in_review", "reopened"].includes(data.status)) return "evaluator";
    if (data.status === "awaiting_approval" && data.review?.evaluatorId === user!.id) return "evaluator";
    return "readonly";
  }, [role, data, user]);

  const order = useMemo(() => actionableOrder(rubric, data.findings), [rubric, data.findings]);

  // ---- Estado de la revisión ----
  const [work, setWork] = useState<Record<number, ItemWork>>(() => {
    // Si el evaluador edita una revisión ya enviada, se precarga lo que decidió.
    if (mode !== "evaluator" || !data.review || data.current) return {};
    return Object.fromEntries(
      data.review.items
        .filter((i) => i.action === "confirmed" || i.action === "corrected")
        .map((i) => [
          i.criterionId,
          i.action === "confirmed"
            ? { choice: "confirm", done: true }
            : { choice: i.verdict === "non_compliant" ? "non_compliant" : "compliant", done: true, correctionReason: i.correctionReason, comment: i.comment },
        ]),
    ) as Record<number, ItemWork>;
  });
  const [added, setAdded] = useState<AddedFinding[]>([]);
  const [badTurns, setBadTurns] = useState<number[]>((data.current ?? data.review)?.badTranscriptTurns ?? []);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const startedAt = useRef(0);
  useEffect(() => {
    startedAt.current = nowMs();
  }, []);

  // ---- Foco y audio: el caso abre en el primer hallazgo que pide acción, 4–5 s antes de la cita ----
  // Desde un patrón del análisis de discrepancias, el checklist abre en su criterio (D-65).
  const fromAnalysis = isAdminRole(role) && !!analysisPattern;
  const firstFocus =
    (fromAnalysis && analysisMotive != null ? analysisMotive : null) ?? service?.criterion ?? order[0] ?? null;
  const [focusId, setFocusId] = useState<number | null>(firstFocus);
  const firstEvidence = firstFocus != null ? findingFor(data.findings, firstFocus).evidence : null;
  const [currentMs, setCurrentMs] = useState(startAtMs ?? Math.max(0, (firstEvidence?.startMs ?? 0) - 5000));
  const [playing, setPlaying] = useState(false);
  const [rate, setRate] = useState(prefs.playbackRate);
  const [onlyActionable, setOnlyActionable] = useState(true);
  const [sheetOpen, setSheetOpen] = useState(true);
  const [sheetDrawer, setSheetDrawer] = useState(false);
  const [dialog, setDialog] = useState<null | "escalate" | "reopen" | "override">(null);
  const [modelOpen, setModelOpen] = useState(false);
  // Notas por caso y por criterio (Cambio 09 §3.3): se pueden dejar en cualquier modo.
  const [notes, setNotes] = useState<Note[]>(data.notes);
  const [noteOpenFor, setNoteOpenFor] = useState<number | null>(null);
  const [caseNoteOpen, setCaseNoteOpen] = useState(false);
  // El supervisor y el admin ven el panel del modelo y los datos del cliente (D-24, Cambio 12).
  const seesClient = role === "supervisor" || isAdminRole(role);
  const canSeeModel = seesClient || user!.permissions.includes("view_model_io");
  const run = data.modelRuns[0];
  const [saving, setSaving] = useState(false);

  // Supervisor: modo edición de la decisión (C-08)
  const [editing, setEditing] = useState(false);
  const evaluatorVerdicts = useMemo(
    () => Object.fromEntries((data.review?.items ?? []).map((i) => [i.criterionId, i.verdict === "non_compliant" ? "non_compliant" : "compliant"])) as Record<number, "compliant" | "non_compliant">,
    [data.review],
  );
  const [supEdit, setSupEdit] = useState<Record<number, "compliant" | "non_compliant">>(evaluatorVerdicts);

  // Audio real desde S3 (modo http) o reloj simulado (demo sin archivo de audio).
  const { unavailable: audioUnavailable } = useAudio({
    src: data.audioUrl,
    simulate: !isRealMode,
    durationMs: data.durationMs,
    playing,
    rate,
    currentMs,
    setCurrentMs,
    setPlaying,
  });

  const touch = () => setSavedAt(Date.now());

  const editNote = async (noteId: string, text: string) => {
    const updated = await api.editNote(noteId, text);
    setNotes((list) => list.map((n) => (n.id === noteId ? updated : n)));
    toast("Nota actualizada.");
  };

  // Cita en foco dentro del hallazgo (un criterio puede traer varias, ej. cada objeción del criterio 3).
  const [evidenceIdx, setEvidenceIdx] = useState(0);
  const focusItem = useCallback(
    (criterionId: number | null | undefined, evidenceIndex = 0) => {
      if (criterionId == null) return;
      setFocusId(criterionId);
      setEvidenceIdx(evidenceIndex);
      const ev = evidenceList(findingFor(data.findings, criterionId))[evidenceIndex];
      if (ev) setCurrentMs(Math.max(0, ev.startMs - 4000));
      scrollToItem(criterionId);
    },
    [data.findings],
  );

  // Al abrir el caso, las columnas se desplazan al hallazgo en foco y a la sección relevante de la ficha.
  useEffect(() => {
    if (firstFocus != null) scrollToItem(firstFocus);
  }, [firstFocus]);

  // ---- Derivados ----
  const pending = mode === "evaluator" ? pendingUncertain(data.findings, work) : 0;
  const resultVerdict: CallVerdict = useMemo(() => {
    const all = rubric.blocks.flatMap((b) => b.criterionIds).map((cid) => finalVerdictOf(findingFor(data.findings, cid), work[cid], added));
    if (all.includes("non_compliant")) return "non_compliant";
    if (pending) return "uncertain";
    return "compliant";
  }, [rubric, data.findings, work, added, pending]);

  const relevantSection =
    focusId == null ? undefined : CUSTOMER_CRITERIA.has(focusId) ? "customer" : rubric.criteria[focusId]?.productSheetSection;
  const focusEvidence = focusId != null ? (evidenceList(findingFor(data.findings, focusId))[evidenceIdx] ?? null) : null;
  const markers = data.findings.filter((f) => f.verdict !== "compliant" && f.verdict !== "not_applicable");
  const fromQuality = isAdminRole(role) && !!qualitySeries;
  const back = data.current
    ? ([dailyBack ?? `/daily-calls/${data.callDate}`, `Llamadas del ${shortDate(data.callDate)}`] as const)
    : service
    ? ([service.back, "Calidad del servicio"] as const)
    : fromQuality
    ? (["/admin/stats?tab=quality", "Calidad de la IA"] as const)
    : fromAnalysis
      ? ([`/admin/discrepancies/patterns/${encodeURIComponent(analysisPattern!)}`, "el patrón"] as const)
      : (BACK[from ?? ""] ?? (isAdminRole(role) ? BACK.discrepancies : role === "supervisor" ? BACK.reviews : BACK.queue));

  // Filtros de la bandeja de origen que se conservan al volver y al pasar a la siguiente llamada.
  const keptParams = new URLSearchParams();
  if (day) keptParams.set("date", day);
  if (queueCriterion) keptParams.set("criterion", String(queueCriterion));
  const kept = keptParams.toString();

  // ---- Acciones del evaluador ----
  const goNext = async (message: string) => {
    const queue = `/queue${kept ? `?${kept}` : ""}`;
    try {
      const next = await api.takeNextCase({ callDate: day, criterionId: queueCriterion });
      refresh();
      if (next) {
        toast(`${message} Abriendo el siguiente.`);
        router.push(`/calls/${next}?from=queue${kept ? `&${kept}` : ""}`);
      } else {
        toast(message);
        router.push(queue);
      }
    } catch {
      toast(message);
      router.push(queue);
    }
  };

  const save = async () => {
    if (pending || saving || mode !== "evaluator") return;
    setSaving(true);
    try {
      if (data.current) {
        await api.saveSupervisorReview(data.id, {
          items: buildReviewItems(rubric, data.findings, work, added),
          badTranscriptTurns: badTurns,
          reviewSeconds: secondsSince(startedAt.current),
          seenDecisionAt: data.current.decidedAt,
        });
        toast("Evaluación guardada.");
        router.push(back[0]);
        return;
      }
      await api.submitReview(data.id, {
        items: buildReviewItems(rubric, data.findings, work, added),
        badTranscriptTurns: badTurns,
        reviewSeconds: secondsSince(startedAt.current),
      });
      await goNext("Caso enviado a aprobación.");
    } catch (e) {
      if (e instanceof ApiError && e.message === "newer_decision") {
        toast(`${e.errors[0] || "Otra persona"} acaba de evaluar esta llamada. Recárgala para ver su decisión antes de guardar.`, {
          action: { label: "Recargar", onClick: () => window.location.reload() },
        });
        return;
      }
      if (e instanceof ApiError && e.message === "supervisor_evaluated") {
        toast("El supervisor ya evaluó esta llamada. Tu evaluación no se guardó.");
        refresh();
        router.push(day ? `/queue?date=${day}` : "/queue");
        return;
      }
      toast(`No pudimos guardar ${data.current ? "la evaluación" : "el caso"}. Tus cambios siguen aquí.`, { action: { label: "Reintentar", onClick: () => void save() } });
    } finally {
      setSaving(false);
    }
  };

  const choose = (criterionId: number, choice: ItemWork["choice"]) => {
    setFocusId(criterionId);
    setWork((w) => ({ ...w, [criterionId]: { choice, done: choice === "confirm" } }));
    touch();
  };

  // ---- Acciones del supervisor ----
  const approveAndNext = async () => {
    try {
      await api.approveReviews([data.id], { batch: false });
      const rest = (await api.listPendingApprovals()).filter((a) => a.flags.length > 0 && a.caseId !== data.id);
      refresh();
      if (rest[0]) {
        toast("Evaluación aprobada. Abriendo la siguiente con señales.");
        router.push(`/calls/${rest[0].caseId}?from=reviews`);
      } else {
        toast("Evaluación aprobada.");
        router.push("/reviews");
      }
    } catch {
      toast("No pudimos aprobar la evaluación. Intenta de nuevo.");
    }
  };

  // ---- Atajos (05 §2): desactivados en todas las vistas (22, AE10; lib/shortcuts) ----
  const stateRef = useRef({ focusId, order, work, data, mode, pending, editing, dialog, sheetDrawer, modelOpen, noteOpenFor });
  useEffect(() => {
    stateRef.current = { focusId, order, work, data, mode, pending, editing, dialog, sheetDrawer, modelOpen, noteOpenFor };
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!SHORTCUTS_ENABLED) return;
      const s = stateRef.current;
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase() ?? "";
      if (["input", "textarea", "select"].includes(tag)) return;
      if (s.dialog || s.sheetDrawer || s.modelOpen || s.noteOpenFor != null || document.querySelector("[role=dialog]")) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const single = prefs.singleKeyShortcuts;
      const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;

      if (s.mode === "supervisor" && key === "a" && single && !s.editing) {
        e.preventDefault();
        void approveAndNext();
        return;
      }
      const i = s.focusId != null ? s.order.indexOf(s.focusId) : -1;
      if ((key === "j" && single) || key === "ArrowDown") {
        if (!s.order.length) return;
        e.preventDefault();
        focusItem(s.order[Math.min(s.order.length - 1, i + 1)]);
      } else if ((key === "k" && single) || key === "ArrowUp") {
        if (!s.order.length) return;
        e.preventDefault();
        focusItem(s.order[Math.max(0, i - 1)]);
      } else if (key === " " && single) {
        e.preventDefault();
        setPlaying((p) => !p);
      } else if (key === "ArrowLeft") {
        setCurrentMs((ms) => Math.max(0, ms - 5000));
      } else if (key === "ArrowRight") {
        setCurrentMs((ms) => Math.min(s.data.durationMs, ms + 5000));
      } else if (s.mode === "evaluator" && key === "c" && single && s.focusId != null) {
        if (findingFor(s.data.findings, s.focusId).verdict !== "uncertain") choose(s.focusId, "confirm");
      } else if (s.mode === "evaluator" && key === "x" && single && s.focusId != null) {
        // C-03: lleva el foco al control de veredicto sin preseleccionar.
        document.querySelector<HTMLButtonElement>(`#seg-${s.focusId} button:not([data-choice="confirm"])`)?.focus();
      } else if (key === "n" && single && s.focusId != null) {
        e.preventDefault();
        setNoteOpenFor(s.focusId);
      } else if (s.mode === "evaluator" && key === "e" && single) {
        setDialog("escalate");
      } else if (s.mode === "evaluator" && key === "Enter" && e.target === document.body && !s.pending) {
        void save();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // Las acciones leen el estado actual desde stateRef.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefs.singleKeyShortcuts, focusItem]);

  // ---- Render ----
  const statusText = caseStatusLabel(data.status, role, {
    lockedByMe: data.lockedBy?.id === user!.id,
    lockedByName: data.lockedBy?.name ?? data.review?.evaluatorName,
  });

  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        {/* Desde Calidad de la IA se vuelve con el historial: así se conservan corridas, filtros y scroll (§7.1). */}
        <Button variant="ghost" onClick={() => ((fromQuality || fromAnalysis) && window.history.length > 1 ? router.back() : router.push(kept && (from === "queue" || from === "my-reviews") ? `${back[0]}?${kept}` : back[0]))}>
          <ChevronLeft size={14} aria-hidden />
          {fromAnalysis ? "Volver al patrón" : `Volver a ${back[1]}`}
        </Button>
        <h1 className="m-0 text-lg font-semibold leading-6 tabular">Llamada {data.callId}</h1>
        <span className="text-[13px] text-muted-foreground">
          {shortDate(data.callDate)} · Ejecutivo {data.agent.name} · {data.products.join(", ")}
        </span>
        <TypificationLine t={data.typification} className="text-[13px]" />
        <RenunciationReasonsButton
          criterionId={18}
          variant="text"
          call={{
            typification: data.typification,
            verdict: findingFor(data.findings, 18).verdict,
            suggestedReasons: findingFor(data.findings, 18).suggestedReasons,
          }}
        />
        {data.current ? (
          <>
            <span className="text-[13px] text-muted-foreground">Qubyt</span>
            <OutcomeBadge verdict={outcomeOf(Object.values(data.current.qubyt))} />
            {data.review && (
              <>
                <span className="text-[13px] text-muted-foreground">Evaluador {data.review.evaluatorName}</span>
                <OutcomeBadge verdict={outcomeOf([data.review.finalVerdict])} />
              </>
            )}
          </>
        ) : (
          <>
            <span className="text-[13px] text-muted-foreground">Decisión del motor</span>
            <CallVerdictBadge verdict={data.engineVerdict} />
            <StatusBadge tone={mode === "supervisor" ? "blue" : "neutral"} locked={mode === "readonly" && data.status === "in_review"}>
              {mode === "supervisor" && data.review ? `Por aprobar · ${data.review.evaluatorName}` : statusText}
            </StatusBadge>
          </>
        )}
        <Button variant="ghost" className="ml-auto xl:hidden" onClick={() => setSheetDrawer(true)}>
          <PanelRight size={14} aria-hidden />
          Ficha del seguro
        </Button>
        {canSeeModel && run && (
          <Button variant="ghost" className="xl:ml-auto" onClick={() => setModelOpen(true)}>
            <Bot size={14} aria-hidden />
            Modelo {run.model} · Prompt v{run.promptVersion}
          </Button>
        )}
      </div>

      {fromAnalysis && <AnalysisBanner caseId={data.id} patternId={analysisPattern!} />}
      {service && (
        <ServiceBanner
          service={service}
          aiFails={service.criterion != null && findingFor(data.findings, service.criterion).verdict === "non_compliant"}
          onBack={() => router.push(service.back)}
        />
      )}

      {/* Observación de calidad (Cambio 23): veredicto, observación y comentario de la planilla, solo para el
          supervisor y el admin (D-24). Arriba del aviso de los hallazgos de Qubyt. */}
      {seesClient && (
        <QualityObservation
          verdict={data.externalQualityVerdict}
          observation={data.externalQualityObservation}
          comment={data.externalComment}
          durationMs={audioUnavailable ? null : data.durationMs}
          onSeek={setCurrentMs}
        />
      )}

      {data.current ? (
        <SupervisorNotice current={data.current} lockedBy={data.lockedBy?.name} />
      ) : (
        <div className="banner my-2.5" role="note">
          <Info size={14} aria-hidden />
          <span>Hallazgos generados por Qubyt, pendientes de evaluación humana. No constituyen una sanción.</span>
        </div>
      )}

      {isAdminRole(role) && (
        <div className="banner mb-2.5" role="status">
          <span>Estás viendo esta llamada en solo lectura.</span>
        </div>
      )}

      {mode === "readonly" && role === "evaluator" && data.lockedBy && data.lockedBy.id !== user!.id && (
        <div className="banner mb-2.5" role="status" style={{ borderLeftColor: "var(--amber-600)" }}>
          <span>
            <b>Lo está evaluando {data.lockedBy.name}.</b> Lo ves en solo lectura.
          </span>
        </div>
      )}

      <AudioPlayer
        durationMs={data.durationMs}
        currentMs={currentMs}
        playing={playing}
        rate={rate}
        markers={markers}
        focusId={focusId}
        unavailable={audioUnavailable}
        canEscalate={!data.current}
        onTogglePlay={() => setPlaying((p) => !p)}
        onSeek={setCurrentMs}
        onRate={setRate}
        onMarker={(cid) => focusItem(cid)}
      />

      {/* Bajo 1280 px la ficha pasa a un panel lateral (05 §1.1). */}
      <div
        className={cn(
          "grid grid-cols-[4fr_3.5fr] items-start gap-3",
          sheetOpen ? "xl:grid-cols-[4fr_3.5fr_2.5fr]" : "xl:grid-cols-[4fr_3.5fr_44px]",
        )}
      >
        <Transcript
          turns={data.transcript}
          currentMs={currentMs}
          evidence={focusEvidence}
          badTurns={badTurns}
          readOnly={mode !== "evaluator"}
          onSeek={setCurrentMs}
          onMarkBad={(idx) => {
            setBadTurns((b) => (b.includes(idx) ? b : [...b, idx]));
            touch();
          }}
        />
        <RubricChecklist
          typification={data.typification}
          rubric={rubric}
          findings={data.findings}
          mode={mode}
          work={work}
          added={added}
          focusId={focusId}
          currentMs={currentMs}
          onlyActionable={onlyActionable}
          evaluatorItems={mode !== "evaluator" ? data.review?.items : undefined}
          externalItemVerdicts={seesClient ? data.externalItemVerdicts : null}
          notes={notes}
          currentUserId={user!.id}
          noteOpenFor={noteOpenFor}
          onNoteOpen={(cid) => {
            setNoteOpenFor(cid);
            if (cid != null) setFocusId(cid);
          }}
          onAddNote={async (cid, text) => {
            const n = await api.addNote(data.id, { scope: "finding", criterionId: cid, text });
            setNotes((list) => [...list, n]);
            toast("Nota guardada.");
          }}
          onEditNote={editNote}
          editing={editing}
          supervisorEdit={supEdit}
          onSupervisorEdit={(cid, v) => setSupEdit((s) => ({ ...s, [cid]: v }))}
          onOnlyActionable={setOnlyActionable}
          onFocus={focusItem}
          onChoose={choose}
          onCorrection={(cid, reason, comment) => {
            setWork((w) => ({ ...w, [cid]: { ...w[cid], done: true, correctionReason: reason, comment } }));
            touch();
          }}
          onCancelCorrection={(cid) =>
            setWork((w) => {
              const next = { ...w };
              delete next[cid];
              return next;
            })
          }
          onUndo={(cid) => {
            setWork((w) => {
              const next = { ...w };
              delete next[cid];
              return next;
            });
            touch();
          }}
          onAdd={(a) => {
            setAdded((list) => [...list.filter((x) => x.criterionId !== a.criterionId), a]);
            setFocusId(a.criterionId);
            touch();
            toast(`Hallazgo agregado en el minuto ${String(Math.floor(a.atMs / 60000)).padStart(2, "0")}:${String(Math.floor((a.atMs % 60000) / 1000)).padStart(2, "0")}.`);
          }}
        />
        <div className="hidden xl:block">
          {sheetOpen ? (
            <ProductSheetColumn sheets={data.productSheets} customer={data.customer} relevant={relevantSection} criterionId={focusId} onCollapse={() => setSheetOpen(false)} />
          ) : (
            <button
              type="button"
              className="col btn w-full justify-center [writing-mode:vertical-rl]"
              onClick={() => setSheetOpen(true)}
            >
              Ficha del seguro
            </button>
          )}
        </div>
      </div>

      <section className="card mt-3" aria-label="Notas del caso">
        <div className="flex items-center gap-2">
          <StickyNote size={16} aria-hidden />
          <b>Notas del caso</b>
          {!caseNoteOpen && (
            <Button variant="ghost" size="sm" className="ml-auto" onClick={() => setCaseNoteOpen(true)}>
              Agregar nota
            </Button>
          )}
        </div>
        {notes.filter((n) => n.scope === "case").length === 0 && !caseNoteOpen && <p className="help mb-0 mt-1">Aún no hay notas en este caso.</p>}
        <NoteList notes={notes.filter((n) => n.scope === "case")} currentUserId={user!.id} onEdit={editNote} />
        {caseNoteOpen && (
          <NoteEditor
            onCancel={() => setCaseNoteOpen(false)}
            onSave={async (text) => {
              const n = await api.addNote(data.id, { scope: "case", criterionId: null, text });
              setNotes((list) => [...list, n]);
              setCaseNoteOpen(false);
              toast("Nota guardada.");
            }}
          />
        )}
      </section>

      {/* Barra de acciones fija abajo */}
      {mode === "evaluator" && (
        <div className="sticky bottom-3 z-[6] mt-3 flex items-center gap-3 rounded-lg border border-border bg-card px-3 py-2.5 shadow-md">
          <span className="flex flex-1 flex-wrap items-center gap-2.5" aria-live="polite">
            Veredicto resultante{" "}
            {data.current && resultVerdict !== "uncertain" ? <OutcomeBadge verdict={resultVerdict} /> : <CallVerdictBadge verdict={resultVerdict} />}
            <span className="help">
              {pending ? `Te ${pending === 1 ? "queda 1 hallazgo dudoso" : `quedan ${pending} hallazgos dudosos`} por resolver.` : "Todo listo para guardar."}
            </span>
            {savedAt && !data.current && (
              <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                <Cloud size={14} aria-hidden />
                Guardado · hace un momento
              </span>
            )}
          </span>
          {!data.current && (
            <Button onClick={() => setDialog("escalate")} shortcut="E">
              Escalar
            </Button>
          )}
          <Button variant="primary" onClick={() => void save()} disabled={!!pending} aria-disabled={!!pending} loading={saving} shortcut="↵">
            {data.current ? "Guardar evaluación" : "Guardar y siguiente"}
          </Button>
        </div>
      )}

      {mode === "supervisor" && data.review && (
        <div className="sticky bottom-3 z-[6] mt-3 flex items-center gap-3 rounded-lg border border-border bg-card px-3 py-2.5 shadow-md">
          <span className="flex flex-1 flex-wrap items-center gap-2.5">
            Evaluación de {data.review.evaluatorName} · {durationText(data.review.reviewSeconds)} · Veredicto del evaluador <CallVerdictBadge verdict={data.review.finalVerdict} />
            {editing && <StatusBadge tone="ink">Editando la decisión</StatusBadge>}
          </span>
          {editing ? (
            <>
              <Button
                onClick={() => {
                  setEditing(false);
                  setSupEdit(evaluatorVerdicts);
                }}
              >
                Cancelar
              </Button>
              <Button variant="primary" onClick={() => setDialog("override")}>
                Guardar cambio
              </Button>
            </>
          ) : (
            <>
              <Button onClick={() => setDialog("reopen")}>Reabrir</Button>
              {!isRealMode && <Button onClick={() => setEditing(true)}>Cambiar decisión</Button>}
              <Button variant="primary" onClick={() => void approveAndNext()} shortcut="A">
                Aprobar y siguiente
              </Button>
            </>
          )}
        </div>
      )}

      <Sheet open={sheetDrawer} onOpenChange={setSheetDrawer} title="Ficha del seguro">
        <ProductSheetContent sheets={data.productSheets} customer={data.customer} relevant={relevantSection} criterionId={focusId} />
      </Sheet>
      {canSeeModel && run && (
        <ModelPanel
          open={modelOpen}
          onOpenChange={setModelOpen}
          run={run}
          rubricId={data.rubricId}
          onCriterion={(cid) => {
            setOnlyActionable(false);
            focusItem(cid);
          }}
        />
      )}
      <EscalateDialog
        open={dialog === "escalate"}
        onOpenChange={(o) => setDialog(o ? "escalate" : null)}
        criterionId={focusId}
        atMs={currentMs}
        onConfirm={async (reason, comment) => {
          await api.escalateCase(data.id, { reason, comment, criterionId: focusId, atMs: Math.round(currentMs) });
          setDialog(null);
          await goNext("Caso escalado.");
        }}
      />
      {data.review && !data.current && (
        <ReopenDialog
          open={dialog === "reopen"}
          onOpenChange={(o) => setDialog(o ? "reopen" : null)}
          reviewerId={data.review.evaluatorId}
          onConfirm={async (evaluatorId, comment) => {
            await api.reopenCase(data.id, { evaluatorId, comment });
            setDialog(null);
            refresh();
            toast("Caso reabierto. Le avisamos al evaluador.");
            router.push("/reviews");
          }}
        />
      )}
      <OverrideDialog
        open={dialog === "override"}
        onOpenChange={(o) => setDialog(o ? "override" : null)}
        onConfirm={async (reason, comment) => {
          await api.overrideReview(data.id, {
            items: Object.entries(supEdit).map(([cid, verdict]) => ({ criterionId: Number(cid), verdict })),
            reason,
            comment,
          });
          setDialog(null);
          refresh();
          toast("Decisión cambiada. Se conserva la del evaluador.");
          router.push("/reviews");
        }}
      />
    </>
  );
}

/** Aprobada o Rechazada como en el reporte: lo dudoso aprueba. Sin criterios, sin resultado. */
const outcomeOf = (verdicts: Verdict[]) =>
  verdicts.length === 0 ? null : verdicts.includes("non_compliant") ? "non_compliant" : "compliant";

/** De quién es lo que ve el Supervisor 2 y qué pasa si guarda (docs/ux/llamadas-diarias §5). */
function SupervisorNotice({ current, lockedBy }: { current: CurrentResult; lockedBy?: string }) {
  const warning = lockedBy
    ? `${lockedBy} está evaluando esta llamada. Si guardas antes, vale tu decisión.`
    : current.verdict === null
      ? "Qubyt no pudo evaluar esta llamada. Escúchala antes de guardar."
      : null;
  return (
    <div className={cn("banner my-2.5", warning && "banner-warn")} role="note">
      <Info size={14} aria-hidden />
      <span>
        {warning ??
          (current.evaluated && current.decidedAt
            ? `Evaluada por ${current.evaluatedBy} el ${shortDate(current.decidedAt)}. Si guardas cambios, vale tu decisión.`
            : "Hallazgos de Qubyt. Todavía no la evalúa una persona.")}
      </span>
    </div>
  );
}

const SERVICE_SOURCE: Record<string, string> = {
  ai: "No cumple según la IA",
  sheet: "No cumple según el evaluador",
  mismatch: "La IA y el evaluador no coinciden",
};

/** Banner de origen desde Calidad del servicio (C-08), con el aviso cuando la IA no encontró evidencia. */
function ServiceBanner({
  service,
  aiFails,
  onBack,
}: {
  service: { criterion: number | null; source: string | null; back: string; reference: string | null };
  aiFails: boolean;
  onBack: () => void;
}) {
  return (
    <div className="mt-2 grid gap-2">
      <div className="banner" role="note">
        <span>
          Vienes de Calidad del servicio
          {service.criterion != null && <> · <b>Criterio {service.criterion}</b></>}
          {service.source && SERVICE_SOURCE[service.source] ? ` · ${SERVICE_SOURCE[service.source]}` : ""}.
        </span>
        <Button size="sm" variant="ghost" onClick={onBack}>
          Volver
        </Button>
      </div>
      {service.criterion != null && !aiFails && (
        <div className="banner" role="note" style={{ background: "var(--amber-100)", borderLeftColor: "var(--amber-600)" }}>
          El evaluador marcó este criterio; la IA no encontró evidencia en la transcripción.
          {service.reference && (
            <span className="help">{service.reference === "evaluator" ? "(evaluación en la app)" : "(de la planilla)"}</span>
          )}
        </div>
      )}
    </div>
  );
}
