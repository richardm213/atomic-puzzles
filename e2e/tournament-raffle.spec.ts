import { expect, test } from "./fixtures";

test("the raffle requires the like confirmation and saves the registration bonus", async ({
  page,
}) => {
  let entries = 0;
  await page.route("**/api/tournament-raffle", async (route) => {
    const body = route.request().postDataJSON();
    if (body.action === "enter") {
      expect(body.liked).toBe(true);
      entries = body.registered ? 2 : 1;
    }
    await route.fulfill({ json: { result: { open: true, drawn: false, entries, winners: [] } } });
  });

  await page.goto("/");
  await page.getByRole("button", { name: "Enter raffle" }).click();
  const dialog = page.getByRole("dialog", { name: "Enter the raffle" });
  await expect(dialog.getByRole("button", { name: "Confirm entry" })).toBeDisabled();
  await dialog.getByRole("checkbox", { name: /I registered/ }).check();
  await expect(dialog.getByRole("button", { name: "Confirm entry" })).toBeDisabled();
  await dialog.getByRole("checkbox", { name: /I liked/ }).check();
  await dialog.getByRole("button", { name: "Confirm entry" }).click();
  await expect(page.getByRole("dialog")).toContainText("You have 2 entries in the draw.");
  await page.getByRole("button", { name: "Done" }).click();
  await page.reload();
  await page.getByRole("button", { name: "2 entries" }).click();
  await expect(dialog.getByRole("checkbox", { name: /I liked/ })).toBeChecked();
  await expect(dialog.getByRole("checkbox", { name: /I registered/ })).toBeChecked();
});
