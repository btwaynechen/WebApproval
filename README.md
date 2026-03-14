# Web Form Approval Copilot

This is a simple local prototype. It does not use login, a database, external APIs, or any outside service.

## Files that were changed or added

- `index.html`
  Changed. The page now shows received date, age, currency view controls, sortable headers for every column, a local audit trail panel, and a simple explanation section in the detail view.

- `style.css`
  Changed. This keeps the page clean and adds light styling for the explanation section, audit trail, currency controls, and sort buttons.

- `script.js`
  Changed. This now calculates age, supports local currency conversion, sorts every table column, stores a simple local audit trail in app state, and builds a short explanation from local mock logic.

- `data.json`
  Changed earlier. The mock approval items now use a mix of original currencies.

- `serve.ps1`
  Changed. It now automatically tries the next local port if the default port is already busy.

- `README.md`
  Changed. This file now explains the explanation section and the other local mock behaviors.

## Fields in each approval item

Each item in `data.json` includes these fields:

- `workflowType`
- `currency`
- `confidence`
- `status`
- `riskFlags`
- `missingInformation`
- `attachments`
- `organization`
- `submittedDate`

The `attachments` field uses simple objects with:

- `filename`
- `type`

## Why the organization field was added

The `organization` field helps identify the requester more clearly.
This is useful when two people may have the same name, or when you do not immediately recognize the name.

## Date and age

The app now shows:

- `Received`
  This is the date the request came in.

- `Age`
  This is how many days the request has been in the queue.

The age is calculated inside the page from the `submittedDate` value.

## Currency view

Each approval item keeps its own original currency in `data.json`.
Examples now include currencies like:

- `USD`
- `NTD`
- `JPY`
- `VND`
- `MXN`
- `EUR`

You can switch the page between:

- `Original`
  Each item shows its own original currency.

- `Single Currency`
  All items are shown in one selected currency.

This conversion is only local mock behavior inside the page.
It uses simple local conversion values in the JavaScript file.

## Explanation section

The detail view now includes three short rationale blocks that match the current workflow model:

- `Why This Looks Approvable`
- `Why This May Need Review`
- `Why This May Need Denial`

The app visually emphasizes the block that best matches the current `recommendedAction`.

This explanation is built only from local mock fields already in the app, such as:

- `recommendedAction`
- `confidence`
- `riskFlags`
- `missingInformation`
- `workflowType`
- `amount`

`missingInformation` is supporting context only.
It can strengthen the review or denial rationale, but it is not treated as its own workflow action.

It is still local mock logic only.
It is not AI-generated.


## Raw Record section

The detail view now includes a `Raw Record` section with a simple show/hide button.
It shows the full underlying mock item data in a formatted JSON block.

This section is secondary on purpose.
The summary, rationale, and action sections still stay as the main view.

The Raw Record section is useful for inspection and debugging.
It also helps prepare the prototype for future read-only BPM integration, where you may want to compare the executive view with the full source record.
## Current workflow model

The prototype now matches a more typical approval system more closely.

The three individual actions are:

- `Approve`
- `Deny`
- `Send for Review`

`missingInformation` is still shown in the detail view, but it is no longer treated as a main action.
It is now supporting context that helps explain why something may need review or denial.

In the mock data:

- `Approve` means the item looks safe to approve.
- `Review` means the item likely needs to be passed on for additional review.
- `Deny` means the item looks high risk or clearly problematic.
## Recommendation buckets

The top selectors are recommendation buckets.
They help you group the queue by likely decision path.
They are not the same thing as final statuses.

The selectors are:

- `All`
  Shows every item.

- `Likely Approve`
  Shows items that are recommended for approval, have no missing information, and have high enough confidence.

- `Review Queue`
  Shows items that are recommended for review, or items that still need follow-up before they look ready.

- `Likely Deny`
  Shows items that are already recommended for denial, or items with stronger local warning signs that suggest denial.

Each selector also shows a small count next to its name.

## How the selector logic works

The app uses local mock logic to place items into these recommendation buckets:

- `Likely Approve`
  `recommendedAction` is `Approve`
  `missingInformation` is empty
  `confidence` is 80 or higher

- `Review Queue`
  `recommendedAction` is `Review`
  or `missingInformation` is not empty
  or there are moderate unresolved risks that do not clearly justify denial
  or confidence is below the likely-approve threshold

- `Likely Deny`
  `recommendedAction` is `Deny`
  or there are several risk flags
  or confidence is very low together with multiple risks


Final statuses stay separate from these recommendation buckets.
A recommendation bucket helps you group the queue before you act.
A final status is what happens after you choose an action, such as `Approved`, `Denied`, or `Sent for Review`.
## Which items are selectable

Only items that are currently safe to approve can be selected.
That means the item must:

- have `recommendedAction` set to `Approve`
- have no entries in `missingInformation`
- have `confidence` of 80 or higher
- not already be `Approved`

Items that do not meet those rules show a disabled checkbox.

## What the batch approve button does

