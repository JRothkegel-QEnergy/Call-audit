"use client";

import { AlertTriangle, Plus } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useMemo, useState } from "react";
import { toast } from "sonner";
import { AdminHeader } from "@/components/admin/admin-header";
import { ROLE_LABEL } from "@/components/shell/app-shell";
import { StatusBadge } from "@/components/ui/badges";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { AsyncView, EmptyState, LoadingState } from "@/components/ui/states";
import { api } from "@/lib/api";
import type { Company, UserAccount } from "@/lib/api/admin-types";
import type { Permission, Role } from "@/lib/api/types";
import { shortDateTime } from "@/lib/format";
import { useSession } from "@/lib/session";
import { useAsync } from "@/lib/use-async";

type Status = UserAccount["status"];

const STATUS: Record<Status, [string, "blue" | "neutral" | "ink"]> = {
  active: ["Activo", "blue"],
  invited: ["Invitado", "neutral"],
  invite_expired: ["Invitación vencida", "neutral"],
  deactivated: ["Desactivado", "ink"],
};

const ERRORS: Record<string, string> = {
  self: "No puedes desactivar tu propia cuenta.",
  last_admin: "Debe quedar al menos un Administrador Qubico activo.",
  not_found: "Esta cuenta ya no existe.",
  never_activated: "Esta cuenta nunca se activó: reenvía la invitación en vez de reactivarla.",
  duplicate_email: "Ya existe una cuenta con este correo.",
  admin_has_no_company: "Los Administradores Qubico no tienen empresa: ven todas.",
  company_not_found: "Esa empresa ya no existe. Recarga la página.",
};

/** Filtro de empresa en la URL (?company=): "none" = sin empresa (docs/ux/admin-empresas §3.3). */
const NO_COMPANY = "none";

/** Cuenta no admin, no desactivada y sin empresa: no ve ninguna llamada. */
const blind = (a: UserAccount) => a.role !== "qubico_admin" && !a.company && a.status !== "deactivated";

/** Permiso extra que se puede dar por rol: el resto ya viene incluido en el rol. */
const ROLE_PERMISSION: Partial<Record<Role, [Permission, string]>> = {
  evaluator: ["view_model_io", "Ver prompt y respuesta del modelo"],
  supervisor: ["manage_catalog", "Administrar seguros"],
};

const errorText = (e: unknown, fallback: string) => ERRORS[e instanceof Error ? e.message : ""] ?? fallback;

export default function AdminAccountsPage() {
  return (
    <Suspense fallback={<LoadingState />}>
      <AccountsView />
    </Suspense>
  );
}

