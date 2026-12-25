import { useCallback, useEffect, useRef } from "react";

import { api, ApiError } from "../api";
import type { Action, State } from "../state/store";
import { scrollToSection } from "../ui/scroll";
import type { CaseData, PatientDetail, ViewName } from "../types";

export interface OpenRecordOptions {
  patientId?: string;
  caseId?: string;
  date?: string;
  reveal?: boolean;
  view?: ViewName;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const errorText = (error: unknown): string =>
  error instanceof ApiError || error instanceof Error ? error.message : "Something went wrong.";

export function useDashboard(
  state: State,
  dispatch: React.Dispatch<Action>,
  hydrated = false,
) {
  const seq = useRef(0);
  const patientRef = useRef<PatientDetail | null>(null);
  const caseRef = useRef<CaseData | null>(null);
  const selectedRef = useRef<string | null>(null);
  // A calendar day can be hovered before it is clicked. Keep the fetched night
  // here so the click does not start from zero, and share in-flight requests so
  // a hover followed quickly by a click only asks the server once.
  const caseCache = useRef(new Map<string, CaseData>());
  const caseRequests = useRef(new Map<string, Promise<CaseData>>());
  patientRef.current = state.patient;
  caseRef.current = state.caseData;
  selectedRef.current = state.selectedId;

  const fetchCase = useCallback((caseId: string): Promise<CaseData> => {
    const cached = caseCache.current.get(caseId);
    if (cached) return Promise.resolve(cached);
    const pending = caseRequests.current.get(caseId);
    if (pending) return pending;
    const request = api
      .getCase(caseId)
      .then((caseData) => {
        caseCache.current.set(caseId, caseData);
        caseRequests.current.delete(caseId);
        return caseData;
      })
      .catch((error) => {
        caseRequests.current.delete(caseId);
        throw error;
      });
    caseRequests.current.set(caseId, request);
    return request;
  }, []);

  const prefetchNight = useCallback(
    (caseId: string) => {
      if (caseId === caseRef.current?.id) return;
      if (caseCache.current.has(caseId) || caseRequests.current.has(caseId)) return;
      void fetchCase(caseId).catch(() => {
        /* a failed prefetch is silent; the click will retry and report it */
      });
    },
    [fetchCase],
  );

  const openCase = useCallback(
    async (caseData: CaseData, patient: PatientDetail | null, view?: ViewName) => {
      dispatch({ type: "OPEN_CASE", caseData, patient });
      history.replaceState(null, "", `?case=${caseData.id}`);
      if (view) dispatch({ type: "SET_VIEW", view });
    },
    [dispatch],
  );

  const openNight = useCallback(
    async (caseId: string, reveal = false): Promise<boolean> => {
      const mine = ++seq.current;
      dispatch({ type: "SET_NOTICE", notice: "Opening that night…" });
      try {
        const caseData = await fetchCase(caseId);
        if (mine !== seq.current) return false;
        // Reviews are added after the fetch, so do not keep serving this copy
        // when the night is opened again later.
        caseCache.current.delete(caseId);
        let patient = patientRef.current;
        if (caseData.patient_id && patient?.patient.id !== caseData.patient_id) {
          patient = await api.getPatient(caseData.patient_id);
          if (mine !== seq.current) return false;
        }
        dispatch({ type: "OPEN_CASE", caseData, patient });
        history.replaceState(null, "", `?case=${caseId}`);
        if (reveal) {
          dispatch({ type: "SET_VIEW", view: "timeline" });
          scrollToSection("strip-card");
        }
        return true;
      } catch (error) {
        if (mine !== seq.current) return false;
        dispatch({ type: "SET_NOTICE", notice: `Could not open that night: ${errorText(error)}` });
        dispatch({ type: "SET_BUSY", busy: false });
        return false;
      }
    },
    [dispatch],
  );

  const openRecord = useCallback(
    async ({ patientId, caseId, date, reveal, view }: OpenRecordOptions): Promise<boolean> => {
      const mine = ++seq.current;
      try {
        const targetId = patientId ?? patientRef.current?.patient.id ?? caseRef.current?.patient_id;
        if (!targetId) throw new Error("No patient is available.");

        let patient = patientRef.current;
        if (!patient || patient.patient.id !== targetId) {
          dispatch({ type: "SET_NOTICE", notice: "Opening the record…" });
          patient = await api.getPatient(targetId);
          if (mine !== seq.current) return false;
        }

        const night = caseId
          ? patient.nights.find((entry) => entry.case_id === caseId)
          : date
            ? patient.nights.find((entry) => entry.recorded_on === date)
            : patient.nights[patient.nights.length - 1];

        if (!night) {
          const wanted = caseId ?? date ?? "a recorded night";
          throw new Error(`No recording found for ${wanted}.`);
        }

        const caseData = await api.getCase(night.case_id);
        if (mine !== seq.current) return false;
        dispatch({ type: "OPEN_RECORD", patient, caseData });
        history.replaceState(null, "", `?case=${caseData.id}`);
        if (view) dispatch({ type: "SET_VIEW", view });
        if (reveal) {
          scrollToSection("strip-card");
        }
        return true;
      } catch (error) {
        if (mine !== seq.current) return false;
        dispatch({ type: "SET_NOTICE", notice: `Could not open that record: ${errorText(error)}` });
        dispatch({ type: "SET_BUSY", busy: false });
        return false;
      }
    },
    [dispatch],
  );

  const openPatient = useCallback(
    async (patientId: string, caseId?: string): Promise<boolean> => {
      const mine = ++seq.current;
      try {
        const patient = await api.getPatient(patientId);
        if (mine !== seq.current) return false;
        const night = caseId
          ? patient.nights.find((entry) => entry.case_id === caseId)
          : patient.nights[patient.nights.length - 1];
        if (!night) {
          dispatch({ type: "SET_NOTICE", notice: "That patient has no recorded nights yet." });
          return false;
        }
        const caseData = await api.getCase(night.case_id);
        if (mine !== seq.current) return false;
        dispatch({ type: "OPEN_RECORD", patient, caseData });
        history.replaceState(null, "", `?case=${caseData.id}`);
        scrollToSection("record-top");
        return true;
      } catch (error) {
        if (mine !== seq.current) return false;
        dispatch({ type: "TOAST", text: `Could not open that patient: ${errorText(error)}`, kind: "error" });
        return false;
      }
    },
    [dispatch],
  );

  const upload = useCallback(
    async (file: File) => {
      const mine = ++seq.current;
      dispatch({ type: "START_UPLOAD", filename: file.name });
      try {
        const { id } = await api.uploadCase(file);
        const started = Date.now();
        for (;;) {
          if (mine !== seq.current) return;
          const caseData = await api.getCase(id);
          if (mine !== seq.current) return;
          if (caseData.status === "processing") {
            const seconds = Math.round((Date.now() - started) / 1000);
            dispatch({
              type: "SET_NOTICE",
              notice: `Scoring on this machine · ${seconds}s elapsed. The page updates itself.`,
            });
            await sleep(1200);
            continue;
          }
          if (caseData.status === "failed") {
            dispatch({ type: "SET_NOTICE", notice: `Could not process the file: ${caseData.error}` });
            dispatch({ type: "SET_BUSY", busy: false });
            return;
          }
          dispatch({ type: "OPEN_CASE", caseData, patient: null });
          history.replaceState(null, "", `?case=${caseData.id}`);
          return;
        }
      } catch (error) {
        if (mine !== seq.current) return;
        dispatch({ type: "SET_NOTICE", notice: `Upload failed: ${errorText(error)}` });
        dispatch({ type: "SET_BUSY", busy: false });
      }
    },
    [dispatch],
  );

  const loadWhy = useCallback(
    async (eventId: string) => {
      const current = caseRef.current;
      if (!current) return;
      // The caller may have dispatched SELECT in the same tick (the voice tools
      // do), so treat this event as the selected one for the guard below.
      selectedRef.current = eventId;
      dispatch({ type: "WHY_LOADING", loading: true });
      try {
        const answer = await api.getWhy(current.id, eventId);
        // A slower answer for a previous event must not land under the new one.
        if (caseRef.current?.id !== current.id || selectedRef.current !== eventId) return;
        dispatch({ type: "SET_WHY", why: answer });
      } catch (error) {
        if (caseRef.current?.id !== current.id || selectedRef.current !== eventId) return;
        dispatch({ type: "SET_WHY", why: null });
        dispatch({ type: "TOAST", text: `Could not build an answer: ${errorText(error)}`, kind: "error" });
      }
    },
    [dispatch],
  );

  const review = useCallback(
    async (verdict: "agree" | "disagree", note: string) => {
      const current = caseRef.current;
      if (!current || !state.selectedId) return;
      try {
        const saved = await api.postReview(current.id, state.selectedId, verdict, note);
        dispatch({ type: "ADD_REVIEW", review: saved });
        dispatch({ type: "TOAST", text: `Logged: ${verdict}.` });
      } catch (error) {
        dispatch({ type: "TOAST", text: `Could not save that: ${errorText(error)}`, kind: "error" });
      }
    },
    [dispatch, state.selectedId],
  );

  useEffect(() => {
    // The served page inlines the same payload this would fetch, so booting again
    // would only repaint identical data and momentarily undo the ?case= history.
    if (hydrated) return;
    const mine = ++seq.current;
    const boot = async () => {
      try {
        const { patients } = await api.listPatients();
        if (mine !== seq.current) return;
        dispatch({ type: "BOOTED", patients });

        const wanted = new URLSearchParams(location.search).get("case");
        if (wanted) {
          const caseData = await api.getCase(wanted);
          if (mine !== seq.current) return;
          const patient = caseData.patient_id ? await api.getPatient(caseData.patient_id) : null;
          if (mine !== seq.current) return;
          dispatch({ type: "OPEN_CASE", caseData, patient });
          return;
        }

        // No ?case= means no choice has been made yet. Leave the patient list
        // in place; opening a record is the reader's first action.
        dispatch({ type: "SET_NOTICE", notice: null });
      } catch {
        if (mine === seq.current) dispatch({ type: "BOOTED", patients: [] });
      }
    };
    void boot();
    return () => {
      seq.current += 1;
    };
    // Boot runs once; later navigation is explicit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrated]);

  return { openNight, openRecord, openPatient, prefetchNight, upload, loadWhy, review, openCase };
}
