"use client";

/**
 * Observación de calidad (Cambio 23, docs/ux/call-audit/23-observacion-calidad.md): lo que anotó el evaluador de
 * calidad de la empresa en la planilla, destacado sobre el aviso de los hallazgos de Qubyt. Junta el veredicto de la
 * planilla, la observación y el comentario (plegado). Solo la ven supervisor y admin (D-24).
 *
 * Los minutos del texto (5:17, 03:42) llevan el audio a ese punto sin dar play, igual que tocar un turno de la
 * transcripción. Un minuto que pasa la duración, o sin audio, queda como texto.
 */

import { useEffect, useId, useRef, useState } from "react";
import { CallVerdictBadge, SourceBadge } from "@/components/ui/badges";
import type { CallVerdict } from "@/lib/api/types";

const MINUTE = /\b(\d{1,2}):([0-5]\d)\b/g;

/** Texto partido en trozos y minutos (en ms). Exportado para los tests. */
export function splitMinutes(text: string, durationMs: number | null): (string | { label: string; ms: number })[] {
  const out: (string | { label: string; ms: number })[] = [];
  let last = 0;
  for (const m of text.matchAll(MINUTE)) {
    const ms = (Number(m[1]) * 60 + Number(m[2])) * 1000;
    if (durationMs == null || ms > durationMs) continue;
    if (m.index > last) out.push(text.slice(last, m.index));
    out.push({ label: m[0], ms });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export function QualityObservation({
  verdict,
  observation,
  comment,
  durationMs,
  onSeek,
  embedded = false,
}: {
  verdict: CallVerdict | null;
  observation: string | null;
  comment: string | null;
  /** null sin audio: los minutos quedan como texto. */
  durationMs: number | null;
  onSeek: (ms: number) => void;
  /** En la cabecera de la calibración (AE27): sin badge de fuente, veredicto ni comentario, que ya están al lado. */
  embedded?: boolean;
}) {
  const titleId = useId();
  const textId = useId();
  const textRef = useRef<HTMLParagraphElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [clamped, setClamped] = useState(false);

  useEffect(() => {
    const el = textRef.current;
    if (!el) return;
    const check = () => setClamped(el.scrollHeight > el.clientHeight + 1);
    check();
    const ro = new ResizeObserver(check);
    ro.observe(el);
    return () => ro.disconnect();
  }, [observation]);

  if (embedded ? !observation : !verdict && !observation && !comment) return null;

  return (
    <section className={embedded ? "client-note client-note-embedded" : "client-note mt-2"} aria-labelledby={titleId}>
      <div className="flex flex-wrap items-center gap-2">
        <h2 id={titleId} className="client-note-title m-0">
          Observación de calidad
        </h2>
        {!embedded && <SourceBadge source="client" />}
        {!embedded && verdict && <CallVerdictBadge verdict={verdict} />}
      </div>
      {observation && (
        <>
          <p
            ref={textRef}
            id={textId}
            className={expanded ? "client-note-text" : "client-note-text client-note-clamp"}
          >
            «
            {splitMinutes(observation, durationMs).map((part, i) =>
              typeof part === "string" ? (
                part
              ) : (
                <button
                  key={i}
                  type="button"
                  className="client-note-minute"
                  aria-label={`Ir al minuto ${part.label} del audio`}
                  title={`Ir al minuto ${part.label} del audio`}
                  onClick={() => onSeek(part.ms)}
                >
                  {part.label}
                </button>
              ),
            )}
            »
          </p>
          {(clamped || expanded) && (
            <button
              type="button"
              className="client-note-more"
              aria-expanded={expanded}
              aria-controls={textId}
              onClick={() => setExpanded((e) => !e)}
            >
              {expanded ? "Ver menos" : "Ver observación completa"}
            </button>
          )}
        </>
      )}
      {!embedded && comment && (
        <details className="mt-1.5 text-[13px]">
          <summary className="cursor-pointer text-accent-foreground">Comentario en la planilla</summary>
          <p className="m-0 mt-1 rounded-md border border-border bg-card px-2.5 py-1.5">«{comment}»</p>
        </details>
      )}
    </section>
  );
}
