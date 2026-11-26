"use client";

import { useOptimistic, useTransition } from "react";
import { formatMinutes } from "@/lib/format";
import { toggleSessionAction } from "@/server/actions/plan.actions";

export function SessionRow({
  id,
  planId,
  subjectName,
  color,
  minutes,
  completed,
  origin,
  reviewOffsetDays,
  disabled,
}: {
  id: string;
  planId: string;
  subjectName: string;
  color: string;
  minutes: number;
  completed: boolean;
  origin?: "generated" | "rescheduled" | "review";
  reviewOffsetDays?: number | null;
  disabled?: boolean;
}) {
  // Resposta otimista: a marcação muda na hora e o servidor confirma em seguida.
  // Se der erro, o React volta sozinho para o valor real.
  const [isDone, setIsDone] = useOptimistic(completed);
  const [pending, startTransition] = useTransition();

  function onToggle() {
    startTransition(async () => {
      setIsDone(!isDone);
      const fd = new FormData();
      fd.set("sessionId", id);
      fd.set("planId", planId);
      await toggleSessionAction(fd);
    });
  }

  return (
    <div className="flex items-center gap-3 rounded-2xl border border-line bg-white px-4 py-3">
      <button
        type="button"
        onClick={onToggle}
        disabled={disabled || pending}
        aria-label={
          isDone ? `Desmarcar ${subjectName}` : `Concluir ${subjectName}`
        }
        aria-pressed={isDone}
        className={`grid h-7 w-7 shrink-0 place-items-center rounded-full border-2 transition disabled:opacity-70 ${
          isDone
            ? "border-ok bg-ok text-white"
            : "border-royal-300 bg-white text-transparent hover:border-royal-600"
        }`}
      >
        <svg
          viewBox="0 0 24 24"
          width="16"
          height="16"
          fill="none"
          stroke="currentColor"
          strokeWidth="3.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M5 12.5l4.5 4.5L19 7.5" />
        </svg>
      </button>
      <span
        className="h-2.5 w-2.5 shrink-0 rounded-full"
        style={{ background: color }}
        aria-hidden
      />
      <span
        className={`flex-1 text-sm font-medium ${isDone ? "text-ink-soft line-through" : ""}`}
      >
        {subjectName}
        {origin === "rescheduled" && (
          <span className="badge ml-2 bg-gold-100 !px-2 !py-0.5 text-[10px] text-gold-700">
            reorganizada
          </span>
        )}
        {origin === "review" && (
          <span className="badge ml-2 bg-royal-100 !px-2 !py-0.5 text-[10px] text-royal-700">
            revisão {reviewOffsetDays === 1 ? "24h" : `${reviewOffsetDays}d`}
          </span>
        )}
      </span>
      <span className="text-sm tabular-nums text-ink-soft">
        {formatMinutes(minutes)}
      </span>
    </div>
  );
}
