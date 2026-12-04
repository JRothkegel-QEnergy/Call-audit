"use client";

import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { CallSearch } from "@/components/call-search";
import { typificationLabel } from "@/components/call/typification";
import { dayParam } from "@/components/day-filter";
import { OutcomeBadge, StatusBadge } from "@/components/ui/badges";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { Pager } from "@/components/ui/pager";
import { nextSort, SortableTh, type SortDir } from "@/components/ui/sortable-th";
import { AsyncView } from "@/components/ui/states";
import { api } from "@/lib/api";
import type { DailyCalls, Rubric } from "@/lib/api/types";
import { int, plural, shortDate } from "@/lib/format";
import { useRubric } from "@/lib/rubric";
import { useAsync } from "@/lib/use-async";

const FILTERS = ["call", "type", "verdict", "criterion", "evaluation"];

/** Llamadas de un día (docs/ux/llamadas-diarias §4). Filtros, orden y página viven en la URL y los resuelve el servidor. */
export function DayView({ date }: { date: string }) {
  const router = useRouter();
  const search = useSearchParams().toString();
  const valid = !!dayParam(date);
  const state = useAsync(() => (valid ? api.listDailyCalls(date, search) : Promise.resolve(null)), [date, search]);
  const back = () => router.push("/daily-calls");
  return (
    <>
      <Button variant="ghost" onClick={back}>
        <ChevronLeft size={14} aria-hidden />
        Volver a Llamadas diarias
      </Button>
      <AsyncView state={state} what="las llamadas del día">
        {(data) =>
          !data || data.summary.calls === 0 ? (
            <div className="empty-state">
              <p className="mt-0">No hay llamadas este día.</p>
              <Button onClick={back}>Volver a Llamadas diarias</Button>
            </div>
          ) : (
            <DayTable data={data} />
          )
        }
      </AsyncView>
    </>
  );
}

