# Green Cider Investments demo

An interactive retail operations proposal for Green Cider Investments in Zambia. Daily Sales Desk, Administration and Owner Portal are three views of the same fictional dataset. The demo opens on Daily Sales Desk with a business date of 06 Dec 2026. Use the sidebar to switch roles and the calendar in the top bar to change the business date.

## Run and test locally

Use Node.js 22.12 or a newer supported LTS and an installed Chrome or Edge browser.

```sh
npm ci
npm run dev
npm run build
npm test
```

The test suite serves the production build locally. It uses Chrome by default. Set `BROWSER_CHANNEL=msedge` to use Microsoft Edge. To serve the build yourself, run `npm run preview`.

## Walk through the demo

1. In **Daily Sales Desk**, enter a K13,200 sale in Shop 05 with a K10,000 Airtel Money payment and an optional receipt number. Open the sale and add K3,200. The sale is now **Not collected** until the customer picks it up. For a fully paid new sale, choose **Collected** at entry if the customer has already picked it up. Linking a tracked product deducts verified stock once, when collection is recorded.
2. Open **Choose dates** on **Daily sales** and select **All dates**. Select **By shop** and **Shop 05** to see the 05 Nov and 04 Nov groups. Use **Outstanding** or **Not collected** to filter the register in place. The **Outstanding Payments** page opens grouped by sale date. The **Not collected** page counts units awaiting pickup. **Export transactions** creates one Excel worksheet using the active dates and filters. Each split payment has its own row, including payments received for earlier sales that match the filters. Status is evaluated at the end of the selected period.
3. In **Administration**, review lay-by instalments, log a customer or warehouse return, create a supplier dispatch and print the A4 handover or save it as PDF. Record a partial receipt and change the customer outcome independently. For an exchange, enter the item chosen by the customer and any agreed top-up. Use **Settings** to start or restart the walkthrough.
4. **Operations Overview** defaults to the current demo month through the business date. Administration supports periods up to two months. Owner Overview and Sales Performance also offer six- and twelve-month views. In **Reports**, choose a report and period for the preview, print view or Excel download. **Custom dates** opens the date inputs. The Returns & Suppliers report shows activity in the period alongside open follow-up as of the business date. Collections by method is available in the Owner Portal.
5. In **Inventory**, use **Add product**, **Opening count** and **Receive stock** to bring stock on one location at a time. The onboarding table tracks verified counts against the product-location pairs registered for counting. Use **Administration → Reports → Import Excel** to download a sales, returns or opening-count template. Select a worksheet, map its columns and review each row before confirming. Sales templates require a separate unit price. Blank Paid means unpaid. Enter shop codes as text to preserve leading zeroes. Verified counts require quantities for available and damaged units. Leave those fields blank for unknown counts. Historical mixed-format stock-return sheets require assisted reconciliation.

## Demo assumptions

- Currency is Zambian kwacha. Money is stored as integer ngwee. The business timezone is Africa/Lusaka. Sales are booked by sale date and collections are measured by payment date. The operations workbook labels current snapshots separately from period sales and payments.
- Lay-by uses two calendar months, followed by a simple penalty of 10% of the original price per completed overdue month. Instalments settle principal first. Lay-by remains separate from ordinary sales reports. Fully paid sales and lay-bys use **Not collected** until pickup.
- Inventory is proposed. Only verified opening counts support stock movements. Customer-owned returns have a separate register and supplier receipts do not create saleable stock. Real rollout needs approved opening counts, return procedures and report requirements.
- Role switching, users, compliance reminders and proposed scheduled reports are presentation features. State is stored per browser and site origin. Settings supports JSON backup, validated restore and confirmed reset. For multi-device operations, scope authentication, access, data protection and a shared backend separately.
- The SmartFarms reference informed card hierarchy, expandable records and compact report filters. The original stock workbook and handover are excluded from Git and the published build. All demo transactions, contacts and supplier labels are illustrative.

## Deploy from Git to Netlify

1. In Netlify, go to **Add new project → Import an existing project**, choose GitHub and grant access to `Jooshua07/greenciderdemo`.
2. Select `main` as the production branch. Leave the base directory blank. Use `npm run build` as the build command and `dist` as the publish directory. `netlify.toml` records the settings and pins Node.js 22.
3. Choose **Deploy**. Open the deployed URL and refresh a route such as `/#/owner/reports`. Browser-local data on a localhost, preview or production URL belongs to that specific origin.

[Netlify instructions for Git deployment](https://docs.netlify.com/start/quickstarts/deploy-from-repository/)
