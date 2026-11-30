import {
  connectFourMoveQuality,
  connectFourStrengths,
  connectFourStyles,
} from "../../../shared/domain/connectFourOpponent";
import { useVariantBoardSettings } from "../../context/VariantBoardSettings";

export const ConnectFourEngineSettings = () => {
  const { connectFourEngine: engine, setConnectFourEngine } = useVariantBoardSettings();
  const update = (settings: Partial<typeof engine>) =>
    setConnectFourEngine((current) => ({ ...current, ...settings }));
  const weights = connectFourStrengths[engine.level - 1]!;
  const [first, second, third] = connectFourStyles[engine.style].ranks;

  return (
    <>
      <div className="navSettingsField">
        <label className="navSettingsLabel" htmlFor="connect-four-level">
          Strength
        </label>
        <select
          id="connect-four-level"
          value={engine.level}
          onChange={(event) => update({ level: Number(event.target.value) })}
        >
          {connectFourStrengths.map((_, index) => (
            <option key={index + 1} value={index + 1}>
              {index + 1}
              {index === 9 ? " · Perfect play" : ""}
            </option>
          ))}
        </select>
      </div>
      <div className="navSettingsField">
        <label className="navSettingsLabel" htmlFor="connect-four-style">
          Move style
        </label>
        <select
          id="connect-four-style"
          value={engine.style}
          onChange={(event) => {
            const style = event.target.value;
            if (style === "focused" || style === "balanced" || style === "varied")
              update({ style });
          }}
        >
          {Object.entries(connectFourStyles).map(([value, { label }]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </div>
      <dl className="navConnectFourOdds" aria-label="Move quality chances">
        {connectFourMoveQuality.map((label, index) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{weights[index]}%</dd>
          </div>
        ))}
      </dl>
      <p className="navConnectFourOddsNote">
        Within each group: 1st {first}%, 2nd {second}%, 3rd or lower {third}%. Equal scores split
        their share evenly. Missing options shift the odds toward better moves.
      </p>
      <div className="navSettingsField">
        <label className="navSettingsLabel" htmlFor="connect-four-side">
          Play as in next game
        </label>
        <select
          id="connect-four-side"
          value={engine.human}
          onChange={(event) =>
            update({ human: event.target.value === "Yellow" ? "Yellow" : "Red" })
          }
        >
          <option>Red</option>
          <option>Yellow</option>
        </select>
      </div>
      <label className="navSettingsCheckbox">
        <span>Position analysis</span>
        <input
          type="checkbox"
          checked={engine.enabled}
          onChange={(event) => update({ enabled: event.target.checked })}
        />
      </label>
      <div className="navSettingsField">
        <label className="navSettingsLabel" htmlFor="connect-four-lines">
          Analysis lines
        </label>
        <select
          id="connect-four-lines"
          value={engine.lineCount}
          onChange={(event) => update({ lineCount: Number(event.target.value) })}
        >
          {Array.from({ length: 7 }, (_, index) => (
            <option key={index + 1}>{index + 1}</option>
          ))}
        </select>
      </div>
      <label className="navSettingsCheckbox">
        <span>Analysis arrows</span>
        <input
          type="checkbox"
          checked={engine.showMoveArrows}
          onChange={(event) => update({ showMoveArrows: event.target.checked })}
        />
      </label>
    </>
  );
};
