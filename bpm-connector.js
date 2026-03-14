const fs = require("node:fs");
const path = require("node:path");
const readline = require("node:readline/promises");
const process = require("node:process");
const { chromium } = require("playwright");
const selectors = require("./bpm-selectors");
const { buildDashboardDebugSnapshot } = require("./bpm-normalize");

function loadDotEnv() {
  const envPath = path.join(__dirname, ".env");

  if (!fs.existsSync(envPath)) {
    return;
  }

  const lines = fs.readFileSync(envPath, "utf8").split(/\r?\n/);

  for (const line of lines) {
    const trimmed = line.trim();

    if (!trimmed || trimmed.startsWith("#")) {
      continue;
    }

    const separatorIndex = trimmed.indexOf("=");
    if (separatorIndex === -1) {
      continue;
    }

    const key = trimmed.slice(0, separatorIndex).trim();
    const rawValue = trimmed.slice(separatorIndex + 1).trim();
    const value = rawValue.replace(/^("|')(.*)\1$/, "$2");

    if (key && !process.env[key]) {
      process.env[key] = value;
    }
  }
}

loadDotEnv();

const dashboardDebugSnapshotPath = path.join(__dirname, "bpm-dashboard-debug.json");

function requiredEnv(name) {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing environment variable: ${name}`);
  }

  return value;
}

function parseNonNegativeInteger(value, fallbackValue) {
  const parsed = Number.parseInt(value, 10);
  return Number.isInteger(parsed) && parsed >= 0 ? parsed : fallbackValue;
}

function parseBooleanFlag(name) {
  const arg = process.argv.find((value) => value.startsWith(`--${name}=`));
  const rawValue = arg ? arg.split("=")[1] : process.env[`BPM_${name.replace(/-/g, "_").toUpperCase()}`] || "";
  return /^(1|true|yes)$/i.test(rawValue);
}

function parseIndexList(value) {
  if (!value) {
    return [];
  }

  return Array.from(new Set(
    value
      .split(",")
      .map((part) => Number.parseInt(part.trim(), 10))
      .filter((part) => Number.isInteger(part) && part >= 0)
  )).sort((left, right) => left - right);
}

function getSelectionConfig() {
  const indexArg = process.argv.find((value) => value.startsWith("--item-index="));
  const indicesArg = process.argv.find((value) => value.startsWith("--item-indices="));
  const countArg = process.argv.find((value) => value.startsWith("--item-count="));

  const singleIndex = parseNonNegativeInteger(indexArg ? indexArg.split("=")[1] : process.env.BPM_ITEM_INDEX || "0", 0);
  const indexList = parseIndexList(indicesArg ? indicesArg.split("=")[1] : process.env.BPM_ITEM_INDICES || "");
  const itemCount = parseNonNegativeInteger(countArg ? countArg.split("=")[1] : process.env.BPM_ITEM_COUNT || "0", 0);

  if (indexList.length) {
    return {
      mode: "indices",
      indices: indexList,
      showFullDetails: parseBooleanFlag("full-details")
    };
  }

  if (itemCount > 1) {
    return {
      mode: "count",
      count: itemCount,
      showFullDetails: parseBooleanFlag("full-details")
    };
  }

  return {
    mode: "single",
    indices: [singleIndex],
    showFullDetails: true
  };
}

function resolveSelectedIndices(items, config) {
  if (config.mode === "indices") {
    return config.indices.filter((index) => index < items.length);
  }

  if (config.mode === "count") {
    const count = Math.min(config.count, items.length);
    return Array.from({ length: count }, (_, index) => index);
  }

  return config.indices.filter((index) => index < items.length);
}
function looksLikeDate(value) {
  return /^\d{4}-\d{2}-\d{2}/.test(value);
}

function looksLikeAmount(value) {
  const normalized = normalizeText(value);
  if (!normalized || !/\d/.test(normalized)) {
    return false;
  }

  return /^(?:[A-Z]{3}\s*)?[$€¥£]?\s*-?\d[\d,]*(?:\.\d+)?(?:\s*[A-Z]{3})?$/.test(normalized);
}

function cleanTitle(text) {
  const firstLine = normalizeText((text || "").split("\n")[0]);
  return firstLine.replace(/\s+Summary information\s+[\u2013\u2014-]\s+Comment$/i, "").trim();
}

function deriveWorkflowType(title) {
  const cleanedTitle = cleanTitle(title || "");
  if (!cleanedTitle) {
    return "";
  }

  return cleanedTitle.replace(/\s+\d+$/, "").trim();
}

function normalizeText(value) {
  return (value || "").replace(/\s+/g, " ").trim();
}

function getKnownLabels(mapping) {
  return new Set(
    Object.values(mapping || {})
      .flat()
      .map((label) => normalizeText(label))
      .filter(Boolean)
  );
}

function isLikelyUiOnlyText(value) {
  const normalized = normalizeText(value);
  if (!normalized) {
    return true;
  }

  return /^undefined(?:\s|$)/i.test(normalized)
    || /^(table|graph|form notice|fill comments)$/i.test(normalized)
    || /^column settings\b/i.test(normalized);
}

function isLikelyFallbackValue(value, knownLabels) {
  const normalized = normalizeText(value);
  if (!normalized) {
    return false;
  }

  if (isLikelyInstructionText(normalized) || isLikelyUiOnlyText(normalized)) {
    return false;
  }

  return !knownLabels.has(normalized);
}

function getQueueAmount(cells) {
  const trailingValue = normalizeText(cells[4] || "");
  return looksLikeAmount(trailingValue) ? trailingValue : "";
}

function isLikelyInstructionText(value) {
  const normalized = normalizeText(value);
  return normalized.startsWith(String.fromCharCode(9733)) || /please specify|please select|please be noted/i.test(normalized);
}

function extractFilename(text) {
  const match = (text || "").match(/[\w\-.()\u00C0-\u017F\u4E00-\u9FFF ]+\.(pdf|xls|xlsx|doc|docx|ppt|pptx|zip|jpg|jpeg|png)/i);
  return match ? match[0].trim() : "";
}

function extractFilenames(text) {
  const pattern = /(.+?\.(?:pdf|xls|xlsx|doc|docx|ppt|pptx|zip|jpg|jpeg|png))(?=\s+[A-Za-z0-9\u00C0-\u017F\u4E00-\u9FFF_.()\-]+\.(?:pdf|xls|xlsx|doc|docx|ppt|pptx|zip|jpg|jpeg|png)|$)/gi;
  const matches = Array.from((text || "").matchAll(pattern), (match) => normalizeText(match[1] || "")).filter(Boolean);
  return Array.from(new Set(matches));
}

function pickPreferredValue(values) {
  const cleaned = values.map((value) => normalizeText(value)).filter(Boolean);
  const visibleAmounts = cleaned.filter((value) => /\d/.test(value) && !/^0(?:[.,]0+)?$/.test(value));
  return visibleAmounts[0] || cleaned[0] || "";
}

function buildLineList(visibleText) {
  return visibleText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

function createLabelLookup(lines) {
  const lookup = new Map();

  for (let index = 0; index < lines.length - 1; index += 1) {
    const label = lines[index];
    const value = lines[index + 1];

    if (!label || !value || label === value) {
      continue;
    }

    if (isLikelyInstructionText(value) || /^undefined$/i.test(value)) {
      continue;
    }

    if (!lookup.has(label)) {
      lookup.set(label, value);
    }
  }

  return lookup;
}

function extractFallbackFields(labelMap, lines, mapping) {
  const result = {};
  const knownLabels = getKnownLabels(mapping);

  for (const [fieldName, labels] of Object.entries(mapping)) {
    let value = "";
    let matchedLabel = "";

    for (const label of labels) {
      if (labelMap.has(label)) {
        const candidate = labelMap.get(label);
        if (!isLikelyFallbackValue(candidate, knownLabels)) {
          continue;
        }

        value = candidate;
        matchedLabel = label;
        break;
      }
    }

    if (!value) {
      for (let index = 0; index < lines.length - 1; index += 1) {
        if (labels.includes(lines[index])) {
          const candidate = lines[index + 1] || "";
          if (isLikelyFallbackValue(candidate, knownLabels)) {
            value = candidate;
            matchedLabel = lines[index];
            break;
          }
        }
      }
    }

    result[fieldName] = {
      value,
      matchedLabel,
      source: value ? "visible-text" : ""
    };
  }

  return result;
}

function parseVisibleTextFields(visibleText) {
  const lines = buildLineList(visibleText);
  const fields = [];
  const knownDetailLabels = getKnownLabels(selectors.detailFieldLabels || {});
  const knownTotalLabels = getKnownLabels(selectors.paymentTotalLabels || {});
  const knownLabels = new Set([...knownDetailLabels, ...knownTotalLabels]);

  for (let index = 0; index < lines.length - 1; index += 1) {
    const label = lines[index];
    const value = lines[index + 1];

    if (!label || !value) {
      continue;
    }

    if (label === value) {
      continue;
    }

    if (label.length > 80) {
      continue;
    }

    if (/^[?\[]/.test(label)) {
      continue;
    }

    if (/^[0-9]+$/.test(label)) {
      continue;
    }

    if (isLikelyUiOnlyText(label) || !isLikelyFallbackValue(value, knownLabels)) {
      continue;
    }

    fields.push({ label, value });
  }

  return fields;
}

function extractSectionLines(lines, startMarker, endMarker) {
  const startIndex = lines.findIndex((line) => line === startMarker);
  if (startIndex === -1) {
    return [];
  }

  const endIndex = endMarker
    ? lines.findIndex((line, index) => index > startIndex && line === endMarker)
    : -1;

  return lines.slice(startIndex + 1, endIndex === -1 ? undefined : endIndex);
}

function fallbackExpenseLineItems(lines) {
  const sectionLines = extractSectionLines(lines, selectors.expenseSectionStart, selectors.expenseSectionEnd);
  const items = [];

  for (let index = 0; index < sectionLines.length; index += 1) {
    if (/^\d+\s*\t?\s*\d{4}-\d{2}-\d{2}/.test(sectionLines[index])) {
      const item = { row: sectionLines[index] };
      const nextLine = sectionLines[index + 1] || "";
      if (/\b(?:USD|NTD|EUR|JPY|VND|MXN|MXD)\b/.test(nextLine)) {
        item.amounts = nextLine;
      }
      items.push(item);
    }
  }

  return items;
}

function fallbackApprovalHistory(lines) {
  const sectionLines = extractSectionLines(lines, selectors.approvalHistoryStart, selectors.approvalHistoryEnd);
  const items = [];

  for (let index = 0; index < sectionLines.length; index += 1) {
    if (/^\d+\t/.test(sectionLines[index])) {
      const item = {
        step: sectionLines[index],
        role: sectionLines[index + 1] || "",
        result: sectionLines[index + 2] || "",
        timestamp: sectionLines[index + 3] || ""
      };
      items.push(item);
    }
  }

  return items;
}

async function textOrEmpty(scope, selector) {
  if (!selector) {
    return "";
  }

  const locator = scope.locator(selector).first();
  if (await locator.count().catch(() => 0) === 0) {
    return "";
  }

  return normalizeText(await locator.innerText().catch(() => ""));
}

async function readRowCells(row) {
  const cellLocator = row.locator(selectors.queueCell || "td");
  const cells = await cellLocator.allInnerTexts();
  return cells.map((text) => normalizeText(text)).filter(Boolean);
}

async function isRowInViewport(row, page) {
  const box = await row.boundingBox().catch(() => null);
  if (!box) {
    return false;
  }

  const viewport = page.viewportSize() || { width: 1280, height: 720 };
  return box.y >= 0 && box.y + box.height <= viewport.height;
}

function isTitleOnlyRow(cells) {
  if (!cells.length) {
    return false;
  }

  return cells.length === 1 || cells.some((value) => value.includes(selectors.titleRowMarker || "Summary information"));
}

function buildItemFromCells(cells, pendingTitle, rowIndex) {
  const requester = cells[0] || "";
  const submittedDate = cells[1] || "";
  const age = cells[2] || "";
  const currentApprover = cells[3] || "";
  const title = pendingTitle || "";

  return {
    rowIndex,
    title,
    requester,
    submittedDate,
    age,
    status: "",
    amount: getQueueAmount(cells),
    workflowType: deriveWorkflowType(title),
    currentApprover,
    rawCells: cells
  };
}

async function ensureQueuePage(page, queueUrl) {
  const preferredPath = selectors.queuePreferredPath || "";
  if (preferredPath && !page.url().includes(preferredPath)) {
    await page.goto(queueUrl, { waitUntil: "domcontentloaded" });
  }
}

async function inspectQueueTables(page) {
  const tables = page.locator("table");
  const tableCount = await tables.count().catch(() => 0);
  const diagnostics = [];

  for (let tableIndex = 0; tableIndex < tableCount; tableIndex += 1) {
    const table = tables.nth(tableIndex);
    const isVisible = await table.isVisible().catch(() => false);
    if (!isVisible) {
      continue;
    }

    const rows = table.locator("tr");
    const rowCount = await rows.count().catch(() => 0);
    let requestLikeRows = 0;
    const sampleRows = [];
    const headers = (await table.locator("th").allInnerTexts().catch(() => []))
      .map((text) => normalizeText(text))
      .filter(Boolean);
    const classes = await table.getAttribute("class").catch(() => "");
    const id = await table.getAttribute("id").catch(() => "");
    const tableTextPreview = normalizeText((await table.innerText().catch(() => "")).slice(0, 300));

    for (let rowIndex = 0; rowIndex < rowCount; rowIndex += 1) {
      const row = rows.nth(rowIndex);
      const rowVisible = await row.isVisible().catch(() => false);
      if (!rowVisible) {
        continue;
      }

      const cells = await readRowCells(row);
      if (!cells.length) {
        continue;
      }

      if (looksLikeDate(cells[1] || "")) {
        requestLikeRows += 1;
        if (sampleRows.length < 3) {
          sampleRows.push(cells);
        }
      }
    }

    diagnostics.push({
      tableIndex,
      id: id || "",
      className: classes || "",
      headers,
      rowCount,
      requestLikeRows,
      sampleRows,
      tableTextPreview
    });
  }

  return diagnostics;
}

async function readVisibleQueueItems(page) {
  const diagnostics = await inspectQueueTables(page);
  const queueTables = diagnostics
    .filter((table) => table.requestLikeRows > 0)
    .sort((left, right) => right.requestLikeRows - left.requestLikeRows);
  const bestTable = queueTables[0];

  if (!bestTable) {
    return { items: [], diagnostics };
  }

  const detailTable = page.locator("table").nth(bestTable.tableIndex);
  const detailRows = detailTable.locator("tr");
  const detailRowCount = await detailRows.count();
  const titleTableIndex = bestTable.tableIndex > 0 ? bestTable.tableIndex - 1 : -1;
  const titleRows = titleTableIndex >= 0 ? page.locator("table").nth(titleTableIndex).locator("tr") : null;
  const items = [];

  for (let index = 0; index < detailRowCount; index += 1) {
    const detailRow = detailRows.nth(index);
    const isVisible = await detailRow.isVisible().catch(() => false);
    const inViewport = await isRowInViewport(detailRow, page);

    if (!isVisible || !inViewport) {
      continue;
    }

    const cells = await readRowCells(detailRow);
    if (!cells.length || !looksLikeDate(cells[1] || "")) {
      continue;
    }

    let title = "";
    if (titleRows) {
      const titleRow = titleRows.nth(index);
      const titleVisible = await titleRow.isVisible().catch(() => false);
      if (titleVisible) {
        const titleCells = await readRowCells(titleRow);
        if (titleCells.length) {
          title = cleanTitle(titleCells[0]);
        }
      }
    }

    items.push(buildItemFromCells(cells, title, index));
  }

  return {
    items,
    diagnostics,
    selectedTableIndex: bestTable.tableIndex,
    titleTableIndex: titleTableIndex >= 0 ? titleTableIndex : null
  };
}

async function waitForManualDetailOpen(context, queuePage) {
  const beforePages = context.pages();
  await queuePage.waitForTimeout(1000);

  const afterPages = context.pages();
  const newPages = afterPages.filter((page) => !beforePages.includes(page));
  if (newPages.length) {
    const detailPage = newPages[newPages.length - 1];
    await detailPage.waitForLoadState("domcontentloaded").catch(() => {});
    return detailPage;
  }

  const nonQueuePages = afterPages.filter((page) => page !== queuePage && page.url() !== queuePage.url());
  if (nonQueuePages.length) {
    return nonQueuePages[nonQueuePages.length - 1];
  }

  return queuePage;
}

async function closeDetailPageIfNeeded(detailPage, queuePage) {
  if (detailPage && detailPage !== queuePage && !detailPage.isClosed()) {
    await detailPage.close().catch(() => {});
  }
}

async function readFrameText(frame) {
  return frame.evaluate(() => {
    const body = document.body;
    const root = document.documentElement;
    const bodyText = body?.innerText || body?.textContent || "";
    const rootText = root?.innerText || root?.textContent || "";
    return (bodyText || rootText || "").trim();
  }).catch(() => "");
}

function scoreFrame(frame, visibleText) {
  let score = visibleText.length;
  const frameUrl = frame.url();
  const preview = visibleText.slice(0, 400);

  if (frameUrl.includes("/BPM/Forms/")) {
    score += 5000;
  }

  if ((frame.name() || "").toLowerCase() === "main") {
    score += 3000;
  }

  if (/Applicant|Form No|EMPLOYEE INFORMATION|Approve List|Payment Currency|General Expenses Claim/i.test(visibleText)) {
    score += 4000;
  }

  if (/^body\s*\{/i.test(preview)) {
    score -= 6000;
  }

  if (/require\(\[|bg\.bpm\.form\.init|Loading \.\.\./i.test(visibleText)) {
    score -= 5000;
  }

  return score;
}

async function readBestFrame(page) {
  await page.waitForTimeout(1500);

  const allFrames = [];
  let best = {
    frame: page.mainFrame(),
    visibleText: "",
    frameUrl: page.url(),
    frameName: "main",
    score: Number.NEGATIVE_INFINITY,
    allFrames
  };

  for (const frame of page.frames()) {
    const visibleText = await readFrameText(frame);
    const score = scoreFrame(frame, visibleText);
    const frameInfo = {
      name: frame.name() || "",
      url: frame.url(),
      textLength: visibleText.length,
      score,
      textPreview: visibleText.slice(0, 200)
    };
    allFrames.push(frameInfo);

    if (score > best.score) {
      best = {
        frame,
        visibleText,
        frameUrl: frame.url(),
        frameName: frame.name() || "",
        score,
        allFrames
      };
    }
  }

  return best;
}

async function extractFieldsBySelectors(frame, mapping) {
  return frame.evaluate(({ mapping, rootSelector }) => {
    function clean(value) {
      return (value || "").replace(/\s+/g, " ").trim();
    }

    function isInstruction(value) {
      return clean(value).startsWith(String.fromCharCode(9733));
    }

    function labelSet(mappingObject) {
      return new Set(Object.values(mappingObject).flat().map((label) => clean(label)));
    }

    const allKnownLabels = labelSet(mapping);

    function isUseful(value, label) {
      const normalized = clean(value);
      if (!normalized || normalized === clean(label)) {
        return false;
      }

      if (/^undefined$/i.test(normalized)) {
        return false;
      }

      if (isInstruction(normalized)) {
        return false;
      }

      if (allKnownLabels.has(normalized)) {
        return false;
      }

      return true;
    }

    function readRowInputs(row, label) {
      const inputs = Array.from(row.querySelectorAll("input, textarea, select"));
      const values = inputs
        .map((input) => {
          const type = (input.getAttribute("type") || input.tagName || "").toLowerCase();
          if (type === "hidden") {
            return "";
          }

          const inputValue = clean(input.value || input.getAttribute("value") || "");
          return inputValue;
        })
        .filter((value) => isUseful(value, label));

      return values[0] || "";
    }

    function tryRowValue(element, label) {
      const row = element.closest("tr");
      if (!row) {
        return null;
      }

      const inputValue = readRowInputs(row, label);
      if (inputValue) {
        return { value: inputValue, method: "row-input" };
      }

      const cells = Array.from(row.querySelectorAll("th, td"));
      const normalizedCells = cells.map((cell) => clean(cell.innerText));
      const labelIndex = normalizedCells.findIndex((cell) => cell === clean(label));

      if (labelIndex !== -1) {
        for (let index = labelIndex + 1; index < normalizedCells.length; index += 1) {
          if (isUseful(normalizedCells[index], label)) {
            return { value: normalizedCells[index], method: "row-cell" };
          }
        }
      }

      return null;
    }

    function trySiblingValue(element, label) {
      let sibling = element.nextElementSibling;
      while (sibling) {
        const inputValue = readRowInputs(sibling, label);
        if (inputValue) {
          return { value: inputValue, method: "next-sibling-input" };
        }

        const text = clean(sibling.innerText);
        if (isUseful(text, label)) {
          return { value: text, method: "next-sibling" };
        }
        sibling = sibling.nextElementSibling;
      }
      return null;
    }

    function tryParentValue(element, label) {
      const parent = element.parentElement;
      if (!parent) {
        return null;
      }

      const inputValue = readRowInputs(parent, label);
      if (inputValue) {
        return { value: inputValue, method: "parent-input" };
      }

      const parentText = clean(parent.innerText);
      if (!parentText) {
        return null;
      }

      const labelText = clean(label);
      const withoutLabel = clean(parentText.replace(labelText, ""));
      if (isUseful(withoutLabel, label)) {
        return { value: withoutLabel, method: "parent-text" };
      }

      return null;
    }

    function tryFollowingValue(candidates, startIndex, label) {
      for (let index = startIndex + 1; index < Math.min(candidates.length, startIndex + 8); index += 1) {
        const text = clean(candidates[index].innerText);
        if (isUseful(text, label)) {
          return { value: text, method: "following-node" };
        }
      }
      return null;
    }

    const root = document.querySelector(rootSelector || "body") || document.body;
    const candidates = Array.from(root.querySelectorAll("td, th, label, span, div, strong, b")).filter((node) => clean(node.innerText));
    const result = {};

    for (const [fieldName, labels] of Object.entries(mapping)) {
      let match = { value: "", matchedLabel: "", method: "" };

      for (const label of labels) {
        const exactMatches = candidates
          .map((node, index) => ({ node, index, text: clean(node.innerText) }))
          .filter((entry) => entry.text === clean(label));

        for (const entry of exactMatches) {
          const found =
            tryRowValue(entry.node, label) ||
            trySiblingValue(entry.node, label) ||
            tryParentValue(entry.node, label) ||
            tryFollowingValue(candidates, entry.index, label);

          if (found && found.value) {
            match = {
              value: found.value,
              matchedLabel: label,
              method: found.method
            };
            break;
          }
        }

        if (match.value) {
          break;
        }
      }

      result[fieldName] = match;
    }

    return result;
  }, {
    mapping,
    rootSelector: selectors.detailRoot || "body"
  }).catch(() => {
    const emptyResult = {};
    for (const fieldName of Object.keys(mapping)) {
      emptyResult[fieldName] = { value: "", matchedLabel: "", method: "" };
    }
    return emptyResult;
  });
}

function dedupeBySignature(items, signatureBuilder) {
  const seen = new Set();
  const deduped = [];

  for (const item of items) {
    const signature = signatureBuilder(item);
    if (!signature || seen.has(signature)) {
      continue;
    }

    seen.add(signature);
    deduped.push(item);
  }

  return deduped;
}

function parseExpenseLineItem(cells) {
  const filteredCells = cells.filter((cell) => !/^undefined/i.test(cell) && !isLikelyInstructionText(cell));
  const itemIndex = filteredCells.findIndex((cell) => /^\d+$/.test(cell));
  const dateIndex = filteredCells.findIndex((cell) => looksLikeDate(cell));
  const currencyIndexes = filteredCells
    .map((cell, index) => ({ cell, index }))
    .filter((entry) => /^(USD|NTD|EUR|JPY|VND|MXN|MXD)$/.test(entry.cell));

  if (itemIndex === -1 || dateIndex === -1 || currencyIndexes.length < 2) {
    return null;
  }

  const firstCurrencyIndex = currencyIndexes[0].index;
  const secondCurrencyIndex = currencyIndexes[1].index;
  const amountBeforePayment = filteredCells[firstCurrencyIndex + 1] || "";
  const exchangeRate = filteredCells[firstCurrencyIndex + 2] || "";
  const referenceExchangeRate = filteredCells[firstCurrencyIndex + 3] || "";
  const paymentAmount = filteredCells[secondCurrencyIndex + 1] || "";
  const creditCardFlag = filteredCells[secondCurrencyIndex + 2] || "";
  const descriptionCells = filteredCells.slice(dateIndex + 2, firstCurrencyIndex);
  const attachmentNames = Array.from(new Set(descriptionCells.flatMap((cell) => extractFilenames(cell))));
  const description = descriptionCells
    .map((cell) => {
      let cleaned = cell;
      for (const fileName of attachmentNames) {
        cleaned = cleaned.replace(fileName, " ");
      }
      return normalizeText(cleaned);
    })
    .filter(Boolean)
    .join(" ")
    .trim();

  return {
    itemNo: filteredCells[itemIndex] || "",
    receiptDate: filteredCells[dateIndex] || "",
    type: filteredCells[dateIndex + 1] || "",
    description,
    attachments: attachmentNames,
    expenseCurrency: filteredCells[firstCurrencyIndex] || "",
    receiptAmount: amountBeforePayment,
    exchangeRate,
    referenceExchangeRate,
    paymentCurrency: filteredCells[secondCurrencyIndex] || "",
    paymentAmount,
    companyCreditCard: creditCardFlag,
    cells: filteredCells,
    raw: filteredCells.join(" | ")
  };
}

async function extractExpenseLineItemsBySelectors(frame) {
  const rows = frame.locator(selectors.expenseLineItemRows || "table tr");
  const rowCount = await rows.count().catch(() => 0);
  const items = [];

  for (let index = 0; index < rowCount; index += 1) {
    const row = rows.nth(index);
    const cells = await row.locator("th, td").allInnerTexts().catch(() => []);
    const normalizedCells = cells.map((cell) => normalizeText(cell)).filter(Boolean);
    if (!normalizedCells.length) {
      continue;
    }

    const parsed = parseExpenseLineItem(normalizedCells);
    if (!parsed) {
      continue;
    }

    items.push(parsed);
  }

  return dedupeBySignature(items, (item) => [item.itemNo, item.receiptDate, item.type, item.description, item.paymentAmount].join("|")).slice(0, 10);
}

async function extractApprovalHistoryBySelectors(frame) {
  const lines = buildLineList(await readFrameText(frame));
  return fallbackApprovalHistory(lines);
}

async function extractPaymentTotalsByInputNames(frame) {
  const mapping = selectors.paymentTotalInputNames || {};
  const totals = {};

  for (const [fieldName, names] of Object.entries(mapping)) {
    const values = [];

    for (const name of names) {
      const locator = frame.locator(`[name="${name}"]`);
      const count = await locator.count().catch(() => 0);

      for (let index = 0; index < count; index += 1) {
        const value = await locator.nth(index).inputValue().catch(() => "");
        if (normalizeText(value)) {
          values.push(value);
        }
      }
    }

    totals[fieldName] = {
      value: pickPreferredValue(values),
      matchedLabel: names.join(", "),
      method: values.length ? "known-input-name" : ""
    };
  }

  return totals;
}

function isUsefulAttachment(text, href) {
  if (!text && !href) {
    return false;
  }

  if (href === "#" || href.startsWith("javascript:")) {
    return false;
  }

  if (/file\/download/i.test(href)) {
    return true;
  }

  if (/\.(pdf|xls|xlsx|doc|docx|ppt|pptx|zip|jpg|jpeg|png)$/i.test(text)) {
    return true;
  }

  if (/docs\.google\.com|drive\.google\.com/i.test(href)) {
    return true;
  }

  return false;
}

function isBusinessAttachment(attachment) {
  const name = normalizeText(attachment?.name || "");
  const href = normalizeText(attachment?.href || "");

  if (!name && !href) {
    return false;
  }

  if (/user guide|guide list|help/i.test(name)) {
    return false;
  }

  if (/docs\.google\.com|drive\.google\.com/i.test(href) && /guide|help/i.test(name)) {
    return false;
  }

  return true;
}

async function readAttachments(frame) {
  return frame.evaluate(({ rowSelector }) => {
    function clean(value) {
      return (value || "").replace(/\s+/g, " ").trim();
    }

    function filenameFromText(text) {
      const match = (text || "").match(/[\w\-.()\u00C0-\u017F\u4E00-\u9FFF ]+\.(pdf|xls|xlsx|doc|docx|ppt|pptx|zip|jpg|jpeg|png)/i);
      return match ? match[0].trim() : "";
    }

    const rows = Array.from(document.querySelectorAll(rowSelector || "a[href]"));
    return rows.map((node) => {
      const href = node.getAttribute("href") || "";
      const text = clean(node.innerText);
      const title = clean(node.getAttribute("title") || "");
      const download = clean(node.getAttribute("download") || "");
      const ariaLabel = clean(node.getAttribute("aria-label") || "");
      const containerText = clean((node.closest("tr, td, li, div, span") || node).innerText);
      const displayName = filenameFromText(text) || filenameFromText(title) || filenameFromText(download) || filenameFromText(ariaLabel) || filenameFromText(containerText) || text || title || download || ariaLabel;

      return {
        href,
        displayName,
        containerText
      };
    });
  }, {
    rowSelector: selectors.attachmentRows || "a[href]"
  }).then((rows) => rows
    .filter((row) => isUsefulAttachment(row.displayName || "", row.href || ""))
    .map((row) => ({
      name: row.displayName || "",
      href: row.href || ""
    }))
  ).catch(() => []);
}

async function readDetailFields(page) {
  const bestFrame = await readBestFrame(page);
  const frame = bestFrame.frame;
  const title = await textOrEmpty(frame, selectors.detailTitle);
  const visibleText = bestFrame.visibleText;
  const parsedTextFields = parseVisibleTextFields(visibleText);
  const lines = buildLineList(visibleText);
  const labelLookup = createLabelLookup(lines);

  const selectorExtractedFields = await extractFieldsBySelectors(frame, selectors.detailFieldLabels || {});
  const selectorExtractedTotals = await extractFieldsBySelectors(frame, selectors.paymentTotalLabels || {});
  const inputNamedTotals = await extractPaymentTotalsByInputNames(frame);
  const selectorExpenseLineItems = await extractExpenseLineItemsBySelectors(frame);
  const selectorApprovalHistory = await extractApprovalHistoryBySelectors(frame);
  const selectorAttachments = await readAttachments(frame);

  const fallbackFields = extractFallbackFields(labelLookup, lines, selectors.detailFieldLabels || {});
  const fallbackTotals = extractFallbackFields(labelLookup, lines, selectors.paymentTotalLabels || {});

  if (selectorExtractedFields.externalRecipient && selectorExtractedFields.externalRecipient.value && selectorExtractedFields.externalRecipient.value === selectorExtractedFields.officeLocation?.value) {
    selectorExtractedFields.externalRecipient = { value: "", matchedLabel: selectorExtractedFields.externalRecipient.matchedLabel, method: "" };
  }

  for (const [fieldName, total] of Object.entries(inputNamedTotals)) {
    if (total.value) {
      selectorExtractedTotals[fieldName] = total;
    }
  }
  const fallbackExpenseItems = fallbackExpenseLineItems(lines);
  const fallbackApprovalHistoryItems = fallbackApprovalHistory(lines);

  const rows = frame.locator(selectors.detailFieldRows || "table tr");
  const rowCount = await rows.count().catch(() => 0);
  const debugFieldRows = [];

  for (let index = 0; index < rowCount; index += 1) {
    const row = rows.nth(index);
    const label = await textOrEmpty(row, selectors.detailFieldLabel);
    const value = await textOrEmpty(row, selectors.detailFieldValue);

    if (!label && !value) {
      continue;
    }

    if (label === value) {
      continue;
    }

    if (isLikelyUiOnlyText(label) || isLikelyUiOnlyText(value) || isLikelyInstructionText(value)) {
      continue;
    }

    debugFieldRows.push({ label, value });
  }

  const inputs = frame.locator(selectors.detailInputs || "input, textarea, select");
  const inputCount = await inputs.count().catch(() => 0);
  const inputValues = [];
  const knownDebugInputNames = new Set(
    Object.values(selectors.paymentTotalInputNames || {})
      .flat()
      .map((name) => normalizeText(name))
      .filter(Boolean)
  );

  for (let index = 0; index < inputCount; index += 1) {
    const input = inputs.nth(index);
    const name = (await input.getAttribute("name").catch(() => "")) || (await input.getAttribute("id").catch(() => "")) || "";
    const type = (await input.getAttribute("type").catch(() => "")) || await input.evaluate((node) => node.tagName.toLowerCase()).catch(() => "");
    const value = normalizeText(await input.inputValue().catch(() => ""));

    if (!name && !value) {
      continue;
    }

    if (isLikelyUiOnlyText(value) || value.startsWith("#")) {
      continue;
    }

    if (type === "hidden" && !knownDebugInputNames.has(normalizeText(name))) {
      continue;
    }

    if ((type === "radio" || type === "checkbox") && !value) {
      continue;
    }

    inputValues.push({ name, type, value });
  }

  return {
    title: title || lines.find(Boolean) || "",
    url: page.url(),
    frameUrl: bestFrame.frameUrl,
    frameName: bestFrame.frameName,
    visibleText,
    allFrames: bestFrame.allFrames,
    selectorExtracted: {
      fields: selectorExtractedFields,
      paymentTotals: selectorExtractedTotals,
      expenseLineItems: selectorExpenseLineItems.filter((item) => !/undefined/i.test(item.raw)).slice(0, 5),
      approvalHistory: selectorApprovalHistory,
      attachments: selectorAttachments
    },
    fallbackExtracted: {
      fields: fallbackFields,
      paymentTotals: fallbackTotals,
      expenseLineItems: fallbackExpenseItems,
      approvalHistory: fallbackApprovalHistoryItems,
      parsedTextFields
    },
    debugExtracted: {
      fieldRows: debugFieldRows.slice(0, 10),
      inputValues
    }
  };
}

function simplifyField(field) {
  return field?.value || "";
}

function formatDisplayAmount(value) {
  const normalized = normalizeText(value);
  if (!normalized) {
    return "";
  }

  const numeric = Number.parseFloat(normalized.replace(/,/g, ""));
  if (!Number.isFinite(numeric)) {
    return normalized;
  }

  return numeric.toLocaleString("en-US", {
    minimumFractionDigits: normalized.includes(".") ? 2 : 0,
    maximumFractionDigits: 2
  });
}

function summarizeSinglePaymentTotal(field) {
  const raw = simplifyField(field);
  return {
    raw,
    display: formatDisplayAmount(raw)
  };
}

function summarizePaymentTotals(paymentTotals) {
  return {
    totalAmountPayment: summarizeSinglePaymentTotal(paymentTotals?.totalAmountPayment),
    totalAmountUsd: summarizeSinglePaymentTotal(paymentTotals?.totalAmountUsd),
    totalReimbursableAmountPayment: summarizeSinglePaymentTotal(paymentTotals?.totalReimbursableAmountPayment),
    totalCompanyCreditCardAmount: summarizeSinglePaymentTotal(paymentTotals?.totalCompanyCreditCardAmount)
  };
}

function buildNormalizedSummary(queueItem, detail, visibleQueueIndex) {
  const fields = detail.selectorExtracted?.fields || {};
  const paymentTotals = detail.selectorExtracted?.paymentTotals || {};
  const attachments = detail.selectorExtracted?.attachments || [];
  const expenseLineItems = detail.selectorExtracted?.expenseLineItems || [];
  const businessAttachments = attachments.filter((attachment) => isBusinessAttachment(attachment));

  return {
    visibleQueueIndex,
    title: queueItem.title || detail.title || "",
    formNumber: simplifyField(fields.formNumber),
    workflowType: queueItem.workflowType || deriveWorkflowType(queueItem.title || detail.title || ""),
    applicant: simplifyField(fields.applicant),
    department: simplifyField(fields.department),
    officeLocation: simplifyField(fields.officeLocation),
    reimbursementOffice: simplifyField(fields.reimbursementOffice),
    reimbursementCurrency: simplifyField(fields.reimbursementCurrency),
    paymentCurrency: simplifyField(fields.paymentCurrency),
    externalRecipient: simplifyField(fields.externalRecipient),
    paymentTotals: summarizePaymentTotals(paymentTotals),
    currentApprover: queueItem.currentApprover || "",
    queueSubmittedDate: queueItem.submittedDate || "",
    holdDays: queueItem.age || "",
    attachmentCount: businessAttachments.length,
    expenseLineItemCount: expenseLineItems.length,
    debugCounts: {
      totalTopLevelAttachments: attachments.length
    }
  };
}

async function processVisibleQueueItem(context, queuePage, queueItem, visibleQueueIndex, showFullDetails, rl) {
  console.log("");
  console.log(`Selected visible queue item index: ${visibleQueueIndex}`);
  console.log(`Selected visible queue item title: ${queueItem.title || "(no title)"}`);
  await rl.question(`Please manually click visible queue item index ${visibleQueueIndex}. If it opens a new tab, switch to it. When the detail view is visible, press Enter...`);

  const detailPage = await waitForManualDetailOpen(context, queuePage);
  const detail = await readDetailFields(detailPage);
  const normalizedSummary = buildNormalizedSummary(queueItem, detail, visibleQueueIndex);

  console.log("");
  console.log(`Normalized summary (index ${visibleQueueIndex}):`);
  console.log(JSON.stringify(normalizedSummary, null, 2));

  if (showFullDetails) {
    console.log("");
    console.log(`Selected visible item detail (index ${visibleQueueIndex}):`);
    console.log(JSON.stringify({
      queueItem,
      detail
    }, null, 2));
  }

  await closeDetailPageIfNeeded(detailPage, queuePage);

  return {
    queueItem,
    detail,
    normalizedSummary
  };
}

async function main() {
  const bpmBaseUrl = requiredEnv("BPM_BASE_URL");
  const bpmQueueUrl = process.env.BPM_QUEUE_URL || bpmBaseUrl;
  const selectionConfig = getSelectionConfig();
  const browser = await chromium.launch({ headless: false });
  const context = await browser.newContext();
  const page = await context.newPage();
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });

  try {
    await page.goto(bpmBaseUrl, { waitUntil: "domcontentloaded" });
    console.log(`Opened BPM login page: ${bpmBaseUrl}`);
    await rl.question("Log in in the browser. If the system opens a help page after login, go back to the queue page, then press Enter here to continue...");

    await ensureQueuePage(page, bpmQueueUrl);
    console.log(`Using BPM queue page: ${page.url()}`);
    await rl.question("When the queue list is visible, press Enter to read visible items...");

    const queueRead = await readVisibleQueueItems(page);
    const items = queueRead.items;
    const selectedIndices = resolveSelectedIndices(items, selectionConfig);
    console.log("");
    console.log("Queue table diagnostics:");
    console.log(JSON.stringify(queueRead.diagnostics, null, 2));
    console.log("");
    console.log("Visible BPM queue items:");
    console.log(JSON.stringify(items, null, 2));
    console.log("");
    console.log(`Using queue table index: ${queueRead.selectedTableIndex ?? "none"}`);
    console.log(`Using title table index: ${queueRead.titleTableIndex ?? "none"}`);
    console.log(`Found ${items.length} visible queue item(s).`);

    if (!items.length) {
      await rl.question("No visible items were found. Press Enter to close the browser...");
      return;
    }

    if (!selectedIndices.length) {
      throw new Error(`No valid visible queue items were selected. Visible item count: ${items.length}`);
    }

    console.log(`Selected visible queue item indices: ${selectedIndices.join(", ")}`);
    if (selectionConfig.mode === "count") {
      console.log(`Multi-item mode: first ${selectedIndices.length} visible queue item(s).`);
    } else if (selectionConfig.mode === "indices") {
      console.log("Multi-item mode: specific visible queue item indices.");
    }
    console.log(`Full detail output enabled: ${selectionConfig.showFullDetails ? "yes" : "no"}`);

    const results = [];

    for (const visibleQueueIndex of selectedIndices) {
      const queueItem = items[visibleQueueIndex];
      const result = await processVisibleQueueItem(context, page, queueItem, visibleQueueIndex, selectionConfig.showFullDetails, rl);
      results.push(result);
    }

    console.log("");
    console.log("Normalized summary list:");
    console.log(JSON.stringify(results.map((result) => result.normalizedSummary), null, 2));

    const dashboardDebugSnapshot = buildDashboardDebugSnapshot(results);
    fs.writeFileSync(dashboardDebugSnapshotPath, `${JSON.stringify(dashboardDebugSnapshot, null, 2)}\n`, "utf8");
    console.log("");
    console.log(`Wrote dashboard debug snapshot: ${dashboardDebugSnapshotPath}`);

    if (!selectionConfig.showFullDetails) {
      console.log("");
      console.log("Full detail objects were skipped in this run. Use --full-details=true if you need them for debugging.");
    }

    await rl.question("Press Enter to close the browser...");
  } finally {
    rl.close();
    await browser.close();
  }
}

main().catch((error) => {
  console.error("BPM connector failed.");
  console.error(error.message);
  process.exitCode = 1;
});




















