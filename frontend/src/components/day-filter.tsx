"use client";

import { X } from "lucide-react";
import { useState } from "react";
import { shortDate } from "@/lib/format";

/** Día de la URL (?date=); lo que no sea una fecha se ignora. */
export const dayParam = (value: string | null) => (value && /^20\d{2}-\d{2}-\d{2}$/.test(value) ? value : undefined);

/** Filtro por fecha de la llamada (docs/ux/reporte-diario §4). El valor vive en la URL, igual que en CallSearch. */
export function DayFilter({ value, onChange }: { value?: string; onChange: (next: string | null) => void }) {
  const [text, setText] = useState(value ?? "");
  const [urlValue, setUrlValue] = useState(value);
  if (urlValue !== value) {
    setUrlValue(value);
    setText(value ?? "");
  }
  return (
    <>
      <label className="inline-flex items-center gap-2 text-[13px] font-medium">
        Día de la llamada
        <input
          type="date"
          className="control"
          value={text}
          onChange={(e) => {
            const next = e.target.value;
            setText(next);
            // Al escribir el año, el campo pasa por fechas como 0002-10-01: no se filtra hasta que esté completo.
            if (!next || dayParam(next)) onChange(next || null);
          }}
        />
      </label>
      {value && (
        <span className="chip">
          Día: {shortDate(value)}
          <button type="button" aria-label="Quitar filtro de día" onClick={() => onChange(null)}>
            <X size={14} aria-hidden />
          </button>
        </span>
      )}
    </>
  );
}