The `Approve Selected Safe Items` button changes all selected eligible items to `Approved` inside the app.
Their status turns green and their rows become muted, just like when you approve one item at a time.

When you are on the `Safe to Approve` filter, you will also see a `Select All Safe Items` checkbox.
That lets you select all visible safe items at once.

This is still only local mock behavior.
It does not save to a database or send anything to a real system.

## Audit trail

The audit trail panel records these actions:

- individual `Approve`
- individual `Send for Review`
- individual `Deny`
- batch `Approve Selected Safe Items`

Each audit entry shows:

- timestamp
- request ID
- title
- action taken

For batch approval, the app creates one audit entry for each approved item.
Those entries are labeled so you can see they came from batch approval.

The audit trail is local-only and temporary.
It is stored only in the page while the app is open.
If you refresh the page, the audit trail starts over.

## Sorting

Every table column can now be sorted in ascending or descending order.

Click the column name to switch the sort direction.

## Where the mock data lives

- The mock data lives in `data.json`.
- That file is in the same folder as the app files.

## How to edit the mock data later

1. Open `data.json` in a text editor.
2. Find the approval item you want to change.
3. Edit values like title, requester, organization, workflow type, amount, currency, confidence, status, risk flags, missing information, or submitted date.
4. Save the file.
5. Refresh the browser page.

## How to run the app

1. Open PowerShell in this folder.
2. Type this command:

```powershell
powershell -ExecutionPolicy Bypass -File .\serve.ps1
```

3. Press Enter.
4. The script will try port 8000 first and then move to the next free local port if needed.
5. Your browser should open automatically.






## BPM connector

There is now a very small read-only BPM connector for early testing.

What it does:

- opens the BPM login page in a Playwright browser
- lets you log in manually
- opens the BPM queue page (or brings you back to it if the BPM sends you somewhere else after login)
- reads the visible queue rows
- opens one selected visible item in read-only mode
- reads detail data from the BPM form page
- prints the queue items and the selected item detail to the console as JSON

This connector is read-only.
It does not approve, deny, send for review, or write anything back to the BPM system.

Files for the connector:

- `package.json`
  Adds the Playwright dependency and a simple run command.

- `.env.example`
  Shows the environment variables you need.

- `.env`
  Optional local file for your BPM URLs so you do not need to set them again every time you open PowerShell.

- `bpm-connector.js`
  Runs the browser, pauses for manual login, opens the queue page, prints visible rows, then opens only the first visible item to read detail fields and attachment names.

- `bpm-selectors.js`
  Holds the selectors and label mappings in one simple place so they are easy to edit later.

Environment variables:

- `BPM_BASE_URL`
  The BPM login page URL.

- `BPM_QUEUE_URL`
  The BPM inbox or approval queue URL.
  This is optional if the queue is the same page after login, but it is usually helpful to set it.

The connector also checks for a local `.env` file in this folder.
If `.env` exists, it loads those values automatically before checking PowerShell environment variables.
This keeps repeated local testing simpler.

## Selector-first detail extraction

The detail reader now tries BPM-specific selectors and label mappings first.
Only after that does it fall back to generic visible-text parsing.

This makes the output cleaner and easier to improve over time.

The detail output is now split into two main parts:

- `selectorExtracted`
  These are fields pulled from BPM-specific selectors or DOM label matching first.

- `fallbackExtracted`
  These are fields pulled from generic visible text only when needed.

There is also a smaller `debugExtracted` block.
This keeps a trimmed set of extra debug rows and input values without letting noisy raw fields take over the main result.

This makes it easier to see which fields feel more stable and which fields still need selector tuning.

For multi-item validation, the connector also prints a smaller normalized summary for each selected visible queue item.
That summary is meant for quick comparison across several requests.
The full detail object is still available when you need debugging.

## Queue row parsing cleanup

The queue row reader is now more conservative about the last visible queue column.

This helps avoid putting a vendor name, supplier name, or request subject into the `amount` field by mistake.

The current rule is simple:

- only treat that trailing queue value as `amount` when it really looks like a business amount
- require digits in the value
- allow a normal amount shape such as a plain number, a number with commas, or a value with a currency code or symbol
- leave `amount` empty when the trailing value looks like a company name, supplier name, or subject text instead

This keeps queue parsing safer and easier to understand.
It also keeps the existing queue fields stable:

- `title`
- `workflowType`
- `requester`
- `submittedDate`
- `holdDays`
- `currentApprover`
## Fields currently targeted first

The connector now tries to pull these fields first:

- `formNumber`
- `applicant`
- `department`
- `officeLocation`
- `reimbursementOffice`
- `reimbursementCurrency`
- `externalRecipient`
- `paymentCurrency`
- payment total fields
- expense line items
- approval history
- attachments with names paired to links when possible

These fields are defined in `bpm-selectors.js` so you can adjust them later without changing the main connector flow.

## Expense line item cleanup

Expense line items are now cleaned up in three simple ways:

- duplicate rows are removed with a simple signature rule
- attachment names inside a line item are split into a filename array when possible
  The current rule is conservative: it splits when one file extension is followed by another likely filename.
