"use client";

/**
 * Prueba de una versión sobre un día de llamadas y activación que deja el día evaluado con ella
 * (docs/ux/admin-prompt-metrics/26-prueba-sobre-un-dia-especificacion.md §4-§5).
 */
import { AlertTriangle } from "lucide-react";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { CallVerdictBadge } from "@/components/ui/badges";
import { Dialog } from "@/components/ui/dialog";
import { MetricHelp } from "@/components/ui/metric-help";
import { Pager } from "@/components/ui/pager";
import { AsyncView } from "@/components/ui/states";
import { api } from "@/lib/api";
import type { DayCallChange, DayEvaluation, PromptVersionDetail } from "@/lib/api/admin-types";
import { ApiError } from "@/lib/api/admin-types";
import type { CallVerdict } from "@/lib/api/types";
import { cn } from "@/lib/cn";
import { pct, shortDateTime } from "@/lib/format";
import { useRubric } from "@/lib/rubric";
import { useAsync } from "@/lib/use-async";

export type TestMode = "reference" | "day";
const usd = (n: number, d = 4) => `${n.toFixed(d).replace(".", ",")} USD`;
const VERDICT_LABEL: Record<string, string> = { compliant: "Cumple", non_compliant: "No cumple", uncertain: "Dudosa" };
const verdictBadge = (v: string) =>
  v in VERDICT_LABEL ? <CallVerdictBadge verdict={v as CallVerdict} /> : <span className="help">{v}</span>;
const versionsText = (versions: Record<string, number>) => {
  const entries = Object.entries(versions);
  if (entries.length === 1) return `v${entries[0][0]}`;
  return entries.map(([v, n]) => `v${v} (${n})`).join(" y ");
};

// --- ¿Probar v{n}? (§4.1) ---------------------------------------------------------------------------------------------

