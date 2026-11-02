import { BAND_LABELS, findLesson, type Band, type PathLesson, type PathView, type PublicUser } from "@kairos/shared";

interface Props {
  user: PublicUser;
  path: PathView;
  onStartRep: (lessonId: number) => void;
  onReplay: (unitId: number) => void;
  onSettings: () => void;
}

export function BandChip({ label, band }: { label: string; band: Band }) {
  return (
    <span className={`chip band-${band}`}>
      {label}: {BAND_LABELS[band]}
    </span>
  );
}

function LessonRow({ lesson, isToday, onStart }: { lesson: PathLesson; isToday: boolean; onStart: () => void }) {
  const locked = lesson.status === "locked";
  return (
    <li className={`lesson ${lesson.status} ${isToday ? "today" : ""}`}>
      <div className="lesson-main">
        <span className="lesson-mark" aria-hidden>
          {lesson.status === "done" ? "✓" : locked ? "🔒" : "●"}
        </span>
        <span className="lesson-text">{locked ? `Rep ${lesson.order}` : lesson.prompt}</span>
      </div>
      {lesson.latest && (
        <div className="chips">
          <BandChip label="Content" band={lesson.latest.contentBand} />
          <BandChip label="Structure" band={lesson.latest.structureBand} />
          <BandChip label="Delivery" band={lesson.latest.deliveryBand} />
        </div>
      )}
      {!locked && (
        <button className="btn small" onClick={onStart}>
          {lesson.status === "done" ? "Try again" : "Start"}
        </button>
      )}
    </li>
  );
}

export function HomeScreen({ user, path, onStartRep, onReplay, onSettings }: Props) {
  const today = path.today.lessonId ? findLesson(path, path.today.lessonId) : null;

  return (
    <main className="page">
      <header className="topbar">
        <h1 className="brand small">Kairos</h1>
        <button className="link" onClick={onSettings}>
          Settings
        </button>
      </header>

      <section className="stats">
        <div className="stat">
          <strong>{path.progress.streak}</strong>
          <span>day streak</span>
        </div>
        <div className="stat">
          <strong>{path.progress.xp}</strong>
          <span>XP</span>
        </div>
        <div className="stat">
          <strong>{path.progress.freezesRemaining}</strong>
          <span>streak freeze</span>
        </div>
      </section>

      {today && (
        <section className="card stack today-card">
          <p className="eyebrow">
            {path.today.repDone ? "Done for today" : path.today.courseComplete ? "Today's practice" : "Today's rep"} · {today.unit.skill}
          </p>
          <p className="prompt">{today.lesson.prompt}</p>
          <button className="btn primary" onClick={() => onStartRep(today.lesson.id)}>
            {path.today.repDone ? "Try it again" : "Start today's rep"}
          </button>
          {path.today.repDone && (
            <p className="hint">
              Nice work, {user.name}. {path.today.courseComplete ? "You have finished every rep in this course." : "Your next rep unlocks tomorrow."}
            </p>
          )}
        </section>
      )}

      <h2 className="section-title">{path.course.title}</h2>
      {path.units.map((unit) => (
        <section className="card stack" key={unit.id}>
          <div className="unit-head">
            <div>
              <p className="eyebrow">Unit {unit.order}</p>
              <h3>{unit.skill}</h3>
            </div>
            {unit.gradedTakes >= 2 && (
              <button className="btn small" onClick={() => onReplay(unit.id)}>
                Hear your progress
              </button>
            )}
          </div>
          <p className="tip">Tip: {unit.tip}</p>
          <ul className="lessons">
            {unit.lessons.map((lesson) => (
              <LessonRow
                key={lesson.id}
                lesson={lesson}
                isToday={lesson.id === path.today.lessonId}
                onStart={() => onStartRep(lesson.id)}
              />
            ))}
          </ul>
        </section>
      ))}
    </main>
  );
}
