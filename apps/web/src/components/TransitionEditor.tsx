import { transitionTime, type TransitionTime } from "@annual/shared";

type Props =
  | { scope: "deck"; value?: TransitionTime; change: (value: TransitionTime) => void }
  | { scope: "slide"; value?: number; inherited?: TransitionTime; change: (value?: number) => void };

const seconds = (ms: number) => (ms / 1000).toLocaleString("ru-RU") + " с";
const describe = (time: TransitionTime) =>
  time === "auto" ? "по шаблону" : time === 0 ? "без перехода" : seconds(time);

export function TransitionEditor(props: Props) {
  const time = transitionTime(props.value);
  const title = props.scope === "slide" ? "Переход на этот слайд" : "Переходы между слайдами";
  const preset = time === "auto" ? "auto" : time === 0 ? "off" : "fade";
  function choose(mode: string) {
    const value = mode === "auto" ? "auto" : mode === "off" ? 0 : 350;
    if (props.scope === "deck") props.change(value);
    else props.change(value === "auto" ? undefined : value);
  }
  return <div className="cs-fields cs-transition">
    <label>{title}
      <select value={preset} onChange={e => choose(e.currentTarget.value)}>
        <option value="auto">{props.scope === "deck" ? "По шаблону" :
          "Как в презентации · " + describe(transitionTime(props.inherited))}</option>
        <option value="off">Без перехода</option>
        <option value="fade">Плавная смена</option>
      </select>
    </label>
    {typeof time === "number" && time > 0 && <label>
      <span>Длительность <strong>{seconds(time)}</strong></span>
      <input type="range" min={100} max={2000} step={50} value={time}
        aria-label={props.scope === "deck" ? "Длительность переходов" : "Длительность перехода на слайд"}
        aria-valuetext={seconds(time)} onChange={e => props.change(e.currentTarget.valueAsNumber)}/>
      <span aria-hidden="true">Быстрее<small>Медленнее</small></span>
    </label>}
  </div>;
}
