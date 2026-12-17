import { AlertCircle, AlertTriangle, ChevronRight } from "lucide-react";
import type { PresentationIssue } from "@annual/shared";

export function PresentationCheck({
  issues,
  ids,
  jump,
}: {
  issues: PresentationIssue[];
  ids: string[];
  jump?: (id: string) => void;
}) {
  if (!issues.length) return null;
  return (
    <div className="le-checks">
      {issues.map((issue, i) => {
        const { slideId, severity, message } = issue;
        const index = slideId ? ids.indexOf(slideId) : -1;
        const canJump = !!jump && index >= 0;
        return (
          <button
            key={i}
            type="button"
            data-severity={severity}
            disabled={!canJump}
            onClick={() => slideId && jump?.(slideId)}
          >
            {severity === "error" ? <AlertCircle size={18} /> : <AlertTriangle size={18} />}
            <span>
              <strong>
                {index === -1 ? "Презентация" : "Слайд " + (index + 1)} ·{" "}
                {severity === "error" ? "Ошибка" : "Проверьте"}
              </strong>
              {message}
            </span>
            {canJump && <ChevronRight size={16} />}
          </button>
        );
      })}
    </div>
  );
}