export function TestDialog({
  open,
  onOpenChange,
  version,
  model,
  initialMode,
  onStarted,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  version: string;
  model: string;
  initialMode: TestMode;
  onStarted: () => void;
}) {
  const [mode, setMode] = useState<TestMode>(initialMode);
  const [day, setDay] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const days = useAsync(async () => (open ? api.listPromptDays(version) : null), [open, version]);
  const list = days.data ?? [];
  const chosen = list.find((d) => d.day === day) ?? list[0] ?? null;
  const onDay = mode === "day" && chosen != null;
  const estimate = useAsync(
    async () => (open ? api.estimatePromptTest(version, onDay ? undefined : model || undefined, onDay ? chosen.day : undefined) : null),
    [open, version, model, onDay, chosen?.day],
  );
  // Al abrir, vuelve a la opción pedida (ajuste durante el render, sin efecto).
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setMode(initialMode);
      setError(null);
    }
  }
  const e = estimate.data;
  const cost = e?.totalUsd != null ? usd(e.totalUsd, 2) : null;
  const noDays = days.data != null && list.length === 0;
  const name = useId();
  const blocked = !e || e.calls === 0 || (mode === "day" && !chosen);
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={`¿Probar v${version}?`}
      footer={
        <>
          <Button
            variant="primary"
            loading={busy}
            disabled={blocked}
            onClick={async () => {
              setBusy(true);
              setError(null);
              try {
                await api.startPromptTest(version, onDay ? undefined : model || undefined, onDay ? chosen.day : undefined);
                onStarted();
              } catch (err) {
                const code = err instanceof Error ? err.message : "";
                setError(
                  code === "no_calibration"
                    ? "No hay llamadas con planilla de calidad para probar."
                    : code === "no_day_calls"
                      ? "Ninguna llamada de este día tiene una evaluación de Qubyt para comparar."
                      : code === "test_running"
                        ? "Ya hay una prueba de esta versión en curso."
                        : "No pudimos iniciar la prueba. Intenta de nuevo.",
                );
              } finally {
                setBusy(false);
              }
            }}
          >
            {cost ? `Correr prueba · ${cost}` : "Correr sin estimación"}
          </Button>
          <Button onClick={() => onOpenChange(false)}>Cancelar</Button>
        </>
      }
    >
      <fieldset className="grid gap-2 border-0 p-0">
        <legend className="mb-1 text-sm font-semibold">¿Sobre qué llamadas?</legend>
        <label className="flex items-start gap-2">
          <input type="radio" name={name} className="mt-1 size-4" checked={mode === "reference"} onChange={() => setMode("reference")} />
          <span>
            <b>Contra la referencia</b>
            <span className="help block">
              Las llamadas de validación que traen la planilla de la corredora. Mide si la versión acierta más o menos que la vigente.
            </span>
          </span>
        </label>
        <label className={cn("flex items-start gap-2", noDays && "opacity-60")}>
          <input
            type="radio"
            name={name}
            className="mt-1 size-4"
            checked={mode === "day"}
            disabled={noDays}
            aria-describedby={noDays ? `${name}-nodays` : undefined}
            onChange={() => setMode("day")}
          />
          <span>
            <b>Sobre un día de llamadas</b>
            <span className="help block">
              Compara v{version} con la evaluación vigente en las mismas llamadas. No hay planilla: muestra qué cambia, no si acierta.
            </span>
            {noDays && (
              <span id={`${name}-nodays`} className="help block">
                Aún no llegan llamadas diarias.
              </span>
            )}
          </span>
        </label>
        {mode === "day" && list.length > 0 && chosen && (
          <div className="ml-6 grid gap-1">
            <label className="field m-0">
              Día
              <select className="control" value={chosen.day} onChange={(ev) => setDay(ev.target.value)}>
                {list.map((d) => (
                  <option key={d.day} value={d.day}>
                    {d.label} · {d.calls} llamadas
                  </option>
                ))}
              </select>
            </label>
            <span className="help" aria-live="polite">
              {chosen.calls} llamadas · {chosen.reviewed} ya evaluadas por una persona · evaluadas con {versionsText(chosen.versions)}
              {chosen.testedOn.length > 0 && ` · v${version} ya se probó sobre este día el ${shortDateTime(chosen.testedOn.at(-1)!)}.`}
            </span>
          </div>
        )}
      </fieldset>

      <div className="mt-3 grid gap-2" aria-live="polite">
        {!e ? (
          <div className="skel" />
        ) : e.calls === 0 ? (
          <p className="m-0">
            {mode === "day"
              ? "Ninguna llamada de este día tiene una evaluación de Qubyt para comparar."
              : "No hay llamadas con planilla de calidad para probar."}
          </p>
        ) : (
          <>
            <p className="m-0">
              {mode === "day" ? (
                <>
                  Modelo: <b>{e.model}</b> (el del pipeline diario) sobre <b>{e.calls} llamadas</b>.
                </>
              ) : (
                <>
                  Se correrá el modelo <b>{e.model}</b> sobre <b>{e.calls} llamadas</b> que traen la planilla de calidad.
                </>
              )}
            </p>
            {cost ? (
              <p className="m-0">
                <b>Costo estimado: {cost}</b> ({usd(e.perCallUsd ?? 0)} por llamada, según las últimas corridas de este modelo).
              </p>
            ) : (
              <p className="m-0">No hay costo registrado para este modelo; no podemos estimarlo.</p>
            )}
            {e.minutes != null && (
              <p className="m-0">Tiempo estimado: {String(e.minutes).replace(".", ",")} min. Puedes detener la prueba en cualquier momento.</p>
            )}
            <p className="help m-0">
              {mode === "day"
                ? `Al activar v${version} podrás dejar estas llamadas evaluadas con v${version} sin volver a pagar.`
                : "La prueba no cambia resultados ni crea casos en la cola."}
            </p>
          </>
        )}
      </div>
      {error && (
        <span className="field-error" role="alert">
          {error}
        </span>
      )}
    </Dialog>
  );
}

// --- Vista «Sobre el 4 de diciembre» (§4.4) ---------------------------------------------------------------------------

const FILTERS: { value: DayCallChange | "all"; label: string }[] = [
  { value: "all", label: "Todas" },
  { value: "to_compliant", label: "Pasan a Cumple" },
  { value: "to_non_compliant", label: "Pasan a No cumple" },
  { value: "criteria", label: "Cambian criterios" },
];

