"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { MetricHelp } from "@/components/ui/metric-help";
import { PageHeader } from "@/components/ui/page-header";
import { Pager } from "@/components/ui/pager";
import { AsyncView } from "@/components/ui/states";
import { api } from "@/lib/api";
import { int, pct, shortDate } from "@/lib/format";
import { useAsync } from "@/lib/use-async";

/** Llamadas diarias del Supervisor 2 (docs/ux/llamadas-diarias §3): un resumen por día de llamadas. */
export function DaysView() {
  const router = useRouter();
  const page = Math.max(1, Math.floor(Number(useSearchParams().get("page") ?? 1)) || 1);
  const state = useAsync(() => api.listDailyCallDays(page), [page]);
  return (
    <>
      <PageHeader
        title="Llamadas diarias"
        description="Resultado de las llamadas de cada día. Si nadie ha evaluado una llamada, vale lo que dijo Qubyt."
      />
      <AsyncView state={state} what="las llamadas diarias">
        {(data) =>
          data.total === 0 ? (
            <p className="empty-state">Todavía no hay llamadas.</p>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="tbl">
                  <thead>
                    <tr>
                      <th scope="col">Fecha de llamadas</th>
                      <th scope="col" className="!text-right">Llamadas</th>
                      <th scope="col" className="!text-right">Rechazadas</th>
                      <th scope="col" className="!text-right">Aprobadas</th>
                      <th scope="col" className="!text-right">
                        % de rechazo
                        <MetricHelp title="% de rechazo">Rechazadas sobre el total de aprobadas y rechazadas.</MetricHelp>
                      </th>
                      <th scope="col" className="!text-right">
                        Evaluadas
                        <MetricHelp title="Evaluadas">
                          Llamadas que evaluó una persona. Las demás muestran el resultado de Qubyt.
                        </MetricHelp>
                      </th>
                      <th scope="col" className="!text-right">No evaluadas</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.rows.map((d) => {
                      const href = `/daily-calls/${d.date}`;
                      const withResult = d.approved + d.rejected;
                      return (
                        <tr key={d.date} className="clickable" onClick={() => router.push(href)}>
                          <td>
                            <Link href={href} onClick={(e) => e.stopPropagation()}>
                              {shortDate(d.date)}
                            </Link>
                          </td>
                          <td className="num !text-right">
                            {int(d.calls)}
                            {d.noResult > 0 && <span className="help block">{int(d.noResult)} sin resultado</span>}
                          </td>
                          <td className="num !text-right">{int(d.rejected)}</td>
                          <td className="num !text-right">{int(d.approved)}</td>
                          <td className="num !text-right">{withResult ? pct((d.rejected / withResult) * 100) : "—"}</td>
                          <td className="num !text-right">{int(d.evaluated)}</td>
                          <td className="num !text-right">{int(d.notEvaluated)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <Pager
                label="Días"
                page={page}
                size={data.pageSize}
                total={data.total}
                onChange={(p) => router.push(`/daily-calls?page=${p}`)}
              />
            </>
          )
        }
      </AsyncView>
    </>
  );
}
