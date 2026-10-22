import { motion } from "motion/react";

import { VIEWS } from "../constants";
import type { ViewName } from "../types";
import { scrollToSection } from "../ui/scroll";

const TARGET: Record<ViewName, string> = {
  overview: "record-top",
  timeline: "strip-card",
  findings: "findings",
  evidence: "evidence-panel",
};

export function ViewTabs({ view, onChange }: {
  view: ViewName;
  onChange: (view: ViewName) => void;
}) {
  return (
    <nav className="view-tabs" aria-label="Dashboard views">
      {VIEWS.map((entry) => (
        <button
          key={entry.id}
          className="view-tab"
          aria-current={view === entry.id ? "page" : undefined}
          onClick={() => {
            onChange(entry.id);
            scrollToSection(TARGET[entry.id]);
          }}
        >
          {entry.label}
          {view === entry.id ? (
            <motion.span
              className="view-tab-ink"
              layoutId="view-tab-ink"
              transition={{ type: "spring", stiffness: 520, damping: 42, mass: 0.7 }}
            />
          ) : null}
        </button>
      ))}
    </nav>
  );
}
