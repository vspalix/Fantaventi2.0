import type { ConstraintReport } from "@/lib/constraints";
import { roleInRange } from "@/lib/constraints";
import { ROLE_LABEL, ROLE_LETTER, type PlayerRole, type RosterRules } from "@/lib/types";

const ROLES: PlayerRole[] = ["GK", "DEF", "MID", "FWD"];

function limits(role: PlayerRole, rules: RosterRules) {
  return role === "GK" ? [rules.gkMin, rules.gkMax] : [rules.outfieldMin, rules.outfieldMax];
}

/** La prima cosa che manca per poter salvare la rosa. */
export function rosterTodo(report: ConstraintReport, rules: RosterRules) {
  if (report.total < rules.squadSize) {
    const missing = rules.squadSize - report.total;
    return missing === 1 ? "Manca 1 calciatore" : `Mancano ${missing} calciatori`;
  }
  const short = ROLES.find((role) => report.roles[role] < limits(role, rules)[0]);
  if (short) return `${ROLE_LABEL[short]}: ne servono almeno ${limits(short, rules)[0]}`;
  const over = ROLES.find((role) => report.roles[role] > limits(role, rules)[1]);
  if (over) return `${ROLE_LABEL[over]}: al massimo ${limits(over, rules)[1]}`;
  if (!report.clubsOk) return "Serve un solo calciatore per club";
  return report.ready ? "Pronta da salvare" : "Controlla la rosa";
}

/** Quanti calciatori per ruolo; toccando un ruolo si vedono solo quelli. */
export function RoleBar({
  report,
  rules,
  roleFocus,
  onRoleFocus,
}: {
  report: ConstraintReport;
  rules: RosterRules;
  roleFocus: PlayerRole | null;
  onRoleFocus: (role: PlayerRole | null) => void;
}) {
  return (
    <div className="role-bar" role="group" aria-label="Calciatori per ruolo">
      {ROLES.map((role) => {
        const [min, max] = limits(role, rules);
        return (
          <button
            key={role}
            type="button"
            data-ok={roleInRange(role, report.roles[role], rules)}
            data-active={roleFocus === role}
            aria-pressed={roleFocus === role}
            aria-label={`${ROLE_LABEL[role]}: ${report.roles[role]}, da ${min} a ${max}`}
            onClick={() => onRoleFocus(roleFocus === role ? null : role)}
          >
            <strong>{ROLE_LETTER[role]} {report.roles[role]}</strong>
            <small>{min}–{max}</small>
          </button>
        );
      })}
    </div>
  );
}
