"use client";

import { StatusBadge } from "@/components/ui/badges";
import { PageHeader } from "@/components/ui/page-header";
import { AsyncView, UnavailableStats } from "@/components/ui/states";
import { api, isRealMode } from "@/lib/api";
import type { EvaluatorStats } from "@/lib/api/types";
import { durationText, pct } from "@/lib/format";
import { useAsync } from "@/lib/use-async";
import { EvaluatorsTabs } from "./evaluators-tabs";

/**
 * Marca solo el desvío que merece mirarse respecto de la media del equipo (sin rankings, L-22):
 * revisar mucho más rápido que la media, o tener muchos más reabiertos o cambiados.
 */
function flag(value: number, mean: number, direction: "below" | "above") {
  if (mean === 0) return null;
  const ratio = value / mean;
  if (direction === "below" && ratio < 0.7) return <StatusBadge tone="doubt">bajo la media</StatusBadge>;
  if (direction === "above" && ratio > 1.6) return <StatusBadge tone="doubt">sobre la media</StatusBadge>;
  return null;
}

export default function EvaluatorsPage() {
  const stats = useAsync(() => api.listEvaluatorStats(), []);
  return (
    <>
      <PageHeader title="Evaluadores" description="Comparado con la media del equipo." />
      <EvaluatorsTabs active="performance" />
      {isRealMode ? (
        <UnavailableStats />
      ) : (
      <AsyncView state={stats} what="el desempeño de los evaluadores">
        {(rows: EvaluatorStats[]) => {
          const mean = (k: keyof EvaluatorStats) => rows.reduce((a, r) => a + Number(r[k]), 0) / rows.length;
          const mTime = mean("avgReviewSeconds");
          const mReopen = mean("reopenedOrChangedPct");
          return (
            <table className="tbl">
              <thead>
                <tr>
                  <th aria-sort="ascending">Evaluador ↑</th>
                  <th>Casos por día</th>
                  <th>Tiempo medio</th>
                  <th>Corrige a Qubyt</th>
                  <th>Reabiertos o cambiados</th>
                  <th>Escalamientos</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.evaluatorId}>
                    <td className="font-semibold">{r.name}</td>
                    <td className="num">{r.casesPerDay}</td>
                    <td className="num">
                      {durationText(r.avgReviewSeconds)} {flag(r.avgReviewSeconds, mTime, "below")}
                    </td>
                    <td className="num">{pct(r.correctsAiPct, 0)}</td>
                    <td className="num">
                      {pct(r.reopenedOrChangedPct, 0)} {flag(r.reopenedOrChangedPct, mReopen, "above")}
                    </td>
                    <td className="num">{pct(r.escalationsPct, 0)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          );
        }}
      </AsyncView>
      )}
    </>
  );
}
