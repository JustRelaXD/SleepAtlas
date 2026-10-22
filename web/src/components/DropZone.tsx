import { useRef, useState } from "react";

export function DropZone({ onFile }: { onFile: (file: File) => void }) {
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement | null>(null);

  return (
    <div
      id="drop"
      className={over ? "over" : undefined}
      onClick={() => input.current?.click()}
      onDragEnter={(event) => {
        event.preventDefault();
        setOver(true);
      }}
      onDragOver={(event) => {
        event.preventDefault();
        setOver(true);
      }}
      onDragLeave={(event) => {
        event.preventDefault();
        setOver(false);
      }}
      onDrop={(event) => {
        event.preventDefault();
        setOver(false);
        const file = event.dataTransfer.files[0];
        if (file) onFile(file);
      }}
    >
      <input
        id="drop-file"
        ref={input}
        type="file"
        hidden
        accept="audio/*,.wav,.m4a,.mp3,.flac,.ogg,.aac,.opus"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) onFile(file);
          event.target.value = "";
        }}
      />
      <h2>Add an overnight recording</h2>
      <p>
        Drop a file here, or choose one. The audio is scored on this machine — nothing leaves it,
        and the recording is deleted with the folder.
      </p>
      <div className="notes">
        <div><b>Formats</b>wav, flac, ogg, mp3. Phone m4a needs ffmpeg installed.</div>
        <div><b>Output</b>Timestamped sounds, a short clip of each, and the reason it was flagged.</div>
        <div><b>Not a diagnosis</b>Labels are model scores, not clinical findings.</div>
      </div>
      <div className="cta">
        <span className="btn solid">Choose recording</span>
      </div>
    </div>
  );
}
