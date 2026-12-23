import "./MatchRecordingLinks.css";

import { faYoutube } from "@fortawesome/free-brands-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";

import { type MatchRecording, recordingUrl } from "../../lib/matches/matchRecordings";

export const MatchRecordingLinks = ({
  recordings,
  compact = false,
  shouldSuppressClick,
}: {
  recordings: readonly MatchRecording[];
  compact?: boolean;
  shouldSuppressClick?: () => boolean;
}) =>
  recordings.length ? (
    <div
      className={`matchRecordingLinks${compact ? " compact" : ""}`}
      aria-label="Match recordings"
    >
      {recordings.map((recording) => (
        <a
          key={recordingUrl(recording)}
          href={recordingUrl(recording)}
          target="_blank"
          rel="noreferrer"
          title={recording.label}
          aria-label={`Watch ${recording.label} on YouTube`}
          onClick={(event) => {
            if (shouldSuppressClick?.()) event.preventDefault();
          }}
        >
          <FontAwesomeIcon icon={faYoutube} aria-hidden="true" />
          {!compact ? <span>{recording.label}</span> : null}
        </a>
      ))}
    </div>
  ) : null;
