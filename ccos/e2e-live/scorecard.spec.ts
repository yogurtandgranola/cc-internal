import {expect,test} from "@playwright/test";
import pg from "pg";
import AxeBuilder from "@axe-core/playwright";
test("live scorecard displays seeded synthetic observations and restricts anonymous and invalid properties",async({page})=>{
 await page.goto("/operations/scorecard");await expect(page).toHaveURL(/\/login/);
 await page.getByLabel("Email").fill("owner@cornell.test");await page.getByLabel("Password").fill("owner-password-123");await page.getByRole("button",{name:"Sign in"}).click();
 await expect(page.getByTestId("whoami")).toContainText("owner_admin");
 const client=new pg.Client({connectionString:process.env.LIVE_E2E_DB_URL});await client.connect();
 try{await client.query(`insert into public.scorecard_snapshots(property_id,source,report_date,month,received_at,registered_occupied,registered_units,rent_due,rent_cash,cash_paid_units)
 values ('deerfield-mhc','rm_live','2026-12-22','2026-12-01','2026-12-22T12:00:00Z',10,20,1000,800,6)
 on conflict do nothing`);}finally{await client.end();}
 await page.goto("/operations");
 await expect(page).toHaveURL(/operations\/scorecard/);
 await expect(page.getByRole("heading",{name:"Operations scorecard"})).toBeVisible();
 await page.getByRole("combobox",{name:"Property",exact:true}).selectOption("deerfield-mhc");
 await page.getByRole("combobox",{name:"Observation date"}).selectOption("2026-12-22");
 await page.getByRole("button",{name:"Apply"}).click();
 await expect(page.getByRole("heading",{name:"Operations scorecard"})).toBeVisible();
 await expect(page.getByText("80.0%",{exact:true}).first()).toBeVisible();
 await expect(page.getByText("1/1 properties at cutoff").first()).toBeVisible();
 const rights=await new AxeBuilder({page}).analyze();
 expect(rights.violations.filter(v=>v.impact==="serious"||v.impact==="critical").map(v=>v.id)).toEqual([]);
 const api=await page.request.get("/api/properties/deerfield-mhc");expect(api.status()).toBe(200);
 const property=(await api.json()).property;expect(property.name).toBe("Deerfield MHC");
 await page.goto("/operations/deerfield-mhc");await expect(page).toHaveURL(/property=deerfield-mhc/);
 await page.goto("/operations/scorecard?property=unknown");await expect(page.getByRole("heading",{name:"Not found"})).toBeVisible();
});
