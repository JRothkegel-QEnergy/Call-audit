import Link from "next/link";

export function EvaluatorsTabs({ active }: { active: "performance" | "accounts" }) {
  return (
    <div className="tabs" role="tablist">
      <Link href="/evaluators" role="tab" className="tab" aria-selected={active === "performance"}>
        Desempeño
      </Link>
      <Link href="/evaluators/accounts" role="tab" className="tab" aria-selected={active === "accounts"}>
        Cuentas
      </Link>
    </div>
  );
}
