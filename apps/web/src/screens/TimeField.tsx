const TIME_PRESETS = ["07:30", "13:00", "19:00", "21:30"];
export const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

/** The reminder time: four usual times, or any other one. The same as in the phone app. */
export function TimeField({ label, value, onChange }: { label: string; value: string; onChange: (time: string) => void }) {
  return (
    <>
      <div className="row">
        {TIME_PRESETS.map((time) => (
          <button key={time} type="button" className={`btn small ${value === time ? "selected" : ""}`} aria-pressed={value === time} onClick={() => onChange(time)}>
            {time}
          </button>
        ))}
      </div>
      <label>
        {label}
        <input value={value} onChange={(e) => onChange(e.target.value)} maxLength={5} inputMode="numeric" autoComplete="off" />
      </label>
    </>
  );
}
