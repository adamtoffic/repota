import { expect, test, type Page } from "@playwright/test";

function attachErrorCollector(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (err) => {
    errors.push(`pageerror: ${err.message}`);
  });
  return errors;
}

async function addStudent(page: Page, fullName: string) {
  const firstAddBtn = page.getByRole("button", { name: "Add your first student" });
  const addNewBtn = page.getByRole("button", { name: "Add new student" });
  await expect(firstAddBtn.or(addNewBtn)).toBeVisible({ timeout: 10000 });
  if (await firstAddBtn.isVisible()) {
    await firstAddBtn.click();
  } else {
    await addNewBtn.click();
  }
  await page.getByLabel("Full Name").fill(fullName);
  await page.getByRole("button", { name: "Save Student" }).click();
  await expect(page.getByRole("table").getByText(fullName).first()).toBeVisible();
}

test.beforeEach(async ({ context }) => {
  await context.addInitScript(() => {
    localStorage.setItem("repota_welcome_tour_v2", "true");
  });
});

test.describe("Elite Remarks Engine (E2E)", () => {
  test("Region selection -> Smart Batch Modal & Undo -> DetailsTab Quick Pickers -> Custom Headteacher Remark on /print", async ({
    page,
  }) => {
    const errors = attachErrorCollector(page);

    // 1. Configure Northern Region in School Identity settings
    await page.goto("/settings/school");
    const regionSelect = page.getByLabel("School Region");
    await expect(regionSelect).toBeVisible({ timeout: 10000 });
    await regionSelect.selectOption("NORTHERN");
    await expect(regionSelect).toHaveValue("NORTHERN");
    await expect(page.getByText(/Saved just now/i)).toBeVisible({ timeout: 5000 });

    // 2. Return to Dashboard, add 1 scored student and 1 unscored student
    await page.goto("/");
    await addStudent(page, "Ama Scored");
    await addStudent(page, "Kofi Unscored");

    await page.getByRole("table").getByText("Ama Scored").first().click();
    const classInputs = page.locator('input[aria-label$="Class Score"]');
    const examInputs = page.locator('input[aria-label$="Exam Score"]');
    await expect(classInputs.first()).toBeVisible();
    await classInputs.nth(0).fill("38");
    await examInputs.nth(0).fill("86");
    await classInputs.nth(1).fill("24");
    await examInputs.nth(1).fill("52");
    await page.getByRole("button", { name: "Close modal" }).click();

    // 3. Smart Batch Modal -> verify counts -> Generate -> Undo -> re-run
    await page.getByRole("button", { name: /Class Tools/i }).click();
    await page.getByRole("menuitem", { name: /Auto-Fill Teacher Remarks/i }).click();
    await expect(page.getByText("Auto-Fill Class Remarks")).toBeVisible();
    await expect(page.getByText("1 scored student", { exact: true })).toBeVisible();
    await expect(page.getByText("1 unscored will be skipped", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: /Generate Remarks/i }).click();

    const undoBtn = page.getByRole("button", { name: "Undo" });
    await expect(undoBtn).toBeVisible({ timeout: 5000 });
    await undoBtn.click();
    await expect(page.getByText("Auto-generated remarks undone.")).toBeVisible({ timeout: 5000 });

    await page.getByRole("button", { name: /Class Tools/i }).click();
    await page.getByRole("menuitem", { name: /Auto-Fill Teacher Remarks/i }).click();
    await page.getByRole("button", { name: /Generate Remarks/i }).click();
    await expect(page.getByText(/Updated remarks for 1 student/i)).toBeVisible({ timeout: 5000 });

    // 4. Reload to clear ephemeral Sonner toast stack and verify real IndexedDB persistence of region + remarks
    await expect(page.getByText(/Saved just now/i)).toBeVisible({ timeout: 5000 });
    await page.reload();
    await expect(page.getByRole("table").getByText("Ama Scored").first()).toBeVisible({
      timeout: 10000,
    });
    await page.getByRole("table").getByText("Ama Scored").first().click();
    await page.getByRole("tab", { name: /Details/i }).click();

    const teacherRemarkInput = page.getByLabel("Teacher's Remark", { exact: true });
    await expect(teacherRemarkInput).not.toHaveValue("");

    await page.getByRole("button", { name: "Browse interests" }).click();
    await page.getByRole("button", { name: "Northern" }).click();
    await page.getByRole("button", { name: /Damba Cultural Dance/i }).click();
    await expect(page.getByLabel("Interest / Talent")).toHaveValue("Damba Cultural Dance");

    await page.getByRole("button", { name: "Browse conduct traits" }).click();
    const punctualityTab = page.getByRole("button", { name: "Punctuality", exact: true });
    await expect(punctualityTab).toBeVisible();
    await punctualityTab.click();
    await page.getByRole("button", { name: /Always punctual to school/i }).click();
    await expect(page.getByLabel("Conduct / Character")).toHaveValue(
      "Always punctual to school and morning assembly.",
    );

    await page.getByLabel(/Head Teacher's Remark/i).fill("Excellent leadership this term.");
    await page.getByRole("button", { name: "Close modal" }).click();
    await expect(page.getByText(/Saved just now/i)).toBeVisible({ timeout: 5000 });

    // 5. Verify custom Headteacher Remark & regional interest render on /print
    await page.goto("/print");
    await expect(page.getByText("Excellent leadership this term.").first()).toBeVisible({
      timeout: 10000,
    });
    await expect(page.getByText("Damba Cultural Dance").first()).toBeVisible();

    expect(errors).toEqual([]);
  });
});
