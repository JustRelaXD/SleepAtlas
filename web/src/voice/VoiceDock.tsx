import {
  useConversationControls,
  useConversationMode,
  useConversationStatus,
} from "@elevenlabs/react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useCallback, useEffect, useRef, useState } from "react";

import { api } from "../api";
import type { Toast } from "../state/store";
import type { VoiceConfig } from "../types";

function permissionMessage(error: unknown): string {
  if (error instanceof DOMException) {
    if (error.name === "NotAllowedError" || error.name === "SecurityError") {
      return "Microphone blocked. Allow it in the browser site settings and try again.";
    }
    if (error.name === "NotFoundError" || error.name === "DevicesNotFoundError") {
      return "No microphone was found on this machine.";
    }
    if (error.name === "NotReadableError") {
      return "The microphone is in use by another application.";
    }
  }
  return "Microphone access failed. Check the browser permission and try again.";
}

const WAVE_BARS = 44;

const timecode = (seconds: number): string =>
  `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

export function VoiceDock({ muted, onToggleMute, toast }: {
  muted: boolean;
  onToggleMute: () => void;
  toast: Toast | null;
}) {
  const controls = useConversationControls();
  const reduce = useReducedMotion();
  const { status, message } = useConversationStatus();
  const { isSpeaking } = useConversationMode();
  const [config, setConfig] = useState<VoiceConfig | null>(null);
  const [configError, setConfigError] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [history, setHistory] = useState<number[]>(() => new Array(WAVE_BARS).fill(0));
  const [elapsed, setElapsed] = useState(0);
  const [starting, setStarting] = useState(false);
  const [open, setOpen] = useState(false);
  const startedAt = useRef<number | null>(null);
  const speaking = useRef(isSpeaking);
  speaking.current = isSpeaking;

  useEffect(() => {
    let alive = true;
    api.voiceConfig()
      .then((value) => {
        if (alive) setConfig(value);
      })
      .catch(() => {
        if (alive) setConfigError("Could not read the voice configuration from the server.");
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (status !== "connected") {
      setHistory(new Array(WAVE_BARS).fill(0));
      setElapsed(0);
      startedAt.current = null;
      return;
    }
    if (startedAt.current === null) startedAt.current = Date.now();
    const timer = window.setInterval(() => {
      let value = 0;
      try {
        value = speaking.current
          ? controls.getOutputVolume()
          : controls.getInputVolume();
      } catch {
        /* the session may be closing */
      }
      value = Math.min(1, Math.max(0, value));
      // scroll one bar per tick so the panel shows the last few seconds, not
      // a single bar jumping up and down
      setHistory((previous) => {
        const next = previous.slice(1);
        const wobble = 0.66 + 0.34 * Math.abs(Math.sin(Date.now() / 190 + previous.length));
        next.push(Math.min(1, value * wobble));
        return next;
      });
      if (startedAt.current) {
        setElapsed(Math.floor((Date.now() - startedAt.current) / 1000));
      }
    }, 70);
    return () => window.clearInterval(timer);
  }, [controls, status]);

  const start = useCallback(async () => {
    if (!config?.configured) return;
    setLocalError(null);
    setStarting(true);
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        setLocalError(
          window.isSecureContext
            ? "This browser cannot capture audio."
            : "Microphone needs https or localhost. Open the dashboard on localhost.",
        );
        return;
      }
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((track) => track.stop());

      if (config.mode === "token") {
        const { conversation_token } = await api.voiceSession();
        controls.startSession({ conversationToken: conversation_token });
      } else if (config.agent_id) {
        controls.startSession({ agentId: config.agent_id });
      } else {
        setLocalError("No agent id is configured on the server.");
      }
    } catch (error) {
      setLocalError(
        error instanceof DOMException
          ? permissionMessage(error)
          : error instanceof Error
            ? error.message
            : "Could not start the voice session.",
      );
    } finally {
      setStarting(false);
    }
  }, [config, controls]);

  const stop = useCallback(() => {
    controls.endSession();
  }, [controls]);

  const connected = status === "connected";
  const busy = status === "connecting" || starting;
  const label = connected
    ? isSpeaking
      ? "Speaking"
      : "Listening"
    : status === "connecting"
      ? "Connecting…"
      : status === "error"
        ? "Connection error"
        : "Ask about this record";
  const error = localError ?? message ?? configError;
  const panelOpen = open || connected || busy;

  useEffect(() => {
    if (status === "error") setOpen(true);
  }, [status]);

  return (
    <div className={`voice-dock${panelOpen ? " is-open" : ""}`} id="voice-dock">
      <motion.button
        className="voice-fab"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={panelOpen}
        aria-controls="voice-panel"
        aria-label={panelOpen ? "Close the assistant" : "Ask the assistant about this record"}
        title="Ask the assistant about this record"
        initial={{ opacity: 0, y: 14, scale: 0.9 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ type: "spring", stiffness: 380, damping: 30, delay: 0.35 }}
        whileHover={{ y: -2, transition: { type: "spring", stiffness: 500, damping: 28 } }}
        whileTap={{ scale: 0.95, transition: { duration: 0.1 } }}
      >
        <AnimatePresence>
          {toast && !reduce ? (
            <motion.span
              key={toast.id}
              className="voice-pulse"
              aria-hidden="true"
              initial={{ opacity: 0.45, scale: 0.94 }}
              animate={{ opacity: 0, scale: 1.22 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.9, ease: "easeOut" }}
            />
          ) : null}
        </AnimatePresence>
        <svg className="voice-fab-icon" width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2Z"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M9 9.6v1.4M12 8.6v3.8M15 9.6v1.4"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
        </svg>
        <span className={`voice-dot${connected ? (isSpeaking ? " speaking" : " listening") : ""}`} />
        {error && !panelOpen ? <span className="voice-alert" aria-label="Voice needs attention" /> : null}
      </motion.button>

      <AnimatePresence>
        {panelOpen ? (
        <motion.div
          className="voice-pop"
          id="voice-panel"
          role="dialog"
          aria-label="Voice assistant"
          initial={{ opacity: 0, y: 14, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 10, scale: 0.97 }}
          transition={{ type: "spring", stiffness: 460, damping: 38, mass: 0.8 }}
        >
          <div className="voice-head">
            <span className={`voice-dot${connected ? (isSpeaking ? " speaking" : " listening") : ""}`} />
            <span className="voice-label">{config?.configured === false ? "Voice assistant not configured" : label}</span>
            {connected ? (
              <button className="voice-quiet" onClick={onToggleMute} aria-pressed={muted}>
                {muted ? "Unmute" : "Mute"}
              </button>
            ) : (
              <button className="voice-quiet" onClick={() => setOpen(false)} aria-label="Close voice panel">
                Close
              </button>
            )}
          </div>

          <div
            className={`voice-wave${connected ? (isSpeaking ? " is-out" : " is-in") : " is-idle"}`}
          >
            <div className="voice-bars" aria-hidden="true">
              {history.map((value, index) => (
                <i
                  key={index}
                  style={{
                    height: 3 + Math.round(value * 36),
                    opacity: 0.3 + 0.7 * (index / (WAVE_BARS - 1)),
                  }}
                />
              ))}
            </div>
            <div className="voice-wave-foot">
              <span>
                {connected
                  ? isSpeaking
                    ? "Agent speaking"
                    : "Listening"
                  : busy
                    ? "Connecting microphone"
                    : "Microphone off"}
              </span>
              <span className="mono">{connected ? timecode(elapsed) : "0:00"}</span>
            </div>
          </div>

          {config?.configured === false ? (
            <p className="voice-hint">
              {config.reason === "no agent id" || !config.reason
                ? <>Set <code>ELEVENLABS_AGENT_ID</code> on the server, then reload.</>
                : <>The server reports: {config.reason}. Set <code>ELEVENLABS_API_KEY</code> for a signed session.</>}
            </p>
          ) : null}

          {error ? <p className="voice-error" role="alert">{error}</p> : null}

          <div className="voice-actions">
            {connected || busy ? (
              <button
                className="voice-stop"
                onClick={() => {
                  stop();
                  setOpen(false);
                }}
                disabled={status === "connecting"}
              >
                {status === "connecting" ? "Cancel" : "Disconnect"}
              </button>
            ) : (
              <button className="voice-start" onClick={() => void start()} disabled={!config?.configured || busy}>
                <span className="voice-mic" aria-hidden="true" />
                {config?.configured === false ? "Unavailable" : "Start voice"}
              </button>
            )}
          </div>
        </motion.div>
        ) : null}
      </AnimatePresence>

      <AnimatePresence>
        {toast ? (
          <motion.div
            key={toast.id}
            className={`voice-toast${toast.kind === "error" ? " is-error" : ""}`}
            role="status"
            initial={{ opacity: 0, y: 10, scale: 0.99 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 6 }}
            transition={{ type: "spring", stiffness: 520, damping: 40, mass: 0.8 }}
          >
            {toast.text}
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