- the original raw row text is still kept for debugging

The current deduplication rule is intentionally simple.
It treats two expense rows as the same if they have the same:

- item number
- receipt date
- type
- description
- payment amount

This is easy to understand and easy to change later if needed.

## Debug fields

The old large raw field list was noisy.
The connector now keeps a smaller `debugExtracted` section instead.

That debug block keeps:

- a short trimmed list of field rows
- input values that may still help when selector tuning is needed

This keeps the main detail object cleaner while still leaving enough detail for debugging.

The debug cleanup is now a little stricter:

- rows with `undefined` are skipped
- obvious UI-only rows like `Table` and `Graph` are skipped
- fallback values that only look like another label are skipped
- hidden or placeholder-like input values are reduced in `debugExtracted`

This is still meant to help selector tuning, but it should now be less noisy on the current Jupiter sample.

## What still needs validation on a different request type

These parts still need validation on a different BPM sample, especially a purchase or vendor-payment request:

- `externalRecipient`
- requests that really contain supplier data
- requests with more than one expense line item
- requests with different attachment patterns, especially if filenames contain unusual separators or spacing
- requests where a real business attachment and a guide/help link appear in the same section in a different order
- requests with different approval history layouts
- payment totals on requests that use different decimal formats or currency display styles
- queue rows where the last visible column really is a monetary amount instead of a supplier or subject value
- queue rows from other BPM inbox views that use a different visible column order
## Normalized summary vs full detail

The connector now prints results in two layers during a multi-item validation run:

- normalized summary
  This is the short comparison-friendly view for each selected visible queue item.
  It includes queue index, applicant, currencies, payment totals summary, current approver, attachment count, and expense line item count.
  The attachment count now focuses on business-relevant documents and skips obvious guide or help links.
  The payment totals now include both a raw value and a simple display-friendly value.

- full detail extraction
  This is the larger read-only JSON object with:
  - `selectorExtracted`
  - `fallbackExtracted`
  - `debugExtracted`

Use the normalized summary when you want to compare several visible requests quickly.
Use the full detail object when you need to inspect one request more deeply.
## Attachment count and payment totals

The normalized summary now treats `attachmentCount` as a business-document count.
It keeps simple BPM documents like invoices, receipts, PDFs, spreadsheets, and download links.
It skips obvious guide or help links, such as the user guide link that appears on these forms.

The full detail extraction still keeps the full attachment list.
The normalized summary also keeps a small debug count for the total top-level attachment list before filtering.

The payment totals in the normalized summary now include two simple values for each total:

- `raw`
  This is the normalized value coming from the selector-based extraction.

- `display`
  This is a lightly formatted version meant to be easier to read quickly.

This is intentionally simple.
It is not a full currency-formatting system yet.

## Stable vs fallback fields

Stable fields are the ones currently attempted through selector-first logic.
Examples include:

- form number
- applicant
- department
- office location
- reimbursement currency
- payment totals
- expense line items
- approval history
- attachment links and names

Fallback fields come from the visible page text.
These are still useful for debugging, but they are more likely to be noisy.

## Where to edit selectors later

Open `bpm-selectors.js`.
That file is the main place to edit:

- detail field labels
- payment total labels
- expense line item row selectors
- approval history row selectors
- attachment selectors

If a field is missing or noisy, start there first.

## Current Jupiter behavior

For the YFY Jupiter queue style, the connector pairs two queue tables:

- one title/comment table
- one detail-row table

It also reads the opened BPM form from the correct `main` frame.

For JavaScript-heavy BPM pages, the connector still keeps fallback visible-text parsing so you can inspect the raw form text when selectors are not enough yet.

How to run the BPM connector:

1. Install Node.js first if it is not already installed.
2. Open PowerShell in this folder.
3. Install the package:

```powershell
npm install
```

4. Install the Playwright browser:

```powershell
npx playwright install chromium
```

5. Choose one setup option:

Option A: use the local `.env` file
- Put `BPM_BASE_URL` and `BPM_QUEUE_URL` in `.env`
- Then you can skip setting them in PowerShell

Option B: set them in PowerShell for the current window only

```powershell
$env:BPM_BASE_URL="https://your-bpm-login-page"
$env:BPM_QUEUE_URL="https://your-bpm-queue-page"
```

6. Run the connector:

```powershell
npm run bpm:queue
```

7. Choose a visible queue item in one of these simple ways:

- single item by index

```powershell
npm run bpm:queue -- --item-index=1
```

- first few visible items for a cautious validation pass

```powershell
npm run bpm:queue -- --item-count=2
```

- specific visible queue items by index

```powershell
npm run bpm:queue -- --item-indices=0,2
```

8. If you want the shorter multi-item run to also print the full detail JSON objects, add this:

```powershell
npm run bpm:queue -- --item-count=2 --full-details=true
```

The visible queue index is zero-based.
That means:

- `0` is the first visible row
- `1` is the second visible row
- `2` is the third visible row

For a first cautious multi-item validation pass, start with `2` visible items.
That is usually enough to compare shapes without making the manual click flow tiring.













