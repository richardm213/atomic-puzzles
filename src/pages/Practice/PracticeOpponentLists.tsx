import { faPen, faPlus } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { useEffect, useState } from "react";

import { UsernamePickerModal } from "../../components/UsernamePickerModal/UsernamePickerModal";
import { type PracticeOpponentList, uniquePracticeUsernames } from "./opponentLists";

type ListControlsProps = {
  lists: PracticeOpponentList[];
  activeList: PracticeOpponentList | undefined;
  disabled: boolean;
  onSelect: (id: string) => void;
  onEdit: (list: PracticeOpponentList | null) => void;
};

export const PracticeOpponentLists = ({
  lists,
  activeList,
  disabled,
  onSelect,
  onEdit,
}: ListControlsProps) => (
  <div className="practiceOpponentLists practiceSettingGroup">
    <label htmlFor="practice-opponent-list">Opponent list</label>
    <div className="practiceOpponentListControls">
      <select
        id="practice-opponent-list"
        value={activeList?.id ?? ""}
        disabled={disabled}
        onChange={(event) => onSelect(event.target.value)}
      >
        <option value="">No list</option>
        {lists.map((list) => (
          <option key={list.id} value={list.id}>
            {list.name} ({list.usernames.length})
          </option>
        ))}
      </select>
      {activeList ? (
        <button
          type="button"
          aria-label="Edit opponent list"
          title="Edit list"
          onClick={() => onEdit(activeList)}
          disabled={disabled}
        >
          <FontAwesomeIcon icon={faPen} />
        </button>
      ) : null}
      <button
        type="button"
        aria-label="New opponent list"
        title="New list"
        onClick={() => onEdit(null)}
        disabled={disabled}
      >
        <FontAwesomeIcon icon={faPlus} />
      </button>
    </div>
  </div>
);

type ListEditorProps = {
  list: PracticeOpponentList | null;
  recentUsernames: string[];
  onRemember: (username: string) => void;
  onRemoveRecentUsername: (username: string) => void;
  onSave: (list: PracticeOpponentList) => void;
  onDelete: (id: string) => void;
  onClose: () => void;
};

export const PracticeOpponentListEditor = ({
  list,
  recentUsernames,
  onRemember,
  onRemoveRecentUsername,
  onSave,
  onDelete,
  onClose,
}: ListEditorProps) => {
  const [name, setName] = useState(list?.name ?? "");
  const [usernames, setUsernames] = useState(list?.usernames ?? []);
  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [onClose]);

  return (
    <UsernamePickerModal
      id="practice-opponent-list-editor"
      title={list ? "Edit opponent list" : "New opponent list"}
      recentUsernames={recentUsernames}
      selectedUsernames={usernames}
      maxSelectedUsernames={null}
      showSelectedUsernames
      submitLabel="Add"
      onClose={onClose}
      onSelectUsername={(username) => {
        setUsernames((current) => uniquePracticeUsernames([...current, username]));
        onRemember(username);
      }}
      onRemoveSelectedUsername={(username) =>
        setUsernames((current) => current.filter((entry) => entry !== username))
      }
      onRemoveRecentUsername={onRemoveRecentUsername}
      beforeSearch={
        <label className="practiceOpponentListName">
          List name
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="List name"
          />
        </label>
      }
      afterSelection={
        <div className="practiceOpponentListActions">
          {list ? (
            <button type="button" className="practiceDeleteList" onClick={() => onDelete(list.id)}>
              Delete list
            </button>
          ) : null}
          <button
            type="button"
            disabled={!name.trim() || !usernames.length}
            onClick={() =>
              onSave({ id: list?.id ?? crypto.randomUUID(), name: name.trim(), usernames })
            }
          >
            Save list
          </button>
        </div>
      }
    />
  );
};
