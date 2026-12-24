import { expect, test } from "@playwright/test";
import { signIn, signOut } from "./helpers";
const url="/operations/scorecard-preview";
test.skip(process.env.CCOS_SCORECARD_PREVIEW!=="1","Requires explicitly isolated preview mode");
test("owner sees trends, coverage, missing data, and historical and property filters",async({page})=>{
 await signIn(page,"founder@demo.example");await page.goto("/operations");
 await page.getByRole("link",{name:/scorecard preview/i}).click();
 await expect(page.getByTestId("preview-warning")).toContainText("synthetic data only");
 await expect(page.getByTestId("history-table").locator("tbody tr")).toHaveCount(13);
 await expect(page.getByTestId("headline-collections")).toContainText("3/4 properties");
 await expect(page.getByTestId("headline-infill")).toContainText("4/4 properties");
 const grove=page.getByTestId("scorecard-properties").locator("tr").filter({hasText:"Demo Grove"});
 await expect(grove).toContainText("Unavailable");
 await page.getByLabel("Week ending").selectOption("2026-12-15");
 await page.getByRole("combobox",{name:"Property",exact:true}).selectOption("demo-harbor");
 await page.getByRole("button",{name:"Apply"}).click();
 await expect(page.getByTestId("history-table").locator("tbody tr")).toHaveCount(12);
 await expect(page.getByTestId("scorecard-properties").locator("tbody tr")).toHaveCount(1);
 await expect(page.getByTestId("headline-collections")).toContainText("1/1 properties");
 await page.getByTestId("scorecard-properties").getByText("Evidence",{exact:true}).first().click();
 await expect(page.getByTestId("scorecard-properties")).toContainText("received");
});
test("ops manager can review; restricted PM and anonymous users cannot",async({page})=>{
 await signIn(page,"ops@demo.example");await page.goto(url);
 await expect(page.getByTestId("preview-warning")).toBeVisible();
 await signOut(page);await signIn(page,"pm@demo.example");await page.goto(url);
 await expect(page.getByTestId("preview-warning")).toHaveCount(0);
 await page.goto("/");await signOut(page);await page.goto(url);await expect(page).toHaveURL(/\/login/);
});
test("invalid filter cannot silently return another cohort",async({page})=>{
 await signIn(page,"founder@demo.example");await page.goto(url+"?property=unknown");
 await expect(page.getByTestId("preview-warning")).toHaveCount(0);
});
