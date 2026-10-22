import { longDay, mrn } from "../format";
import type { PatientSummary } from "../types";

/**
 * The workspace's first decision: which record to review. The rail already
 * carries a compact roster, but opening a patient automatically hid it behind
 * a randomly chosen night. This is the deliberate list the reader picks from.
 */
export function PatientIndex({ patients, onPick }: {
  patients: PatientSummary[];
  onPick: (id: string) => void;
}) {
  const nights = patients.reduce((total, patient) => total + (patient.nights || 0), 0);

  return (
    <section className="panel patient-index" id="patient-index">
      <div className="head">
        <div className="index-title">
          <span className="title">Patients on file</span>
          <span className="sub">
            {patients.length} records · {nights} nights recorded · pick one to open the latest night
          </span>
        </div>
      </div>

      <div className="index-rows">
        {patients.map((patient) => (
          <button
            key={patient.id}
            className="index-row"
            onClick={() => onPick(patient.id)}
          >
            <span className="index-who">
              <b>{patient.label}</b>
              <span>
                {mrn(patient.id)} · {patient.age ?? "?"}{patient.sex ? ` ${patient.sex}` : ""} ·{" "}
                {patient.phc || "no site"}
                {patient.last_on ? ` · last ${longDay(patient.last_on)}` : " · no nights yet"}
              </span>
            </span>
            <span className="index-stat">
              <b>{patient.nights}</b>
              <span>nights</span>
            </span>
            <span className="index-stat">
              <b>{patient.coughs.toLocaleString()}</b>
              <span>coughs</span>
            </span>
            <span className="index-stat index-sounds">
              <b>{patient.sounds.toLocaleString()}</b>
              <span>sounds</span>
            </span>
            <svg className="index-go" width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path d="M9 5.5l6.5 6.5L9 18.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        ))}
      </div>
    </section>
  );
}
