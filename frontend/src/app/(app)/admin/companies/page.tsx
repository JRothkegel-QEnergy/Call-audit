"use client";

import Link from "next/link";
import { Plus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { AdminHeader } from "@/components/admin/admin-header";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { AsyncView, EmptyState } from "@/components/ui/states";
import { api } from "@/lib/api";
import type { Company } from "@/lib/api/admin-types";
import { shortDateTime } from "@/lib/format";
import { useAsync } from "@/lib/use-async";

/** Con más empresas que esto se muestra el buscador (docs/ux/admin-empresas H-03). */
const SEARCH_FROM = 8;
const NAME_MAX = 80;

const ERRORS: Record<string, string> = {
  duplicate_name: "Ya existe una empresa con ese nombre.",
  invalid: "Escribe un nombre válido.",
  not_found: "Esta empresa ya no existe.",
};

const people = (n: number) => `${n} ${n === 1 ? "persona" : "personas"}`;

/** Empresas (docs/ux/admin-empresas/07-especificacion.md §2): listar, crear y renombrar. Sin borrar (fuera de alcance). */
export default function AdminCompaniesPage() {
  const companies = useAsync(() => api.listCompanies(), []);
  const [query, setQuery] = useState("");
  const [creating, setCreating] = useState(false);
  const [renaming, setRenaming] = useState<Company | null>(null);
  const reload = () => void companies.reload({ silent: true });
  const all = companies.data ?? [];
  const rows = query ? all.filter((c) => c.name.toLowerCase().includes(query.toLowerCase())) : all;

  return (
    <>
      <AdminHeader
        title="Empresas"
        description="Agrupan a las personas y las llamadas que ven. El Administrador Qubico ve todas."
        actions={
          <Button variant="primary" onClick={() => setCreating(true)}>
            <Plus size={14} aria-hidden />
            Nueva empresa
          </Button>
        }
      />
      {all.length > SEARCH_FROM && (
        <div className="mb-3">
          <input className="control search w-[240px]" placeholder="Buscar empresa" aria-label="Buscar empresa" value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
      )}
      <AsyncView state={companies} what="las empresas">
        {() =>
          all.length === 0 ? (
            <EmptyState title="Todavía no hay empresas.">
              <Button variant="primary" onClick={() => setCreating(true)}>
                Nueva empresa
              </Button>
            </EmptyState>
          ) : rows.length === 0 ? (
            <EmptyState title="No hay empresas con ese nombre." />
          ) : (
            <div className="overflow-x-auto">
              <table className="tbl">
                <thead>
                  <tr>
                    <th>Nombre</th>
                    <th>Personas</th>
                    <th className="text-right">Llamadas</th>
                    <th>Creada</th>
                    <th>
                      <span className="sr-only">Acciones</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((c) => (
                    <tr key={c.id}>
                      <td className="font-semibold">{c.name}</td>
                      <td>
                        {c.userCount > 0 ? (
                          <Link className="underline" href={`/admin/accounts?company=${encodeURIComponent(c.id)}`}>
                            {people(c.userCount)} →
                          </Link>
                        ) : (
                          people(0)
                        )}
                      </td>
                      <td className="tabular text-right">{c.caseCount.toLocaleString("es-CL")}</td>
                      <td className="tabular">{shortDateTime(c.createdAt)}</td>
                      <td className="text-right">
                        <Button variant="ghost" size="sm" aria-label={`Renombrar ${c.name}`} onClick={() => setRenaming(c)}>
                          Renombrar
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        }
      </AsyncView>

      <NameDialog
        key={creating ? "new-open" : "new"}
        open={creating}
        title="Nueva empresa"
        help="Así la verán las personas de la empresa."
        submitLabel="Crear empresa"
        initial=""
        onClose={() => setCreating(false)}
        onSubmit={async (name) => {
          await api.createCompany(name);
          toast(`Creamos la empresa ${name}. Ahora puedes asignarle personas.`);
          reload();
        }}
        fallback="No pudimos crear la empresa. Intenta de nuevo."
      />
      <NameDialog
        key={renaming?.id ?? "rename"}
        open={!!renaming}
        title={`Renombrar ${renaming?.name ?? ""}`}
        help={
          renaming && renaming.userCount > 0
            ? `Las ${people(renaming.userCount)} de la empresa la verán con el nombre nuevo. Las llamadas y las cuentas no cambian.`
            : "Las llamadas y las cuentas no cambian."
        }
        submitLabel="Guardar nombre"
        initial={renaming?.name ?? ""}
        onClose={() => setRenaming(null)}
        onSubmit={async (name) => {
          if (!renaming || name === renaming.name) return;
          await api.renameCompany(renaming.id, name);
          toast(`Renombramos la empresa a ${name}.`);
          reload();
        }}
        fallback="No pudimos renombrar la empresa. Intenta de nuevo."
      />
    </>
  );
}

function NameDialog({
  open,
  title,
  help,
  submitLabel,
  initial,
  onClose,
  onSubmit,
  fallback,
}: {
  open: boolean;
  title: string;
  help: string;
  submitLabel: string;
  initial: string;
  onClose: () => void;
  onSubmit: (name: string) => Promise<void>;
  fallback: string;
}) {
  const [name, setName] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    const clean = name.trim();
    if (!clean) return setError("Escribe el nombre de la empresa.");
    setBusy(true);
    try {
      await onSubmit(clean);
      setError(null);
      onClose();
    } catch (e) {
      setError(ERRORS[e instanceof Error ? e.message : ""] ?? fallback);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title={title}
      footer={
        <>
          <Button variant="primary" loading={busy} onClick={() => void submit()}>
            {submitLabel}
          </Button>
          <Button onClick={onClose}>Cancelar</Button>
        </>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <label className="field">
          Nombre
          <input
            autoFocus
            onFocus={(e) => e.currentTarget.select()}
            className="control"
            maxLength={NAME_MAX}
            value={name}
            aria-invalid={!!error}
            aria-describedby="company-name-help company-name-error"
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <p id="company-name-help" className="help m-0 mt-1">
          {help}
        </p>
        {error && (
          <span id="company-name-error" className="field-error" role="alert">
            {error}
          </span>
        )}
      </form>
    </Dialog>
  );
}
