"use client";

import {
  Activity,
  BarChart3,
  Building2,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  ClipboardCheck,
  ClipboardList,
  Cpu,
  FileCode2,
  FileDown,
  LineChart,
  UserCog,
  Bell,
  FlaskConical,
  GitCompareArrows,
  History,
  Inbox,
  FileSpreadsheet,
  LayoutDashboard,
  List,
  LogOut,
  PanelLeft,
  ScanSearch,
  SquareCheckBig,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { BrandLogo } from "@/components/brand/logo";
import { DemoDialog } from "@/components/dialogs/demo-dialog";
import type { User } from "@/lib/api/types";
import { cn } from "@/lib/cn";
import { useSession } from "@/lib/session";
import { ownRoleLabel } from "./app-shell";
import { useNavCounts } from "./nav-counts";
import { isRealMode } from "@/lib/api";

interface Item {
  label: string;
  href: string;
  icon: typeof Inbox;
  count?: number;
  alert?: boolean;
  /** Rutas hijas que también marcan el ítem como activo. */
  match?: string[];
  /** Activo solo en su ruta exacta (o en `match`), no en las hijas. */
  exact?: boolean;
}

interface Module {
  id: string;
  title: string;
  items: Item[];
}

export function SidebarNav({
  user,
  collapsed,
  canToggle,
  onToggle,
}: {
  user: User;
  collapsed: boolean;
  canToggle: boolean;
  onToggle: () => void;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const { logout } = useSession();
  const { counts } = useNavCounts();
  const [demoOpen, setDemoOpen] = useState(false);

  // El Supervisor 2 tiene el menú en módulos desplegables (docs/ux/llamadas-diarias §2).
  const modules: Module[] =
    user.role !== "qubico_verifier"
      ? []
      : [
          {
            id: "calibration",
            title: "Módulo de calibración",
            items: [
              // 18-verificador-bandeja-y-revisadas (W1 A): como el evaluador, la bandeja es el inicio.
              {
                label: "Por calibrar",
                href: "/verification",
                // 22, AE8: el mismo portapapeles sin y con check (pendiente / hecho).
                icon: ClipboardList,
                count: counts.verifierPending,
                exact: true,
                match: ["/admin/prompts/"],
              },
              { label: "Calibradas", href: "/verification/reviewed", icon: ClipboardCheck },
              { label: "Resumen", href: "/verification/summary", icon: BarChart3 },
            ],
          },
          {
            id: "operation",
            title: "Módulo de operación",
            items: [{ label: "Llamadas diarias", href: "/daily-calls", icon: CalendarDays, match: ["/calls/"] }],
          },
        ];

  const items: Item[] =
    user.role === "qubico_verifier"
      ? []
      : user.role === "qubico_viewer"
      ? [
          { label: "Estadísticas", href: "/admin/stats", icon: LineChart },
          { label: "Análisis de discrepancias", href: "/admin/discrepancies", icon: ScanSearch },
          { label: "Calidad del servicio", href: "/analysis", icon: BarChart3 },
          { label: "Prompt", href: "/admin/prompts", icon: FileCode2 },
        ]
      : user.role === "qubico_admin"
      ? [
          { label: "Estadísticas", href: "/admin/stats", icon: LineChart },
          // Cambio 16 (D-61): entre Estadísticas y Prompt; nombre largo para no confundirlo con «Discrepancias».
          { label: "Análisis de discrepancias", href: "/admin/discrepancies", icon: ScanSearch },
          // Calidad del servicio (docs/ux/vistas-supervisor, F-3): bajo «Análisis de discrepancias».
          { label: "Calidad del servicio", href: "/analysis", icon: BarChart3 },
          { label: "Procesamiento", href: "/admin/processing", icon: Cpu },
          { label: "Prompt", href: "/admin/prompts", icon: FileCode2 },
          { label: "Cuentas", href: "/admin/accounts", icon: UserCog },
          { label: "Empresas", href: "/admin/companies", icon: Building2 },
          { label: "Reportes diarios", href: "/admin/reports", icon: FileDown },
          { label: "Discrepancias", href: "/discrepancies", icon: GitCompareArrows, match: ["/calls/"] },
          { label: "Seguros", href: "/catalog", icon: FileSpreadsheet },
          { label: "Registro de actividad", href: "/admin/activity", icon: Activity },
        ]
      : user.role === "evaluator"
      ? [
          { label: "Cola", href: "/queue", icon: Inbox, count: counts.queue, match: ["/calls/"] },
          { label: "Mis evaluaciones", href: "/my-reviews", icon: History, count: counts.reopened, alert: true },
        ]
      : [
          { label: "Inicio", href: "/dashboard", icon: LayoutDashboard },
          { label: "Calidad del servicio", href: "/analysis", icon: BarChart3 },
          { label: "Alertas", href: "/alerts", icon: Bell, count: counts.alerts, alert: true },
          { label: "Evaluaciones", href: "/reviews", icon: SquareCheckBig, count: counts.approvals, match: ["/calls/"] },
          // Las vistas antiguas de Ejecutivos, Criterios y Evaluadores no tienen datos todavía: las reemplaza Calidad del
          // servicio y no se muestran (F-3, pedido 2026-11-19). Discrepancias, por ahora, solo para Qubico (D-48).
          { label: "Cola", href: "/queue", icon: List },
          // Cambio 11: solo con el permiso manage_catalog (D-28).
          ...(user.permissions.includes("manage_catalog")
            ? [{ label: "Seguros", href: "/catalog", icon: FileSpreadsheet }]
            : []),
        ];

  const isActive = (it: Item) => {
    if (it.href === "/dashboard") return pathname === "/dashboard";
    if (pathname === it.href || !!it.match?.some((m) => pathname.startsWith(m))) return true;
    return !it.exact && pathname.startsWith(it.href + "/");
  };

  // Al entrar a una página se abre su módulo; los demás quedan como estaban.
  const activeModule = modules.find((m) => m.items.some(isActive))?.id ?? null;
  const [openModules, setOpenModules] = useState<Record<string, boolean>>({});
  const [lastActive, setLastActive] = useState<string | null>(null);
  if (activeModule !== lastActive) {
    setLastActive(activeModule);
    if (activeModule) setOpenModules((s) => ({ ...s, [activeModule]: true }));
  }

  const initials = user.name
    .split(" ")
    .map((p) => p[0])
    .join("")
    .slice(0, 2);
  const roleLabel = user.role === "evaluator" ? "Evaluadora" : ownRoleLabel(user.role);

  const rowClass = cn(
    "relative flex h-9 w-full items-center gap-2.5 rounded-md border-0 bg-transparent px-2.5 text-left font-medium text-neutral-800 no-underline hover:bg-muted",
    collapsed && "justify-center px-0",
  );

  const renderItem = (it: Item) => {
    const active = isActive(it);
    const Icon = it.icon;
    return (
      <Link
        key={it.href}
        href={it.href}
        aria-current={active ? "page" : undefined}
        title={it.label}
        className={cn(rowClass, active && "bg-accent font-semibold text-accent-foreground hover:bg-accent")}
      >
        {active && <span aria-hidden className="absolute -left-2.5 bottom-1.5 top-1.5 w-[3px] rounded-r-sm bg-primary" />}
        <Icon size={18} aria-hidden />
        {!collapsed && <span>{it.label}</span>}
        {!!it.count &&
          (collapsed ? (
            <span aria-hidden className={cn("absolute right-3 top-1.5 h-2 w-2 rounded-full bg-primary", it.alert && "bg-red-700")} />
          ) : (
            <span className={cn("nav-badge", it.alert && "nav-badge-alert")} aria-label={`${it.count} pendientes`}>
              {it.count}
            </span>
          ))}
      </Link>
    );
  };

  return (
    <nav
      aria-label="Navegación principal"
      className="sticky top-0 flex h-screen flex-col gap-0.5 border-r border-border bg-card px-2.5 py-4"
    >
      <div className={cn("flex items-center gap-2.5 px-2 pb-[18px]", collapsed && "justify-center px-0")}>
        {collapsed ? (
          <BrandLogo variant="symbol" height={44} />
        ) : (
          <span className="grid gap-1.5">
            <BrandLogo height={44} />
            <small className="block text-xs text-muted-foreground">Auditoría inteligente de llamadas</small>
          </span>
        )}
      </div>

      {modules.map((m, i) => {
        // Menú colapsado: sin acordeón, todos los íconos con una línea entre módulos.
        if (collapsed)
          return (
            <div key={m.id} className={cn("grid gap-0.5", i > 0 && "mt-1 border-t border-border pt-1")}>
              {m.items.map(renderItem)}
            </div>
          );
        const open = !!openModules[m.id];
        const count = m.items.reduce((n, it) => n + (it.count ?? 0), 0);
        const Chevron = open ? ChevronDown : ChevronRight;
        return (
          <div key={m.id} className="grid gap-0.5">
            <button
              type="button"
              aria-expanded={open}
              aria-controls={`module-${m.id}`}
              onClick={() => setOpenModules((s) => ({ ...s, [m.id]: !open }))}
              className={cn(
                "flex h-9 w-full cursor-pointer items-center gap-1.5 rounded-md border-0 bg-transparent px-2.5 text-left text-xs font-semibold uppercase tracking-wide text-muted-foreground hover:bg-muted",
                !open && m.id === activeModule && "text-foreground",
              )}
            >
              <Chevron size={14} aria-hidden className="flex-none" />
              {m.title}
              {!open && count > 0 && (
                <span className="nav-badge" aria-label={`${count} pendientes`}>
                  {count}
                </span>
              )}
            </button>
            <div id={`module-${m.id}`} hidden={!open}>
              <div className="grid gap-0.5">{m.items.map(renderItem)}</div>
            </div>
          </div>
        );
      })}
      {items.map(renderItem)}

      <div className="mt-auto grid gap-1 border-t border-border pt-3">
        {canToggle && (
          <button type="button" className={rowClass} onClick={onToggle} title={collapsed ? "Expandir menú" : "Colapsar menú"}>
            <PanelLeft size={18} aria-hidden />
            {!collapsed && <span>{collapsed ? "Expandir" : "Colapsar"} menú</span>}
          </button>
        )}
        {!isRealMode && (
          <button type="button" className={rowClass} onClick={() => setDemoOpen(true)} title="Opciones de la demo">
            <FlaskConical size={18} aria-hidden />
            {!collapsed && <span>Opciones de la demo</span>}
          </button>
        )}
        {/* Identidad (no interactiva) separada de la acción de cerrar sesión. */}
        <div className="mt-1 grid gap-1 border-t border-border pt-3">
          <div
            className={cn("flex min-h-11 items-center gap-2.5 px-2.5", collapsed && "justify-center px-0")}
            title={`${user.name} · ${roleLabel}`}
          >
            <span
              aria-hidden
              className="grid h-7 w-7 flex-none place-items-center rounded-full bg-ink-900 text-[11px] font-semibold text-white"
            >
              {initials}
            </span>
            {collapsed ? (
              <span className="sr-only">
                {user.name}, {roleLabel}
              </span>
            ) : (
              <span className="grid min-w-0 flex-1">
                <span className="truncate text-sm font-semibold leading-5 text-neutral-800">{user.name}</span>
                <small className="help truncate">{roleLabel}</small>
              </span>
            )}
          </div>
          <button
            type="button"
            className={rowClass}
            title="Cerrar sesión"
            onClick={async () => {
              await logout();
              router.replace("/login");
            }}
          >
            <LogOut size={18} aria-hidden />
            {!collapsed && <span>Cerrar sesión</span>}
          </button>
        </div>
      </div>
      {!isRealMode && <DemoDialog open={demoOpen} onOpenChange={setDemoOpen} />}
    </nav>
  );
}
