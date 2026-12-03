"use client";

import { PageHeader } from "@/components/ui/page-header";
import { useSession } from "@/lib/session";

/** Encabezado de las páginas del admin: la empresa como texto, sin selector, solo para Lectura Qubico. */
export function AdminHeader({ title, description, actions }: { title: string; description?: string; actions?: React.ReactNode }) {
  const { user } = useSession();
  return (
    <>
      {/* docs/ux/admin-empresas §4b: el admin ve todas las empresas (sin línea); Lectura Qubico, la suya. El calibrador
          no ve la empresa (23-modulo-de-calibracion). Sin empresa, el aviso lo pone el shell. */}
      {user?.role === "qubico_viewer" && user.company && <p className="help m-0 mb-1">Empresa: {user.company.name}</p>}
      {/* La cuenta de lectura (G13) no ve las acciones del encabezado: todas cambian algo. */}
      <PageHeader title={title} description={description} actions={user?.role === "qubico_viewer" ? undefined : actions} />
    </>
  );
}
