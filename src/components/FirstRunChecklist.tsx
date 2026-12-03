import "../styles/onboarding.css";

/*
 * The first-run checklist — a calm three-step card on the home board for a new
 * member, each step reflecting real state (a holding recorded, an alert set, a
 * question asked). It disappears once all three are done, or on dismiss.
 */

export interface ChecklistStep {
  key: string;
  label: string;
  sub: string;
  done: boolean;
  onAct: () => void;
}

export function FirstRunChecklist({
  steps,
  onDismiss,
}: {
  steps: ChecklistStep[];
  onDismiss: () => void;
}) {
  const done = steps.filter((s) => s.done).length;
  return (
    <section className="frc" aria-label="Getting started">
      <div className="frc-head">
        <div>
          <div className="frc-title">Get set up in three steps</div>
          <div className="frc-sub">{done} of {steps.length} done — Bramwell takes it from there.</div>
        </div>
        <button type="button" className="frc-dismiss" onClick={onDismiss}>
          Dismiss
        </button>
      </div>
      <div className="frc-steps">
        {steps.map((s) => (
          <button
            key={s.key}
            type="button"
            className={`frc-step${s.done ? " done" : ""}`}
            onClick={s.onAct}
            aria-pressed={s.done}
          >
            <span className="frc-box" aria-hidden="true">
              {s.done ? (
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none">
                  <path d="M5 12l4.5 4.5L19 7" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              ) : null}
            </span>
            <span className="frc-ctext">
              <b>{s.label}</b>
              <small>{s.sub}</small>
            </span>
            {!s.done ? <span className="frc-go" aria-hidden="true">→</span> : null}
          </button>
        ))}
      </div>
    </section>
  );
}