function DayTable({ data }: { data: DailyCalls }) {
  const router = useRouter();
  const params = useSearchParams();
  const rubric = useRubric();
  const path = `/daily-calls/${data.date}`;
  const { summary } = data;

  const go = (next: URLSearchParams) => router.replace(`${path}${next.size ? `?${next}` : ""}`, { scroll: false });
  /** Cambiar un filtro o el orden vuelve a la página 1. */
  const set = (values: Record<string, string | null>) => {
    const next = new URLSearchParams(params.toString());
    next.delete("page");
    for (const [key, value] of Object.entries(values)) {
      if (value == null) next.delete(key);
      else next.set(key, value);
    }
    go(next);
  };

  const sort = params.get("sort");
  const dir = sort ? ((params.get("dir") ?? "asc") as SortDir) : null;
  const th = (column: string, label: string) => (
    <SortableTh
      label={label}
      dir={sort === column ? dir : null}
      onClick={() => {
        const n = nextSort(sort, dir, column);
        set({ sort: n.sort, dir: n.dir });
      }}
    />
  );
  const select = (key: string, label: string, all: string, options: [string, string][]) => (
    <label className="grid gap-1 text-sm">
      {label}
      <select
        className="control"
        value={params.get(key) ?? "__all"}
        onChange={(e) => set({ [key]: e.target.value === "__all" ? null : e.target.value })}
      >
        <option value="__all">{all}</option>
        {options.map(([value, text]) => (
          <option key={value} value={value}>
            {text}
          </option>
        ))}
      </select>
    </label>
  );
  const filtered = FILTERS.some((f) => params.has(f));
  const here = `${path}${params.size ? `?${params}` : ""}`;

  return (
    <>
      <PageHeader
        title={`Llamadas del ${shortDate(data.date)}`}
        description={`${plural(summary.calls, "llamada", "llamadas")} · ${plural(summary.rejected, "rechazada", "rechazadas")} · ${plural(summary.approved, "aprobada", "aprobadas")} · ${plural(summary.evaluated, "evaluada", "evaluadas")} · ${plural(summary.notEvaluated, "no evaluada", "no evaluadas")}`}
      />
      <div className="mb-3 flex flex-wrap items-end gap-x-6 gap-y-3" role="search">
        <div className="grid gap-1 text-sm">
          <span aria-hidden>ID de llamada</span>
          <CallSearch value={params.get("call") ?? undefined} onChange={(v) => set({ call: v })} />
        </div>
        {select(
          "type",
          "Tipo",
          "Todos",
          data.types.map((t) => [
            t,
            t ? typificationLabel({ outcome: t, reason: null, assumed: false }, { short: true }) : "No informado",
          ]),
        )}
        {select("verdict", "Veredicto", "Todos", [
          ["compliant", "Aprobadas"],
          ["non_compliant", "Rechazadas"],
          ...(summary.noResult || params.get("verdict") === "none" ? ([["none", "Sin resultado"]] as [string, string][]) : []),
        ])}
        {select(
          "criterion",
          "Criterio rechazado",
          "Todos",
          data.rejectedCriteria.map((c) => [String(c), `C${c}`]),
        )}
        {select("evaluation", "Evaluación", "Todas", [
          ["evaluated", "Evaluadas"],
          ["not_evaluated", "No evaluadas"],
          ["modified", "Modificadas por el supervisor"],
        ])}
      </div>
      <p className="help m-0 mb-2" aria-live="polite">
        {filtered && data.total > 0 && `${int(data.total)} ${data.total === 1 ? "llamada" : "llamadas"} con estos filtros.`}
      </p>

      {data.rows.length === 0 ? (
        <p className="empty-state">
          No hay llamadas con este filtro.{" "}
          <button type="button" className="underline" onClick={() => router.replace(path, { scroll: false })}>
            Quitar filtros
          </button>
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="tbl">
            <thead>
              <tr>
                {th("call", "ID de llamada")}
                <th scope="col">Fecha llamada</th>
                {th("type", "Tipo de llamada")}
                {th("verdict", "Veredicto")}
                {th("rejected", "Criterios rechazados")}
                <th scope="col">Criterios aprobados</th>
                <th scope="col">Evaluada por</th>
                <th scope="col">Modificada por el supervisor</th>
              </tr>
            </thead>
            <tbody>
              {data.rows.map((c) => (
                <tr key={c.caseId}>
                  <td>
                    <Link href={`/calls/${encodeURIComponent(c.caseId)}?back=${encodeURIComponent(here)}`}>{c.callId}</Link>
                  </td>
                  <td>{shortDate(c.callDate)}</td>
                  <td className="max-w-[220px] truncate" title={typificationLabel(c.typification)}>
                    {typificationLabel(c.typification, { short: true })}
                  </td>
                  <td>
                    <OutcomeBadge verdict={c.verdict} />
                  </td>
                  <td>{c.rejected.length ? <CriteriaChips ids={c.rejected} rubric={rubric} /> : "—"}</td>
                  <td>
                    {c.approved.length ? (
                      <details>
                        <summary className="min-h-6 cursor-pointer tabular">{c.approved.length}</summary>
                        <div className="max-w-[320px] py-2">
                          <CriteriaChips ids={c.approved} rubric={rubric} />
                        </div>
                      </details>
                    ) : (
                      "—"
                    )}
                  </td>
                  <td>{c.evaluatedBy ?? "—"}</td>
                  <td>{c.modified ? <StatusBadge tone="blue">Sí</StatusBadge> : "No"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Pager
        label="Llamadas"
        page={Number(params.get("page") ?? 1)}
        size={data.pageSize}
        total={data.total}
        onChange={(p) => {
          const next = new URLSearchParams(params.toString());
          next.set("page", String(p));
          go(next);
        }}
      />
    </>
  );
}

function CriteriaChips({ ids, rubric }: { ids: number[]; rubric: Rubric | null | undefined }) {
  return (
    <span className="flex flex-wrap gap-1">
      {ids.map((id) => (
        <span key={id} className="chip chip-muted" title={rubric?.criteria[id]?.name}>
          C{id}
          <span className="sr-only"> {rubric?.criteria[id]?.name}</span>
        </span>
      ))}
    </span>
  );
}
