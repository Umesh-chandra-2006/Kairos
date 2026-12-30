import { useCallback, useState } from "react";
import { LOCKED_REP_TEXT, type PathLesson, type PathUnit, type PathView } from "@kairos/shared";
import { Player } from "../Player";
import { BandChip, Icon, Toast } from "../ui";

interface RowProps {
  lesson: PathLesson;
  onStart: () => void;
  onOpenTake: (takeId: number) => void;
  onLocked: () => void;
}

function RepRow({ lesson, onStart, onOpenTake, onLocked }: RowProps) {
  const [listening, setListening] = useState(false);
  const { status, latestTake: take } = lesson;
  if (status === "locked") {
    return (
      <li>
        <button className="rep locked" onClick={onLocked}>
          <span className="mark">
            <Icon name="lock" />
          </span>
          <span className="rep-name">{lesson.name}</span>
          <span className="sr-only">, not available yet</span>
        </button>
      </li>
    );
  }
  return (
    <li className="rep">
      <span className={`mark ${status}`} aria-hidden>
        {status === "done" ? "✓" : lesson.order}
      </span>
      <div className="rep-body">
        <div className="split">
          {take ? (
            <button className="rep-name open" onClick={() => onOpenTake(take.id)}>
              <span>{lesson.name}</span>
              <span aria-hidden>›</span>
            </button>
          ) : (
            <span className="rep-name">{lesson.name}</span>
          )}
          {status === "available" && (
            <button className="btn small primary" onClick={onStart}>
              Start
            </button>
          )}
        </div>
        {take && (
          <div className="chips">
            <BandChip label="Content" band={take.contentBand} missing="no grade yet" />
            <BandChip label="Structure" band={take.structureBand} missing="no grade yet" />
            <BandChip label="Delivery" band={take.deliveryBand} missing="not measured" />
          </div>
        )}
        {status === "done" && (
          <div className="row">
            {take?.hasAudio && !listening && (
              <button className="btn small" onClick={() => setListening(true)}>
                ▶ Listen
              </button>
            )}
            <button className="btn small" onClick={onStart}>
              Try again
            </button>
          </div>
        )}
        {take && listening && <Player key={take.id} takeId={take.id} durationSec={take.durationSec} hasAudio={take.hasAudio} log={{ source: "practice" }} autoPlay />}
      </div>
    </li>
  );
}

function UnitCard({ unit, first, children, onReplay }: { unit: PathUnit; first: boolean; children: React.ReactNode; onReplay: () => void }) {
  const [tip, setTip] = useState(false);
  const done = unit.lessons.filter((l) => l.status === "done").length;
  return (
    <section className="card unit" data-tour={first ? "practice" : undefined}>
      <div className="split">
        <p className="eyebrow">Unit {unit.order}</p>
        <span className="hint">
          {done} of {unit.lessons.length} done
        </span>
      </div>
      <h2>{unit.skill}</h2>
      <p className="hint">
        <span className={tip ? "" : "clamp"}>Tip: {unit.tip}</span>
        <button className="link inline" onClick={() => setTip(!tip)} aria-expanded={tip}>
          {tip ? "Less" : "More"}
        </button>
      </p>
      {unit.gradedTakes >= 2 && (
        <button className="btn small" onClick={onReplay}>
          Hear your progress
        </button>
      )}
      <ul className="reps">{children}</ul>
    </section>
  );
}

interface Props {
  path: PathView;
  onStartRep: (lessonId: number) => void;
  onReplay: (unitId: number) => void;
  onOpenTake: (takeId: number) => void;
}

/** Every unit and rep of the course: start the open one, try a finished one again, listen, compare. */
export function PracticeScreen({ path, onStartRep, onReplay, onOpenTake }: Props) {
  const [locked, setLocked] = useState<string | null>(null);
  const close = useCallback(() => setLocked(null), []);
  return (
    <>
      <div>
        <p className="eyebrow">{path.course.title}</p>
        <h1>Practice</h1>
      </div>
      <div className="grid units">
        {path.units.map((unit, i) => (
          <UnitCard key={unit.id} unit={unit} first={i === 0} onReplay={() => onReplay(unit.id)}>
            {unit.lessons.map((lesson) => (
              <RepRow
                key={lesson.id}
                lesson={lesson}
                onStart={() => onStartRep(lesson.id)}
                onOpenTake={onOpenTake}
                onLocked={() => setLocked(lesson.name)}
              />
            ))}
          </UnitCard>
        ))}
      </div>
      {locked && <Toast title={locked} text={LOCKED_REP_TEXT} onClose={close} />}
    </>
  );
}
