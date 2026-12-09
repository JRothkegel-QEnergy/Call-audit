import { StatusBadge } from "@/components/ui/badges";
import type { PromptVersionStatus } from "@/lib/api/admin-types";

export const PROMPT_STATUS: Record<PromptVersionStatus, [string, "neutral" | "blue" | "ink" | "doubt" | "fail"]> = {
  draft: ["Borrador", "neutral"],
  testing: ["En prueba", "doubt"],
  test_failed: ["Error de prueba", "fail"],
  tested: ["Probada", "blue"],
  active: ["Vigente", "ink"],
  retired: ["Retirada", "neutral"],
};

/** Se activó sin probar y aún no tiene una prueba terminada (27-activar-sin-prueba.md §5). */
export const isUntested = (v: { activatedWithoutTest?: boolean; testedAt: string | null }) => !!v.activatedWithoutTest && !v.testedAt;

export function PromptStatusBadge({ status, untested = false }: { status: PromptVersionStatus; untested?: boolean }) {
  const [label, tone] = PROMPT_STATUS[status];
  return (
    <>
      <StatusBadge tone={tone}>{label}</StatusBadge>
      {untested && <StatusBadge tone="doubt">Sin probar</StatusBadge>}
    </>
  );
}
