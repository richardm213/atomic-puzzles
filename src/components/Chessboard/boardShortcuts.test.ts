import {
  boardShortcutCommand,
  isTextEntryTarget,
  shortcutIndexFromKeyboardEvent,
} from "./boardShortcuts";

describe("boardShortcutCommand", () => {
  it("maps board navigation keys", () => {
    expect(boardShortcutCommand(new KeyboardEvent("keydown", { key: "ArrowUp" }))).toBe(
      "previousOption",
    );
    expect(boardShortcutCommand(new KeyboardEvent("keydown", { key: "ArrowDown" }))).toBe(
      "nextOption",
    );
    const analysisCommand = (key: string) =>
      boardShortcutCommand(new KeyboardEvent("keydown", { key }), true, undefined, true);
    expect(analysisCommand("ArrowUp")).toBe("previousOption");
    expect(analysisCommand("Home")).toBe("start");
    expect(analysisCommand("ArrowDown")).toBe("nextOption");
    expect(analysisCommand("End")).toBe("end");
    expect(boardShortcutCommand(new KeyboardEvent("keydown", { key: "Backspace" }))).toBe(
      "previous",
    );
  });

  it("ignores modified shortcuts and interactive controls", () => {
    const button = document.createElement("button");
    expect(
      boardShortcutCommand({
        key: "ArrowLeft",
        target: button,
        metaKey: false,
        ctrlKey: false,
        altKey: false,
        shiftKey: false,
      }),
    ).toBeNull();
    expect(
      boardShortcutCommand(new KeyboardEvent("keydown", { key: "ArrowLeft", metaKey: true })),
    ).toBeNull();
    for (const key of ["ArrowLeft", "ArrowRight"]) {
      expect(
        boardShortcutCommand(new KeyboardEvent("keydown", { key, shiftKey: true })),
      ).toBeNull();
      expect(boardShortcutCommand(new KeyboardEvent("keydown", { key }))).toBe(
        key === "ArrowLeft" ? "previous" : "next",
      );
    }
  });

  it("captures focused solution buttons but not controls inside a dialog", () => {
    const button = document.createElement("button");
    const event = {
      key: "ArrowRight",
      target: button,
      metaKey: false,
      ctrlKey: false,
      altKey: false,
      shiftKey: false,
    };
    expect(boardShortcutCommand(event, true)).toBe("next");

    document.createElement("dialog").append(button);
    expect(boardShortcutCommand(event, true)).toBeNull();
  });
});

describe("shortcutIndexFromKeyboardEvent", () => {
  it("maps Space, digit, and numpad shortcuts", () => {
    expect(shortcutIndexFromKeyboardEvent({ key: " ", code: "Space" })).toBe(0);
    expect(shortcutIndexFromKeyboardEvent({ key: "4", code: "Digit4" })).toBe(3);
    expect(shortcutIndexFromKeyboardEvent({ key: "End", code: "Numpad1" })).toBe(0);
    expect(shortcutIndexFromKeyboardEvent({ key: "0", code: "Digit0" })).toBeNull();
  });
});

describe("isTextEntryTarget", () => {
  it("recognizes form fields and editable elements", () => {
    expect(isTextEntryTarget(document.createElement("input"))).toBe(true);
    expect(isTextEntryTarget(document.createElement("button"))).toBe(false);

    const editable = document.createElement("div");
    editable.contentEditable = "true";
    expect(isTextEntryTarget(editable)).toBe(true);
  });
});