function Diff({ a, b }: { a: number; b: number }) {
  const d = b - a;
  if (d === 0) return <span className="help">0</span>;
  return (
    <span className="tabular">
      <span aria-hidden>{d > 0 ? `+${d}` : `−${-d}`}</span>
      <span className="sr-only">{d > 0 ? `sube ${d}` : `baja ${-d}`}</span>
    </span>
  );
}

export function DayTestView({ detail, evaluation }: { detail: PromptVersionDetail; evaluation: DayEvaluation }) {
  const rubric = useRubric();
  const m = evaluation.metrics;
  const v = detail.meta.version;
  const label = evaluation.dayLabel ?? evaluation.day ?? "";
  const [filter, setFilter] = useState<DayCallChange | "all">("all");
  const [page, setPage] = useState(1);
  const [allCriteria, setAllCriteria] = useState(false);
  const calls = useAsync(() => api.getDayTestCalls(v, filter, page), [v, filter, page]);
  if (!m) return <p className="help">La prueba aún no termina.</p>;
  const base = m.verdicts.find((x) => x.verdict === "non_compliant");
  const criteria = allCriteria ? m.byCriterion : m.byCriterion.filter((c) => c.base !== c.next);
  const ev = m.evaluator;
  return (
    <div className="grid gap-4">
      <div>
        <h3 className="m-0 mb-1 text-sm font-semibold">Resultado sobre el {label}</h3>
        <p className="help m-0">
          Las mismas {m.calls} llamadas, evaluadas con la evaluación vigente y con v{v}. No hay planilla de la corredora: esto muestra qué
          cambia, no si acierta.
          {evaluation.finishedAt && ` Probada el ${shortDateTime(evaluation.finishedAt)}${evaluation.requestedBy ? ` por ${evaluation.requestedBy}` : ""}.`}
        </p>
      </div>
      {m.changed === 0 && m.criteriaOnly === 0 ? (
        <div className="summary-box">
          <span>
            v{v} evalúa igual que la evaluación vigente las {m.calls} llamadas de este día.
          </span>
        </div>
      ) : (
        <div className="summary-box grid gap-1">
          {base && (
            <span>
              No cumple: {base.base} con la vigente → {base.next} con v{v}
            </span>
          )}
          <span>
            {m.changed} llamadas cambian de veredicto: {m.toCompliant} pasan a Cumple · {m.toNonCompliant} pasan a No cumple
          </span>
          {ev && (
            <span>
              Coincidencia con el evaluador en las {ev.n} que evaluó una persona: {pct((100 * ev.baseMatch) / ev.n, 0)} →{" "}
              {pct((100 * ev.nextMatch) / ev.n, 0)}
              <MetricHelp title="Coincidencia con el evaluador">
                De las llamadas de este día que evaluó una persona, en cuántas el veredicto de Qubyt coincide con el de la persona.
                {ev.n < 20 && " Pocas llamadas: tómalo como referencia, no como medida."}
              </MetricHelp>
            </span>
          )}
        </div>
      )}

      <table className="tbl">
        <thead>
          <tr>
            <th scope="col">Veredicto</th>
            <th scope="col">Vigente</th>
            <th scope="col">v{v}</th>
            <th scope="col">Diferencia</th>
          </tr>
        </thead>
        <tbody>
          {m.verdicts.map((x) => (
            <tr key={x.verdict}>
              <td>{VERDICT_LABEL[x.verdict]}</td>
              <td className="num">{x.base}</td>
              <td className="num font-semibold">{x.next}</td>
              <td className="num">
                <Diff a={x.base} b={x.next} />
              </td>
            </tr>
          ))}
          <tr>
            <td>Con error</td>
            <td className="num">—</td>
            <td className="num font-semibold">{m.errors}</td>
            <td />
          </tr>
        </tbody>
      </table>

      <div>
        <h3 className="m-0 mb-1 text-sm font-semibold">No cumple por criterio</h3>
        <table className="tbl">
          <thead>
            <tr>
              <th scope="col">Criterio</th>
              <th scope="col">Vigente</th>
              <th scope="col">v{v}</th>
              <th scope="col">Diferencia</th>
            </tr>
          </thead>
          <tbody>
            {criteria.length === 0 && (
              <tr>
                <td colSpan={4} className="help">
                  Ningún criterio cambia.
                </td>
              </tr>
            )}
            {criteria.map((c) => (
              <tr key={c.criterionId}>
                <td className="whitespace-normal">
                  {c.criterionId} · {rubric?.criteria[c.criterionId]?.name}
                </td>
                <td className="num">{c.base}</td>
                <td className="num font-semibold">{c.next}</td>
                <td className="num">
                  <Diff a={c.base} b={c.next} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {m.byCriterion.some((c) => c.base === c.next) && (
          <Button size="sm" variant="ghost" className="mt-1" onClick={() => setAllCriteria(!allCriteria)}>
            {allCriteria ? "Ver solo los que cambian" : "Ver todos los criterios"}
          </Button>
        )}
      </div>

      <div>
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <h3 className="m-0 text-sm font-semibold">Llamadas que cambian ({m.changed})</h3>
          <label className="ml-auto flex items-center gap-1.5 text-[13px]">
            Filtro
            <select
              className="control"
              value={filter}
              onChange={(e) => {
                setFilter(e.target.value as DayCallChange | "all");
                setPage(1);
              }}
            >
              {FILTERS.map((f) => (
                <option key={f.value} value={f.value}>
                  {f.label}
                </option>
              ))}
            </select>
          </label>
        </div>
        <AsyncView state={calls} what="el resultado de la prueba">
          {(data) => (
            <>
              <table className="tbl">
                <thead>
                  <tr>
                    <th scope="col">Llamada</th>
                    <th scope="col">Ejecutivo</th>
                    <th scope="col">Vigente</th>
                    <th scope="col">v{v}</th>
                    <th scope="col">Criterios que cambian</th>
                    <th scope="col">Evaluador</th>
                  </tr>
                </thead>
                <tbody>
                  {data.rows.length === 0 && (
                    <tr>
                      <td colSpan={6} className="help">
                        Ninguna llamada con este filtro.
                      </td>
                    </tr>
                  )}
                  {data.rows.map((r) => (
                    <tr key={r.caseId}>
                      <td className="tabular">{r.callId ?? "—"}</td>
                      <td>{r.agent ?? "—"}</td>
                      <td>{verdictBadge(r.baseVerdict)}</td>
                      <td>{verdictBadge(r.verdict)}</td>
                      <td className="whitespace-normal">
                        {[
                          ...r.stopsFailing.map((c) => `${c} ya no falla`),
                          ...r.startsFailing.map((c) => `${c} ahora falla`),
                        ].join(" · ") || "—"}
                      </td>
                      <td>{r.app ? verdictBadge(r.app) : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <Pager label="Llamadas que cambian" page={data.page} size={data.pageSize} total={data.total} onChange={setPage} />
            </>
          )}
        </AsyncView>
      </div>

      <p className="help m-0">
        Costo real {usd(m.costUsd, 2)} · {usd(m.costPerCallUsd)} por llamada · {m.errors} con error · Latencia promedio{" "}
        {(m.latencyMsAvg / 1000).toFixed(1).replace(".", ",")} s
      </p>
    </div>
  );
}

// --- ¿Activar v{n}? (§5) ----------------------------------------------------------------------------------------------

export function ActivateDialog({
  open,
  onOpenChange,
  detail,
  onDone,
  onTestReference,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  detail: PromptVersionDetail;
  /** Texto del aviso al terminar (§5.2). */
  onDone: (message: string) => void;
  onTestReference: () => void;
}) {
  const v = detail.meta.version;
  const rollback = detail.meta.status === "retired";
  const preview = useAsync(async () => (open && !rollback ? api.getActivationPreview(v) : null), [open, v, rollback]);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [applyDay, setApplyDay] = useState(true);
  const [missing, setMissing] = useState<string[]>([]);
  const ids = useId();
  // Al abrir: casilla principal marcada y las de lo que faltaba desmarcadas (AF5 A, AF4 A).
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setApplyDay(true);
      setMissing([]);
      setError(null);
    }
  }
  const p = preview.data;
  const dt = p?.dayTest ?? null;
  const usable = dt != null && dt.modelMatches;
  const canApply = usable && dt.eligible > 0;
  const missingCost = dt?.missing.filter((g) => missing.includes(g.day)).reduce((s, g) => s + (g.totalUsd ?? 0), 0) ?? 0;
  const willApplyDay = canApply && applyDay;
  const label = willApplyDay
    ? `Activar v${v} y evaluar el ${dt!.label}${missing.length ? ` · ${usd(missingCost, 2)}` : ""}`
    : missing.length && usable
      ? `Activar v${v} y evaluar lo que faltaba · ${usd(missingCost, 2)}`
      : rollback
        ? `Volver a v${v}`
        : `Activar v${v}`;
  const a = detail.activeMetrics?.references.find((r) => r.kind === "client")?.matchRate;
  const b = detail.evaluation?.metrics?.references.find((r) => r.kind === "client")?.matchRate;
  const worse = a != null && b != null && b < a;
  const skipped = dt
    ? [
        dt.skipped.reviewed && `una persona ya las evaluó o las está evaluando (${dt.skipped.reviewed})`,
        dt.skipped.changedSince && `cambiaron desde la prueba (${dt.skipped.changedSince})`,
        dt.skipped.error && `tuvieron error en la prueba (${dt.skipped.error})`,
      ].filter(Boolean)
    : [];
  const kept = dt ? dt.skipped.reviewed + dt.skipped.changedSince + dt.skipped.error : 0;
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={rollback ? `¿Volver al prompt v${v}?` : `¿Activar el prompt v${v}?`}
      description={
        <p className="m-0">
          {rollback
            ? `v${detail.activeVersion} queda retirada. Se aplica a los lotes que lleguen desde ahora. Las llamadas que ya se evaluaron con v${detail.activeVersion} siguen así: volver no las cambia.`
            : `Reemplaza a v${detail.activeVersion} para los lotes que lleguen desde ahora.`}
        </p>
      }
      footer={
        <>
          <Button
            variant="primary"
            loading={busy}
            disabled={!rollback && !p}
            onClick={async () => {
              if (!reason.trim()) return setError("Escribe la razón de la activación.");
              setBusy(true);
              setError(null);
              try {
                await api.activatePromptVersion(v, reason.trim(), {
                  applyDay: willApplyDay,
                  applyMissing: usable ? missing : [],
                });
                setReason("");
                onDone(
                  willApplyDay
                    ? `Prompt v${v} vigente. ${dt!.eligible} llamadas del ${dt!.label} quedaron evaluadas con v${v}.`
                    : `Prompt v${v} vigente para los lotes que lleguen desde ahora.`,
                );
              } catch (err) {
                if (err instanceof ApiError && err.message === "test_running") setError("Espera a que termine la prueba para activar.");
                else if (err instanceof ApiError && err.errors.length) setError(err.errors[0]);
                else setError("No pudimos activar la versión. Intenta de nuevo.");
                void preview.reload({ silent: true });
              } finally {
                setBusy(false);
              }
            }}
          >
            {label}
          </Button>
          <Button onClick={() => onOpenChange(false)}>Cancelar</Button>
        </>
      }
    >
      {p && !p.referenceTested && !rollback && (
        <div
          className="flex items-start gap-1.5 rounded-sm border border-[var(--amber-600)] bg-[var(--amber-100)] px-2 py-1.5 text-[13px] text-amber-800"
          role="note"
        >
          <AlertTriangle size={14} aria-hidden className="mt-0.5 flex-none" />
          <span>
            v{v} no se probó contra la referencia: no sabemos si acierta más o menos que v{detail.activeVersion} frente a la planilla de la
            corredora.{" "}
            <button type="button" className="cursor-pointer border-0 bg-transparent p-0 font-semibold text-inherit underline" onClick={onTestReference}>
              Probar contra la referencia
            </button>
          </span>
        </div>
      )}
      {a != null && b != null && (
        <div className="summary-box">
          <span>
            v{detail.activeVersion} → v{v} · Coincidencia con la planilla: {pct(a)} → {pct(b)}
          </span>
        </div>
      )}
      {worse && (
        <div
          className="flex items-start gap-1.5 rounded-sm border border-[var(--amber-600)] bg-[var(--amber-100)] px-2 py-1.5 text-[13px] text-amber-800"
          role="alert"
        >
          <AlertTriangle size={14} aria-hidden className="mt-0.5 flex-none" />
          Esta versión baja la coincidencia con la planilla de {pct(a!)} a {pct(b!)}.
        </div>
      )}

      {!rollback && !p && <div className="skel" />}
      {dt && (
        <div className="grid gap-2" aria-live="polite">
          <p className="m-0 font-semibold">
            Prueba sobre el {dt.label} ({dt.calls} llamadas) · {versionsText(dt.baseVersions)} → v{v}
          </p>
          {!dt.modelMatches ? (
            <p className="help m-0">
              La prueba sobre el {dt.label} usó {dt.model}; el pipeline usa {p!.pipelineModel}. Para dejar el día evaluado con v{v}, pruébala
              de nuevo sobre ese día.
            </p>
          ) : dt.eligible === 0 ? (
            <p className="help m-0">
              Ninguna llamada del {dt.label} se puede dejar con v{v}: {skipped.join(", ") || "no hay llamadas elegibles"}.
            </p>
          ) : (
            <div className="flex items-start gap-2">
              <input
                id={`${ids}-day`}
                type="checkbox"
                className="mt-1 size-4"
                checked={applyDay}
                onChange={(e) => setApplyDay(e.target.checked)}
                aria-describedby={`${ids}-day-notes`}
              />
              <div>
                <label htmlFor={`${ids}-day`}>
                  Dejar evaluadas con v{v} las {dt.eligible} llamadas del {dt.label}, sin costo
                </label>
                <ul id={`${ids}-day-notes`} className="help m-0 pl-4">
                  <li>
                    {dt.toCompliant + dt.toNonCompliant} cambian de veredicto ({dt.toCompliant} a Cumple, {dt.toNonCompliant} a No cumple)
                  </li>
                  {kept > 0 && (
                    <li>
                      No cambian {kept}: {skipped.join(", ")}
                    </li>
                  )}
                  {dt.reportGenerated && <li>Ese día ya tiene reporte generado: quedará con «Hay cambios». No se envía nada.</li>}
                  {dt.pipelineRunning && (
                    <li>Hay una pasada del pipeline en curso con v{detail.activeVersion}: esas llamadas quedarán con v{detail.activeVersion}.</li>
                  )}
                </ul>
              </div>
            </div>
          )}
          {usable && dt.missing.length > 0 && (
            <fieldset className="m-0 grid gap-1 border-0 p-0">
              <legend className="m-0 mb-1 font-semibold">No estaban en la prueba</legend>
              {dt.missing.map((g) => (
                <label key={g.day} className="flex items-start gap-2">
                  <input
                    type="checkbox"
                    className="mt-1 size-4"
                    checked={missing.includes(g.day)}
                    onChange={(e) => setMissing(e.target.checked ? [...missing, g.day] : missing.filter((d) => d !== g.day))}
                  />
                  <span>
                    Evaluar también con v{v} las {g.calls} llamadas del {g.label}
                    {g.sameDay ? " que llegaron después" : ""} · {g.totalUsd != null ? usd(g.totalUsd, 2) : "costo no estimable"}
                  </span>
                </label>
              ))}
              {dt.moreMissingDays > 0 && <p className="help m-0">y {dt.moreMissingDays} días más: pruébalos aparte.</p>}
            </fieldset>
          )}
        </div>
      )}

      <label className="field">
        {rollback ? "Razón (obligatorio)" : "Razón de la activación (obligatorio)"}
        <textarea className="control" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
      </label>
      {error && (
        <span className="field-error" role="alert">
          {error}
        </span>
      )}
    </Dialog>
  );
}

// --- ¿Activar v{n} sin probar? (27-activar-sin-prueba.md §3) ------------------------------------------------------------

const MAX_RULES = 7;

export function UntestedActivateDialog({
  open,
  onOpenChange,
  detail,
  onDone,
  onShowDiff,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  detail: PromptVersionDetail;
  onDone: (message: string) => void;
  onShowDiff: () => void;
}) {
  const v = detail.meta.version;
  const current = detail.activeVersion;
  const preview = useAsync(async () => (open ? api.getActivationPreview(v) : null), [open, v]);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const ids = useId();
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setError(null);
  }
  const rules = detail.diff?.kind === "rules" ? detail.diff.rules : null;
  const empty = !reason.trim();
  const pipelineRunning = preview.data?.dayTest?.pipelineRunning ?? false;
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={`¿Activar v${v} sin probar?`}
      description={<p className="m-0">Reemplaza a v{current} para los lotes que lleguen desde ahora.</p>}
      footer={
        <>
          <Button
            variant="primary"
            loading={busy}
            disabled={empty}
            aria-describedby={empty ? `${ids}-needs-reason` : undefined}
            onClick={async () => {
              if (!reason.trim()) return setError("Escribe por qué la activas sin probar.");
              setBusy(true);
              setError(null);
              try {
                await api.activatePromptVersion(v, reason.trim(), { withoutTest: true });
                setReason("");
                onDone(`Prompt v${v} vigente, sin probar. Los lotes nuevos se evalúan con ella.`);
              } catch (err) {
                if (err instanceof ApiError && err.message === "test_running")
                  setError(`Hay una prueba de v${v} en curso: espera a que termine para activar.`);
                else if (err instanceof ApiError && err.errors.length) setError(err.errors[0]);
                else setError("No pudimos activar la versión. Intenta de nuevo.");
              } finally {
                setBusy(false);
              }
            }}
          >
            Activar v{v} sin probar
          </Button>
          <Button onClick={() => onOpenChange(false)}>Cancelar</Button>
        </>
      }
    >
      <div
        className="flex items-start gap-1.5 rounded-sm border border-[var(--amber-600)] bg-[var(--amber-100)] px-2 py-1.5 text-[13px] text-amber-800"
        role="note"
      >
        <AlertTriangle size={14} aria-hidden className="mt-0.5 flex-none" />
        <span>
          v{v} no tiene ninguna prueba: no sabemos cómo evalúa frente a la planilla de la corredora ni frente a v{current}. Los lotes
          nuevos se evaluarán con ella apenas la actives.
        </span>
      </div>

      <div className="grid gap-1">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <p className="m-0 font-semibold">
            {rules
              ? `Cambia ${rules.length} ${rules.length === 1 ? "regla" : "reglas"} respecto de v${current}`
              : "Cambia el system prompt completo (sin detalle por regla)."}
          </p>
          <button type="button" className="cursor-pointer border-0 bg-transparent p-0 text-[13px] underline" onClick={onShowDiff}>
            Ver diferencias
          </button>
        </div>
        {rules && rules.length > 0 && (
          <ul className="help m-0 pl-4">
            {rules.slice(0, MAX_RULES).map((r) => (
              <li key={r.id}>{r.title}</li>
            ))}
            {rules.length > MAX_RULES && <li>y {rules.length - MAX_RULES} más</li>}
          </ul>
        )}
      </div>

      <p className="m-0">Las llamadas ya evaluadas no cambian.</p>
      {pipelineRunning && (
        <p className="help m-0">
          Hay una pasada del pipeline en curso con v{current}: esas llamadas quedarán con v{current}.
        </p>
      )}

      <label className="field">
        Por qué la activas sin probar (obligatorio)
        <textarea
          className="control"
          rows={2}
          autoFocus
          placeholder="Ej.: cambio acotado a 2 reglas pedido por S4P; se prueba después si hace falta."
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
      </label>
      {empty && (
        <span id={`${ids}-needs-reason`} className="help">
          Escribe el motivo para activar.
        </span>
      )}
      {error && (
        <span className="field-error" role="alert">
          {error}
        </span>
      )}
    </Dialog>
  );
}
