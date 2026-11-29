import { useId } from "react";

import {
  defaultConnectFourSettings,
  defaultXiangqiSettings,
  useVariantBoardSettings,
} from "../../context/VariantBoardSettings";

const SettingSelect = <Value extends string>({
  label,
  value,
  choices,
  onChange,
}: {
  label: string;
  value: Value;
  choices: Record<Value, string>;
  onChange: (value: Value) => void;
}) => {
  const id = useId();
  return (
    <div className="navSettingsField">
      <label className="navSettingsLabel" htmlFor={id}>
        {label}
      </label>
      <select id={id} value={value} onChange={(event) => onChange(event.target.value as Value)}>
        {Object.entries<string>(choices).map(([id, name]) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </select>
    </div>
  );
};

const SettingToggle = ({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) => (
  <label className="navSettingsCheckbox">
    <span>{label}</span>
    <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} />
  </label>
);

export const VariantBoardSettingsPanel = ({ variant }: { variant: "connectFour" | "xiangqi" }) => {
  const { connectFour, setConnectFour, xiangqi, setXiangqi } = useVariantBoardSettings();
  const isConnectFour = variant === "connectFour";
  const settings = isConnectFour ? connectFour : xiangqi;
  const setCommon = (field: "coordinates" | "lastMove", value: boolean) => {
    if (isConnectFour) setConnectFour((current) => ({ ...current, [field]: value }));
    else setXiangqi((current) => ({ ...current, [field]: value }));
  };

  return (
    <div className="navSettingsSection navSettingsStack">
      {isConnectFour ? (
        <>
          <SettingSelect
            label="Board"
            value={connectFour.board}
            choices={{ classic: "Classic blue", slate: "Slate", forest: "Forest" }}
            onChange={(board) => setConnectFour((current) => ({ ...current, board }))}
          />
          <SettingSelect
            label="Discs"
            value={connectFour.discs}
            choices={{
              classic: "Red and yellow",
              cyan: "Cyan and orange",
              monochrome: "Ivory and charcoal",
            }}
            onChange={(discs) => setConnectFour((current) => ({ ...current, discs }))}
          />
          <SettingToggle
            label="Landing preview"
            checked={connectFour.landingPreview}
            onChange={(landingPreview) =>
              setConnectFour((current) => ({ ...current, landingPreview }))
            }
          />
        </>
      ) : (
        <>
          <SettingSelect
            label="Board"
            value={xiangqi.board}
            choices={{ wood: "Wood", paper: "Parchment", jade: "Jade" }}
            onChange={(board) => setXiangqi((current) => ({ ...current, board }))}
          />
          <SettingSelect
            label="Piece set"
            value={xiangqi.pieces}
            choices={{
              traditional: "Traditional Chinese",
              simplified: "Simplified Chinese",
              western: "Latin letters",
            }}
            onChange={(pieces) => setXiangqi((current) => ({ ...current, pieces }))}
          />
          <SettingToggle
            label="Legal move dots"
            checked={xiangqi.legalMoves}
            onChange={(legalMoves) => setXiangqi((current) => ({ ...current, legalMoves }))}
          />
        </>
      )}
      <SettingToggle
        label="Coordinates"
        checked={settings.coordinates}
        onChange={(value) => setCommon("coordinates", value)}
      />
      <SettingToggle
        label="Highlight last move"
        checked={settings.lastMove}
        onChange={(value) => setCommon("lastMove", value)}
      />
      <button
        type="button"
        className="navSecondaryButton"
        onClick={() =>
          isConnectFour
            ? setConnectFour(defaultConnectFourSettings)
            : setXiangqi(defaultXiangqiSettings)
        }
      >
        Reset to defaults
      </button>
    </div>
  );
};
