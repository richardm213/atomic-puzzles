import { render } from "@testing-library/react";
import { expect, it } from "vitest";

import { CommentMarkdown } from "./CommentMarkdown";

it("keeps numbered explanation sentences as prose without changing code or other comments", () => {
  const body = "13. b4 allows **Bf5+** tricks\n14. Rd6 is another idea\n\n```\n15. Kb2\n```";
  const { container, rerender } = render(
    <CommentMarkdown body={body} className="explanation" numberedStatements />,
  );
  expect(container.querySelector("ol")).toBeNull();
  expect(container.querySelector("p")).toHaveTextContent(
    "13. b4 allows Bf5+ tricks 14. Rd6 is another idea",
  );
  expect(container.querySelector("strong")).toHaveTextContent("Bf5+");
  expect(container.querySelector("pre code")).toHaveTextContent("15. Kb2");
  rerender(<CommentMarkdown body={body} className="comment" />);
  expect(container.querySelectorAll("ol li")).toHaveLength(2);
});