function AccountsView() {
  const { user } = useSession();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const companyFilter = params.get("company") ?? "";
  const setCompanyFilter = (value: string) => router.replace(value ? `${pathname}?company=${encodeURIComponent(value)}` : pathname);
  const accounts = useAsync(() => api.listAccounts(), []);
  const companies = useAsync(() => api.listCompanies(), []);
  const [changing, setChanging] = useState<UserAccount | null>(null);
  const [roleFilter, setRoleFilter] = useState<Role | "">("");
  const [statusFilter, setStatusFilter] = useState<Status | "">("");
  const [query, setQuery] = useState("");
  const [inviteOpen, setInviteOpen] = useState(false);
  const [confirm, setConfirm] = useState<UserAccount | null>(null);
  const [toDelete, setToDelete] = useState<UserAccount | null>(null);
  const activeAdmins = (accounts.data ?? []).filter((a) => a.role === "qubico_admin" && a.status === "active").length;
  const reload = () => void accounts.reload({ silent: true });

  const rows = useMemo(
    () =>
      (accounts.data ?? []).filter(
        (a) =>
          (!roleFilter || a.role === roleFilter) &&
          (!statusFilter || a.status === statusFilter) &&
          (!companyFilter ||
            (companyFilter === NO_COMPANY ? a.role !== "qubico_admin" && !a.company : a.company?.id === companyFilter)) &&
          (!query || `${a.name} ${a.email}`.toLowerCase().includes(query.toLowerCase())),
      ),
    [accounts.data, roleFilter, statusFilter, companyFilter, query],
  );

  const blindCount = (accounts.data ?? []).filter(blind).length;

  const setStatus = async (a: UserAccount, status: "active" | "deactivated") => {
    try {
      await api.setUserStatus(a.id, status);
      toast(status === "active" ? "Cuenta reactivada." : "Cuenta desactivada.");
      reload();
    } catch (e) {
      toast(errorText(e, "No pudimos actualizar la cuenta. Intenta de nuevo."));
    }
  };

  // 23 §7 (AE24): baja lógica; el correo queda libre para invitar de nuevo con otro rol.
  const remove = async (a: UserAccount) => {
    try {
      await api.deleteAccount(a.id);
      toast(`Eliminamos la cuenta de ${a.name}. Ya puedes invitar ${a.email} de nuevo.`);
      reload();
    } catch (e) {
      toast(errorText(e, "No pudimos eliminar la cuenta. Intenta de nuevo."));
    }
  };

  return (
    <>
      <AdminHeader
        title="Cuentas"
        description="Personas con acceso a Call Audit y la empresa cuyas llamadas ven."
        actions={
          <Button variant="primary" onClick={() => setInviteOpen(true)}>
            <Plus size={14} aria-hidden />
            Invitar persona
          </Button>
        }
      />
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <input className="control search w-[240px]" placeholder="Buscar por nombre o correo" aria-label="Buscar cuenta" value={query} onChange={(e) => setQuery(e.target.value)} />
        <select className="control" aria-label="Rol" value={roleFilter} onChange={(e) => setRoleFilter(e.target.value as Role | "")}>
          <option value="">Rol: todos</option>
          {(Object.keys(ROLE_LABEL) as Role[]).map((r) => (
            <option key={r} value={r}>
              {ROLE_LABEL[r]}
            </option>
          ))}
        </select>
        <select className="control" aria-label="Estado" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as Status | "")}>
          <option value="">Estado: todos</option>
          {(Object.keys(STATUS) as Status[]).map((s) => (
            <option key={s} value={s}>
              {STATUS[s][0]}
            </option>
          ))}
        </select>
        <select className="control" aria-label="Empresa" value={companyFilter} onChange={(e) => setCompanyFilter(e.target.value)}>
          <option value="">Empresa: todas</option>
          <option value={NO_COMPANY}>Sin empresa</option>
          {(companies.data ?? []).map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </div>
      {blindCount > 0 && (
        <div className="banner banner-warn mb-3" role="status">
          <AlertTriangle size={14} aria-hidden />
          <span>
            <strong>
              {blindCount === 1 ? "1 persona no ve ninguna llamada" : `${blindCount} personas no ven ninguna llamada`}
            </strong>{" "}
            porque no {blindCount === 1 ? "tiene" : "tienen"} empresa.
          </span>
          {companyFilter !== NO_COMPANY && (
            <Button variant="ghost" size="sm" onClick={() => setCompanyFilter(NO_COMPANY)}>
              Ver cuáles
            </Button>
          )}
        </div>
      )}
      <AsyncView state={accounts} what="las cuentas">
        {() =>
          rows.length === 0 ? (
            <EmptyState title="No hay cuentas con estos filtros." />
          ) : (
            <div className="overflow-x-auto">
              <table className="tbl">
                <thead>
                  <tr>
                    <th>Nombre</th>
                    <th>Correo</th>
                    <th>Rol</th>
                    <th>Empresa</th>
                    <th>Estado</th>
                    <th>Permiso extra</th>
                    <th>Último ingreso</th>
                    <th>Creada por</th>
                    <th>
                      <span className="sr-only">Acciones</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((a) => {
                    const self = a.id === user?.id;
                    const extra = ROLE_PERMISSION[a.role];
                    const pending = a.status === "invited" || a.status === "invite_expired";
                    return (
                      <tr key={a.id}>
                        <td className="font-semibold">
                          {a.name}
                          {self && <span className="help ml-1">(tú)</span>}
                        </td>
                        <td>{a.email}</td>
                        <td>{ROLE_LABEL[a.role]}</td>
                        <td>
                          {a.role === "qubico_admin" ? (
                            <span className="help">Todas (administrador)</span>
                          ) : (
                            <span className="inline-flex items-center gap-2">
                              {a.company ? (
                                a.company.name
                              ) : (
                                <span className="inline-flex items-center gap-1.5">
                                  <StatusBadge tone="doubt">Sin empresa</StatusBadge>
                                  {a.status !== "deactivated" && <span className="help">No ve llamadas</span>}
                                </span>
                              )}
                              <Button
                                variant="ghost"
                                size="sm"
                                aria-label={`${a.company ? "Cambiar empresa de" : "Asignar empresa a"} ${a.name}`}
                                onClick={() => setChanging(a)}
                              >
                                {a.company ? "Cambiar" : "Asignar"}
                              </Button>
                            </span>
                          )}
                        </td>
                        <td>
                          <StatusBadge tone={STATUS[a.status][1]}>{STATUS[a.status][0]}</StatusBadge>
                        </td>
                        <td>
                          {extra ? (
                            <label className="flex items-center gap-1.5">
                              <input
                                type="checkbox"
                                aria-label={`${extra[1]}: ${a.name}`}
                                checked={a.permissions.includes(extra[0])}
                                onChange={async (e) => {
                                  await api.setAccountPermissions(a.id, e.target.checked ? [extra[0]] : []);
                                  toast(`Permiso actualizado para ${a.name}.`);
                                  reload();
                                }}
                              />
                              {extra[1]}
                            </label>
                          ) : (
                            <span className="help">Todo incluido en el rol</span>
                          )}
                        </td>
                        <td className="tabular">{a.lastLoginAt ? shortDateTime(a.lastLoginAt) : "—"}</td>
                        <td>{a.createdBy}</td>
                        <td className="text-right">
                          <span className="inline-flex gap-1">
                            {pending && (
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={async () => {
                                  await api.resendInvite(a.id);
                                  toast(`Reenviamos la invitación a ${a.email}.`);
                                  reload();
                                }}
                              >
                                Reenviar invitación
                              </Button>
                            )}
                            {a.status === "active" && !self && (
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={async () => {
                                  await api.sendPasswordReset(a.id);
                                  toast(`Enviamos a ${a.email} un enlace para crear una contraseña nueva.`);
                                }}
                              >
                                Restablecer contraseña
                              </Button>
                            )}
                            {!self &&
                              (a.status === "deactivated" ? (
                                <Button variant="ghost" size="sm" onClick={() => void setStatus(a, "active")}>
                                  Reactivar
                                </Button>
                              ) : (
                                <Button variant="ghost" size="sm" className="text-destructive" onClick={() => setConfirm(a)}>
                                  {pending ? "Revocar invitación" : "Desactivar"}
                                </Button>
                              ))}
                            {(() => {
                              const lastAdmin = a.role === "qubico_admin" && a.status === "active" && activeAdmins <= 1;
                              const why = self ? "No puedes eliminar tu propia cuenta." : lastAdmin ? ERRORS.last_admin : undefined;
                              return (
                                <span title={why}>
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    className="text-destructive"
                                    disabled={!!why}
                                    onClick={() => setToDelete(a)}
                                  >
                                    Eliminar
                                  </Button>
                                </span>
                              );
                            })()}
                          </span>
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
      <p className="help mt-2">
        Para cambiar el rol de alguien, elimina su cuenta e invítalo de nuevo con el mismo correo y el rol correcto. Cambiar
        la empresa de un supervisor no mueve a sus evaluadores. Cada acción queda en el Registro de actividad.
      </p>

      <CompanyDialog
        key={changing?.id ?? "none"}
        account={changing}
        companies={companies.data ?? []}
        onClose={() => setChanging(null)}
        onDone={(a, company) => {
          setChanging(null);
          toast(company ? `${a.name} ahora es de ${company.name}.` : `${a.name} quedó sin empresa: no verá llamadas.`);
          reload();
          void companies.reload({ silent: true });
        }}
      />

      <Dialog
        open={!!confirm}
        onOpenChange={(o) => !o && setConfirm(null)}
        title={confirm?.role === "qubico_admin" ? `¿Desactivar a ${confirm.name}?` : `¿Desactivar la cuenta de ${confirm?.name ?? ""}?`}
        description={
          <p className="m-0">
            {confirm?.role === "qubico_admin"
              ? "No podrá ingresar. Debe quedar al menos un Administrador Qubico activo."
              : "No podrá ingresar. Sus evaluaciones se conservan y sus casos en evaluación vuelven a la cola."}
          </p>
        }
        footer={
          <>
            <Button
              variant="destructive"
              autoFocus
              onClick={() => {
                const a = confirm!;
                setConfirm(null);
                void setStatus(a, "deactivated");
              }}
            >
              Desactivar cuenta
            </Button>
            <Button onClick={() => setConfirm(null)}>Cancelar</Button>
          </>
        }
      />
      <Dialog
        open={!!toDelete}
        onOpenChange={(o) => !o && setToDelete(null)}
        title={`¿Eliminar a ${toDelete?.name ?? ""}?`}
        description={
          <p className="m-0">
            Su historial (calibraciones, evaluaciones, registro de actividad) se conserva con su nombre. Sus llamadas
            pendientes vuelven a Sin asignar. Podrás crear otra cuenta con el mismo correo.
          </p>
        }
        footer={
          <>
            <Button autoFocus onClick={() => setToDelete(null)}>
              Cancelar
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                const a = toDelete!;
                setToDelete(null);
                void remove(a);
              }}
            >
              Eliminar cuenta
            </Button>
          </>
        }
      />
      <InviteDialog
        companies={companies.data ?? []}
        open={inviteOpen}
        onOpenChange={setInviteOpen}
        onDone={(email) => {
          setInviteOpen(false);
          toast(`Enviamos la invitación a ${email}.`);
          reload();
          void companies.reload({ silent: true });
        }}
      />
    </>
  );
}

const firstName = (name: string) => name.split(" ")[0];

/** Cambiar / asignar empresa con confirmación (§3.2, decisión 2 A): no se guarda al mover el select. */
function CompanyDialog({
  account,
  companies,
  onClose,
  onDone,
}: {
  account: UserAccount | null;
  companies: Company[];
  onClose: () => void;
  onDone: (a: UserAccount, company: Company | null) => void;
}) {
  const current = account?.company?.id ?? "";
  const [value, setValue] = useState(current);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!account) return null;
  const who = firstName(account.name);
  const save = async () => {
    setBusy(true);
    try {
      await api.setAccountCompany(account.id, value === NO_COMPANY ? null : value);
      onDone(account, companies.find((c) => c.id === value) ?? null);
    } catch (e) {
      setError(errorText(e, "No pudimos cambiar la empresa. Intenta de nuevo."));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={account.company ? `Cambiar empresa de ${account.name}` : `Asignar empresa a ${account.name}`}
      description={<p className="m-0">{who} verá solo las llamadas de la empresa que elijas.</p>}
      footer={
        <>
          <Button variant="primary" loading={busy} disabled={value === current || !value} onClick={() => void save()}>
            Guardar empresa
          </Button>
          <Button onClick={onClose}>Cancelar</Button>
        </>
      }
    >
      {companies.length === 0 ? (
        <p className="m-0">
          Todavía no hay empresas.{" "}
          <Link className="underline" href="/admin/companies">
            Crear una en Empresas
          </Link>
        </p>
      ) : (
        <label className="field">
          Empresa
          <select className="control" value={value} onChange={(e) => setValue(e.target.value)}>
            {!current && <option value="">Elige una empresa</option>}
            {companies.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
            {current && <option value={NO_COMPANY}>Sin empresa (no verá llamadas)</option>}
          </select>
        </label>
      )}
      {account.role === "supervisor" && account.company && (
        <p className="help m-0">
          Sus evaluadores siguen en {account.company.name}. Cámbialos uno por uno si corresponde.
        </p>
      )}
      {value === NO_COMPANY && (
        <p className="m-0 font-medium">{who} no verá ninguna llamada hasta que le asignes una empresa.</p>
      )}
      {error && (
        <span className="field-error" role="alert">
          {error}
        </span>
      )}
    </Dialog>
  );
}

/** Última empresa elegida al invitar, durante la sesión (H-05). */
let lastInviteCompany = "";

function InviteDialog({
  companies,
  open,
  onOpenChange,
  onDone,
}: {
  companies: Company[];
  open: boolean;
  onOpenChange: (o: boolean) => void;
  onDone: (email: string) => void;
}) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Role>("evaluator");
  const [extra, setExtra] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmAdmin, setConfirmAdmin] = useState(false);
  const [picked, setPicked] = useState("");
  // Una sola empresa: preseleccionada. Varias: la última usada en la sesión o ninguna, para elegir a conciencia.
  const companyId =
    picked || (companies.length === 1 ? companies[0].id : companies.some((c) => c.id === lastInviteCompany) ? lastInviteCompany : "");
  const needsCompany = role !== "qubico_admin";

  const submit = async () => {
    setBusy(true);
    try {
      const perm = ROLE_PERMISSION[role];
      await api.inviteUser({
        name: name.trim(),
        email: email.trim(),
        role,
        permissions: perm && extra ? [perm[0]] : [],
        ...(needsCompany ? { companyId } : {}),
      });
      if (needsCompany) lastInviteCompany = companyId;
      setPicked("");
      const sent = email.trim();
      setName("");
      setEmail("");
      setRole("evaluator");
      setExtra(false);
      setError(null);
      setConfirmAdmin(false);
      onDone(sent);
    } catch (e) {
      setConfirmAdmin(false);
      setError(errorText(e, "No pudimos enviar la invitación. Intenta de nuevo."));
    } finally {
      setBusy(false);
    }
  };

  const perm = ROLE_PERMISSION[role];
  return (
    <>
      <Dialog
        open={open && !confirmAdmin}
        onOpenChange={onOpenChange}
        title="Invitar persona"
        description={<p className="m-0">Le enviaremos un correo con un enlace para activar su cuenta. El enlace vence en 72 horas.</p>}
        footer={
          <>
            <Button
              variant="primary"
              loading={busy}
              disabled={needsCompany && companies.length === 0}
              onClick={() => {
                if (!name.trim()) return setError("Escribe el nombre de la persona.");
                if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())) return setError("Escribe un correo válido, por ejemplo nombre@empresa.cl.");
                if (needsCompany && !companyId) return setError("Elige la empresa de la persona.");
                setError(null);
                if (role === "qubico_admin") setConfirmAdmin(true);
                else void submit();
              }}
            >
              Enviar correo
            </Button>
            <Button onClick={() => onOpenChange(false)}>Cancelar</Button>
          </>
        }
      >
        <label className="field">
          Nombre
          <input autoFocus className="control" value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="field">
          Correo corporativo
          <input className="control" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <fieldset className="m-0 rounded-md border border-border px-3 py-2">
          <legend className="px-1 text-[13px] font-medium">Rol</legend>
          {(["evaluator", "supervisor", "qubico_admin", "qubico_viewer", "qubico_verifier"] as Role[]).map((r) => (
            <label key={r} className="flex items-center gap-2">
              <input
                type="radio"
                name="role"
                checked={role === r}
                onChange={() => {
                  setRole(r);
                  setExtra(false);
                }}
              />{" "}
              {ROLE_LABEL[r]}
            </label>
          ))}
        </fieldset>
        {needsCompany ? (
          companies.length === 0 ? (
            <p className="m-0">
              Empresa: todavía no hay empresas.{" "}
              <Link className="underline" href="/admin/companies">
                Crea una en Empresas
              </Link>
            </p>
          ) : (
            <label className="field">
              Empresa
              <select className="control" value={companyId} onChange={(e) => setPicked(e.target.value)}>
                {!companyId && <option value="">Elige una empresa</option>}
                {companies.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
          )
        ) : (
          <p className="help m-0">Empresa: ve todas las empresas.</p>
        )}
        {perm && (
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={extra} onChange={(e) => setExtra(e.target.checked)} /> {perm[1]}
          </label>
        )}
        {error && (
          <span className="field-error" role="alert">
            {error}
          </span>
        )}
      </Dialog>
      <Dialog
        open={confirmAdmin}
        onOpenChange={setConfirmAdmin}
        title={`¿Invitar a ${name.trim()} como Administrador Qubico?`}
        description={<p className="m-0">Tendrá acceso a cuentas, prompt, seguros y estadísticas.</p>}
        footer={
          <>
            <Button variant="primary" loading={busy} autoFocus onClick={() => void submit()}>
              Enviar correo
            </Button>
            <Button onClick={() => setConfirmAdmin(false)}>Cancelar</Button>
          </>
        }
      />
    </>
  );
}
