import { useState } from "preact/hooks";
import type { Account, Schedule } from "../../shared/types";
import { browserZone, DAY_NAMES, describeSchedule, perWeek, WEEK } from "../format";
import { Dialog } from "./Dialog";

export function ScheduleDialog(props: { account: Account; onSave: (schedule: Schedule) => void; onClose: () => void }) {
  const [days, setDays] = useState(props.account.schedule?.days ?? WEEK);
  const [times, setTimes] = useState(props.account.schedule?.times ?? ["12:00", "19:00"]);
  const schedule: Schedule = { days, times: [...new Set(times.filter(Boolean))].sort(), timezone: browserZone() };
  const text = describeSchedule(schedule);

  return (
    <Dialog title={`Horario de @${props.account.username}`} onClose={props.onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          props.onSave(schedule);
          props.onClose();
        }}
      >
        <fieldset class="days">
          <legend>Días</legend>
          {WEEK.map((day) => (
            <label key={day}>
              <input
                type="checkbox"
                checked={days.includes(day)}
                onChange={() => setDays(days.includes(day) ? days.filter((other) => other !== day) : [...days, day])}
              />
              <span>{DAY_NAMES[day]!.slice(0, 3)}</span>
            </label>
          ))}
        </fieldset>
        <fieldset class="times">
          <legend>Horas</legend>
          {times.map((time, index) => (
            <span class="time" key={index}>
              <input
                type="time"
                aria-label={`Hora ${index + 1}`}
                value={time}
                required
                onInput={(event) => setTimes(times.with(index, event.currentTarget.value))}
              />
              <button type="button" class="link" aria-label={`Quitar las ${time}`} onClick={() => setTimes(times.toSpliced(index, 1))}>
                Quitar
              </button>
            </span>
          ))}
          <button type="button" class="button" onClick={() => setTimes([...times, "09:00"])}>
            Añadir hora
          </button>
        </fieldset>
        <p class="hint">
          {text
            ? `${text}. Un video en cada turno: hasta ${perWeek(schedule)} por semana. Hora de ${browserZone().replaceAll("_", " ")}.`
            : "Sin días u horas, los videos solo salen si les pones fecha o los publicas tú."}
        </p>
        <div class="buttons">
          <button class="button primary">Guardar horario</button>
          <button type="button" class="button" onClick={props.onClose}>Cancelar</button>
        </div>
      </form>
    </Dialog>
  );
}
