"use client";

import { Download, TriangleAlert, Upload } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { AdminHeader } from "@/components/admin/admin-header";
import { StatusBadge } from "@/components/ui/badges";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { AsyncView, EmptyState } from "@/components/ui/states";
import { api } from "@/lib/api";
import type { Company, ReportPreview, ReportVersion } from "@/lib/api/admin-types";
import { int, plural, shortDate, shortDateTime } from "@/lib/format";
import { useAsync } from "@/lib/use-async";

const versionName = (n: number) => String(n).padStart(2, "0");
const calls = (n: number) => plural(n, "llamada", "llamadas");

/** Reportes diarios (docs/ux/reporte-diario/07-especificacion.md): uno por día de llamadas, solo el admin Qubico. */
export default function ReportsPage() {
  return (
    <Suspense>
      <ReportsView />
    </Suspense>
  );
}

function ReportsView() {
  const router = useRouter();
  const params = useSearchParams();
  const companies = useAsync(() => api.listCompanies(), []);
  return (
    <>
      <AdminHeader title="Reportes diarios" description="Un reporte por cada día de llamadas. Generarlo no lo envía a la empresa." />
      <AsyncView state={companies} what="los reportes">
        {(all) => {
          const company = all.find((c) => c.id === params.get("company")) ?? all.find((c) => c.caseCount > 0) ?? all[0];
          if (!company) return <EmptyState title="Todavía no hay empresas." />;
          return (
            <>
              {all.length > 1 && (
                <label className="mb-3 inline-flex items-center gap-2 text-[13px] font-medium">
                  Empresa
                  <select
                    className="control"
                    value={company.id}
                    onChange={(e) => router.replace(`/admin/reports?company=${encodeURIComponent(e.target.value)}`)}
                  >
                    {all.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <DayList key={company.id} company={company} />
            </>
          );
        }}
      </AsyncView>
    </>
  );
}

function DayList({ company }: { company: Company }) {
  const days = useAsync(() => api.listReportDays(company.id), [company.id]);
  const [openDay, setOpenDay] = useState<string | null>(null);
  return (
    <>
      <AsyncView state={days} what="los reportes">
        {(rows) =>
          rows.length === 0 ? (
            <EmptyState title="Esta empresa todavía no tiene llamadas." />
          ) : (
            <div className="overflow-x-auto">
              <table className="tbl">
                <thead>
                  <tr>
                    <th>Fecha de llamadas</th>
                    <th className="text-right">Llamadas</th>
                    <th>Reporte</th>
                    <th>
                      <span className="sr-only">Acciones</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((d) => {
                    const action = d.latestVersion ? "Ver reporte" : "Generar reporte";
                    return (
                      <tr key={d.date}>
                        <td className="tabular font-semibold">{shortDate(d.date)}</td>
                        <td className="tabular text-right">{int(d.calls)}</td>
                        <td>
                          <span className="inline-flex items-center gap-2">
                            {d.latestVersion ? `Versión ${versionName(d.latestVersion)}` : "Sin generar"}
                            {d.hasChanges && <StatusBadge tone="doubt">Hay cambios</StatusBadge>}
                          </span>
                        </td>
                        <td className="text-right">
                          <Button size="sm" aria-label={`${action} del ${shortDate(d.date)}`} onClick={() => setOpenDay(d.date)}>
                            {action}
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )
        }
      </AsyncView>
      {openDay && (
        <DayDialog
          key={openDay}
          company={company}
          date={openDay}
          onClose={() => setOpenDay(null)}
          onGenerated={() => void days.reload({ silent: true })}
        />
      )}
    </>
  );
}

function DayDialog({ company, date, onClose, onGenerated }: { company: Company; date: string; onClose: () => void; onGenerated: () => void }) {
  const preview = useAsync(() => api.getReportPreview(company.id, date), [company.id, date]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const day = shortDate(date);
  const data = preview.data;
  const last = data?.versions[0]?.version;

  const generate = async () => {
    setBusy(true);
    setError(null);
    try {
      const created = await api.generateReport(company.id, date);
      toast(`Generamos la versión ${versionName(created.version)} del ${day}. Ya puedes descargarla.`);
    } catch (e) {
      const code = e instanceof Error ? e.message : "";
      if (code === "version_conflict") setError("Otra persona acaba de generar este reporte. Mira la versión nueva.");
      else if (code === "no_calls") setError("Este día ya no tiene llamadas.");
      else if (code !== "no_changes") setError("No pudimos generar el reporte. Intenta de nuevo.");
    }
    await preview.reload({ silent: true });
    onGenerated();
    setBusy(false);
  };

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`Reporte del ${day} · ${company.name}`}
      width={640}
      footer={
        <>
          {data?.hasChanges && (
            <Button variant="primary" loading={busy} onClick={() => void generate()}>
              {last ? `Generar versión ${versionName(last + 1)}` : `Generar reporte del ${day}`}
            </Button>
          )}
          <Button onClick={onClose}>Cerrar</Button>
        </>
      }
    >
      <AsyncView state={preview} what="el reporte">
        {(p) => <DayTabs data={p} company={company} onUploaded={() => preview.reload({ silent: true })} />}
      </AsyncView>
      {error && (
        <span className="field-error" role="alert">
          {error}
        </span>
      )}
    </Dialog>
  );
}

const TABS = [
  ["summary", "Resumen"],
  ["criteria", "Rechazos por criterio"],
] as const;
type Tab = (typeof TABS)[number][0];

/** Pestañas del diálogo del día (§3.2): siempre abre en Resumen. */
function DayTabs({ data, company, onUploaded }: { data: ReportPreview; company: Company; onUploaded: () => Promise<unknown> }) {
  const [tab, setTab] = useState<Tab>("summary");
  const refs = useRef<Record<Tab, HTMLButtonElement | null>>({ summary: null, criteria: null });
  const move = (step: number) => {
    const i = TABS.findIndex(([k]) => k === tab);
    const next = TABS[(i + step + TABS.length) % TABS.length][0];
    setTab(next);
    refs.current[next]?.focus();
  };
  return (
    <>
      <div
        className="tabs"
        role="tablist"
        aria-label="Vistas del reporte"
        onKeyDown={(e) => {
          if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
            e.preventDefault();
            move(e.key === "ArrowRight" ? 1 : -1);
          }
        }}
      >
        {TABS.map(([k, label]) => (
          <button
            key={k}
            ref={(el) => {
              refs.current[k] = el;
            }}
            id={`report-tab-${k}`}
            type="button"
            role="tab"
            className="tab"
            aria-selected={tab === k}
            aria-controls={`report-panel-${k}`}
            tabIndex={tab === k ? 0 : -1}
            onClick={() => setTab(k)}
          >
            {label}
          </button>
        ))}
      </div>
      <div id={`report-panel-${tab}`} role="tabpanel" aria-labelledby={`report-tab-${tab}`}>
        {tab === "summary" ? (
          <DaySummary data={data} company={company} onUploaded={onUploaded} />
        ) : (
          <CriteriaRejections data={data} />
        )}
      </div>
    </>
  );
}

/** Entero; «<1 %» si hay algo pero no alcanza al 1 %. */
const share = (part: number, total: number) => {
  const value = (part / total) * 100;
  return value > 0 && value < 1 ? "<1 %" : `${Math.round(value)} %`;
};

/** Rechazos por criterio del día (§3.2), con los mismos datos del Resumen. */
function CriteriaRejections({ data }: { data: ReportPreview }) {
  const evaluated = data.approved + data.rejected;
  const missing = data.calls - data.reviewed;
  if (evaluated === 0) return <EmptyState title="Todavía no hay llamadas evaluadas este día." />;
  if (data.rejected === 0) return <EmptyState title="Ninguna llamada fue rechazada este día." />;
  const rows = data.criteria
    .filter((c) => c.rejected > 0)
    .sort((a, b) => b.rejected - a.rejected || a.criterionId - b.criterionId);
  const rest = data.criteria.length - rows.length;
  const onlyOne = data.criteria.reduce((sum, c) => sum + c.only, 0);
  return (
    <div className="grid gap-3">
      <p className="m-0">
        {int(data.rejected)} de {int(evaluated)} {evaluated === 1 ? "llamada evaluada" : "llamadas evaluadas"}{" "}
        {data.rejected === 1 ? "fue rechazada" : "fueron rechazadas"} ({share(data.rejected, evaluated)}).
        <span className="block">
          {int(onlyOne)} {onlyOne === 1 ? "tiene" : "tienen"} un solo criterio incumplido.
        </span>
      </p>
      {missing > 0 && (
        <div className="banner banner-warn">
          <TriangleAlert size={16} aria-hidden className="flex-none" />
          <span>
            Falta que una persona evalúe {calls(missing)}. Mientras tanto, estas cifras usan la evaluación de Qubyt.
          </span>
        </div>
      )}
      <div className="overflow-x-auto">
        <table className="tbl">
          <caption className="sr-only">Rechazos por criterio del {shortDate(data.date)}</caption>
          <thead>
            <tr>
              <th>Criterio</th>
              <th className="text-right">Rechazos</th>
              <th className="text-right">%</th>
              <th className="text-right">Único motivo</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((c) => {
              const label = `C${String(c.criterionId).padStart(2, "0")}${c.description ? ` · ${c.description}` : ""}`;
              return (
                <tr key={c.criterionId}>
                  <td className="whitespace-normal">
                    <span className="line-clamp-2" title={label}>
                      {label}
                    </span>
                  </td>
                  <td className="tabular text-right">{int(c.rejected)}</td>
                  <td className="tabular text-right">{share(c.rejected, evaluated)}</td>
                  <td className="tabular text-right">{int(c.only)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="help m-0">
        {rest > 0 && (
          <span className="block">
            {rest === 1 ? "El otro criterio no tiene rechazos." : `Los otros ${rest} criterios no tienen rechazos.`}
          </span>
        )}
        Una llamada rechazada puede incumplir varios criterios.
      </p>
    </div>
  );
}

function DaySummary({ data, company, onUploaded }: { data: ReportPreview; company: Company; onUploaded: () => Promise<unknown> }) {
  const missing = data.calls - data.reviewed;
  const last = data.versions[0];
  const figures: [string, number, string?][] = [
    ["Aprobadas", data.approved],
    ["Rechazadas", data.rejected],
    ["Sin evaluar", data.notEvaluated, data.notEvaluated > 0 ? "Qubyt no pudo evaluarlas. No van en el Excel." : undefined],
  ];
  return (
    <div className="grid gap-3">
      <p className="m-0">
        {calls(data.calls)} · {plural(data.reviewed, "evaluada", "evaluadas")} por una persona
      </p>
      <dl className="m-0 grid grid-cols-1 gap-2 sm:grid-cols-3">
        {figures.map(([label, value, help]) => (
          <div key={label} className="summary-box">
            <dt>{label}</dt>
            <dd className="tabular m-0 text-lg font-semibold">{int(value)}</dd>
            {help && <dd className="help m-0">{help}</dd>}
          </div>
        ))}
      </dl>
      {missing > 0 && (
        <div className="banner banner-warn">
          <TriangleAlert size={16} aria-hidden className="flex-none" />
          <span>
            Falta que una persona evalúe {calls(missing)}. Mientras tanto, el reporte usa la evaluación de Qubyt.
          </span>
        </div>
      )}
      {last && (
        <>
          <p className="m-0" role="status">
            {data.hasChanges ? "Hay cambios" : "Nada cambió"} desde la versión {versionName(last.version)}.
          </p>
          <section aria-label="Versiones">
            <h3 className="m-0 mb-1 text-sm font-semibold">Versiones</h3>
            <ul className="m-0 grid list-none gap-1 p-0">
              {data.versions.map((v) => (
                <VersionRow key={v.id} version={v} company={company} missing={missing} hasChanges={data.hasChanges} onUploaded={onUploaded} />
              ))}
            </ul>
          </section>
        </>
      )}
    </div>
  );
}

interface VersionRowProps {
  version: ReportVersion;
  company: Company;
  missing: number;
  hasChanges: boolean;
  onUploaded: () => Promise<unknown>;
}

/** Una versión, con su descarga y la subida al SFTP (§3.1). La confirmación va aquí mismo, no en otro diálogo. */
function VersionRow({ version: v, company, missing, hasChanges, onUploaded }: VersionRowProps) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const uploadButton = useRef<HTMLButtonElement>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const downloadButton = useRef<HTMLButtonElement>(null);
  const name = versionName(v.version);

  useEffect(() => {
    if (confirming) cancelButton.current?.focus();
  }, [confirming]);

  const upload = async () => {
    setBusy(true);
    setFailed(false);
    try {
      await api.uploadReport(v.id);
      toast(`Subimos la versión ${name} al SFTP de ${company.name}.`);
      await onUploaded();
      setConfirming(false);
      downloadButton.current?.focus();
    } catch {
      setFailed(true);
    }
    setBusy(false);
  };

  return (
    <li className="grid gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="tabular">
          Versión {name} · {shortDateTime(v.createdAt)} · {v.createdBy} · {calls(v.callCount)}
          {v.uploadedAt && (
            <span className="help block">
              Subida al SFTP · {shortDateTime(v.uploadedAt)} · {v.uploadedBy}
            </span>
          )}
        </span>
        <span className="inline-flex gap-2">
          {v.canUpload && (
            <Button
              ref={uploadButton}
              size="sm"
              aria-label={`Subir al SFTP la versión ${name}`}
              aria-expanded={confirming}
              disabled={confirming}
              onClick={() => setConfirming(true)}
            >
              <Upload size={14} aria-hidden />
              Subir al SFTP
            </Button>
          )}
          <Button ref={downloadButton} size="sm" aria-label={`Descargar la versión ${name}`} onClick={() => void download(v.id)}>
            <Download size={14} aria-hidden />
            Descargar
          </Button>
        </span>
      </div>
      {confirming && (
        <div className="banner banner-warn" role="group" aria-label={`Subir la versión ${name} al SFTP`}>
          <TriangleAlert size={16} aria-hidden className="flex-none" />
          <div className="grid gap-2">
            <span>
              {company.name} verá este archivo apenas se suba: <span className="break-all">{v.fileName}</span>
              {missing > 0 && <span className="block">Falta que una persona evalúe {calls(missing)}.</span>}
              {hasChanges && <span className="block">Hay cambios desde esta versión.</span>}
            </span>
            <span className="flex flex-wrap gap-2">
              <Button size="sm" variant="primary" loading={busy} onClick={() => void upload()}>
                {busy ? "Subiendo…" : `Subir versión ${name}`}
              </Button>
              <Button
                ref={cancelButton}
                size="sm"
                disabled={busy}
                onClick={() => {
                  setConfirming(false);
                  setFailed(false);
                  // El botón vuelve a estar activo en el siguiente render.
                  requestAnimationFrame(() => uploadButton.current?.focus());
                }}
              >
                Cancelar
              </Button>
            </span>
            {failed && (
              <span className="field-error" role="alert">
                No pudimos subir el reporte al SFTP. Intenta de nuevo.
              </span>
            )}
          </div>
        </div>
      )}
    </li>
  );
}

async function download(reportId: string) {
  try {
    const { blob, filename } = await api.downloadReport(reportId);
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  } catch {
    toast("No pudimos descargar el reporte. Intenta de nuevo.");
  }
}
