"use client";

import { History, X } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { CallSearch } from "@/components/call-search";
import { DayFilter, dayParam } from "@/components/day-filter";
import { CallVerdictBadge, StatusBadge } from "@/components/ui/badges";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { AsyncView, EmptyState } from "@/components/ui/states";
import { api } from "@/lib/api";
import type { CaseStatus } from "@/lib/api/types";
import { shortDate, shortDateTime } from "@/lib/format";
import { useAsync } from "@/lib/use-async";
import { caseStatusLabel } from "@/lib/verdicts";

function StatusCell({ status }: { status: CaseStatus }) {
  const label = caseStatusLabel(status, "evaluator");
  if (status === "reopened")
    return (
      <StatusBadge tone="fail">
        <History size={14} aria-hidden />
        Reabierto
      </StatusBadge>
    );
  if (status === "escalated") return <StatusBadge tone="doubt">{label}</StatusBadge>;
  if (status === "awaiting_approval") return <StatusBadge tone="blue">{label}</StatusBadge>;
  if (status === "closed") return <StatusBadge tone="ink">{label}</StatusBadge>;
  return <StatusBadge>{label}</StatusBadge>;
}

export default function MyReviewsPage() {
  return (
    <Suspense>
      <MyReviewsView />
    </Suspense>
  );
}

function MyReviewsView() {
  const router = useRouter();
  const params = useSearchParams();
  const callId = params.get("call") ?? undefined;
  const day = dayParam(params.get("date"));
  const setParam = (key: string, value: string | null) => {
    const next = new URLSearchParams(params.toString());
    if (value) next.set(key, value);
    else next.delete(key);
    router.replace(`/my-reviews${next.size ? `?${next}` : ""}`);
  };
  const setCall = (v: string | null) => setParam("call", v);
  const rows = useAsync(() => api.listMyReviews(), []);
  return (
    <>
      <PageHeader
        title="Mis evaluaciones"
        description="Los casos reabiertos aparecen primero. Puedes editar una evaluación mientras el supervisor no la apruebe."
      />
      <div className="mb-3 flex flex-wrap items-center gap-2" role="search">
        <CallSearch value={callId} onChange={setCall} />
        {callId && (
          <span className="chip">
            Llamada: {callId}
            <button type="button" aria-label="Quitar filtro de llamada" onClick={() => setCall(null)}>
              <X size={14} aria-hidden />
            </button>
          </span>
        )}
        <DayFilter value={day} onChange={(v) => setParam("date", v)} />
      </div>
      <AsyncView state={rows} what="tus evaluaciones">
        {(all) => {
          const data = all.filter((r) => (!callId || r.callId.startsWith(callId)) && (!day || r.callDate.startsWith(day)));
          return all.length === 0 ? (
            <EmptyState title="Aún no tienes evaluaciones." body="Empieza desde la Cola.">
              <Button variant="primary" onClick={() => router.push("/queue")}>
                Ir a la Cola
              </Button>
            </EmptyState>
          ) : data.length === 0 && day ? (
            callId ? (
              <EmptyState title="No hay evaluaciones con estos filtros.">
                <Button onClick={() => router.replace("/my-reviews")}>Limpiar filtros</Button>
              </EmptyState>
            ) : (
              <EmptyState title={`No tienes evaluaciones de llamadas del ${shortDate(day)}.`}>
                <Button onClick={() => setParam("date", null)}>Ver todos los días</Button>
              </EmptyState>
            )
          ) : data.length === 0 ? (
            <EmptyState
              title={`No tienes evaluaciones de la llamada ${callId}.`}
              body="Si está pendiente, búscala en la Cola."
            >
              <Button onClick={() => setCall(null)}>Limpiar filtro</Button>
            </EmptyState>
          ) : (
            <table className="tbl">
              <thead>
                <tr>
                  <th>Llamada</th>
                  <th>Día de la llamada</th>
                  <th>Evaluada</th>
                  <th>Estado</th>
                  <th>Tu decisión</th>
                  <th>Detalle</th>
                </tr>
              </thead>
              <tbody>
                {data.map((r) => {
                  const editable = r.status === "awaiting_approval" || r.status === "reopened";
                  const open = () => router.push(`/calls/${r.caseId}?from=my-reviews${day ? `&date=${day}` : ""}`);
                  return (
                    <tr
                      key={r.caseId}
                      className="clickable"
                      onClick={open}
                      tabIndex={0}
                      onKeyDown={(e) => e.key === "Enter" && open()}
                    >
                      <td className="tabular font-semibold">{r.callId}</td>
                      <td className="tabular">{shortDate(r.callDate)}</td>
                      <td className="tabular">{shortDateTime(r.submittedAt)}</td>
                      <td>
                        <StatusCell status={r.status} />
                      </td>
                      <td>{r.myVerdict ? <CallVerdictBadge verdict={r.myVerdict} /> : "—"}</td>
                      <td className="whitespace-normal">
                        {editable && !r.note ? (
                          <Button variant="ghost" onClick={open}>
                            Editar evaluación
                          </Button>
                        ) : (
                          r.note || "—"
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          );
        }}
      </AsyncView>
    </>
  );
}
