const tableBody = document.getElementById("approvalTableBody");
const itemCount = document.getElementById("itemCount");
const detailModal = document.getElementById("detailModal");
const detailContent = document.getElementById("detailContent");
const closeModalButton = document.getElementById("closeModalButton");
const auditTrailList = document.getElementById("auditTrailList");
const bpmDebugList = document.getElementById("bpmDebugList");
const bpmDebugMeta = document.getElementById("bpmDebugMeta");
const filterButtons = Array.from(document.querySelectorAll(".filter-button"));
const sortButtons = Array.from(document.querySelectorAll(".sort-button"));
const approveSelectedButton = document.getElementById("approveSelectedButton");
const selectionSummary = document.getElementById("selectionSummary");
const selectAllWrap = document.getElementById("selectAllWrap");
const selectAllSafeCheckbox = document.getElementById("selectAllSafeCheckbox");
const viewOriginalButton = document.getElementById("viewOriginalButton");
const viewSingleCurrencyButton = document.getElementById("viewSingleCurrencyButton");
const currencySelect = document.getElementById("currencySelect");

const HIGH_CONFIDENCE_THRESHOLD = 80;
const NOTABLE_RISK_FLAG_COUNT = 2;
const SEVERE_RISK_FLAG_COUNT = 3;
const LOW_CONFIDENCE_DENY_THRESHOLD = 25;
const CURRENCY_RATES_FROM_USD = {
  USD: 1,
  NTD: 32.1,
  JPY: 148,
  VND: 24500,
  MXN: 17.1,
  EUR: 0.92
};

let approvals = [];
let auditEntries = [];
let bpmDebugSnapshot = null;
let selectedRequestId = null;
let isModalOpen = false;
let activeFilter = "all";
let selectedSafeIds = [];
let currencyViewMode = "original";
let selectedCurrency = "USD";
let sortState = {
  key: "submittedDate",
  direction: "asc"
};

async function loadApprovals() {
  const response = await fetch("data.json");
  if (!response.ok) {
    throw new Error("Could not load data.json");
  }

  approvals = await response.json();
}

async function loadBpmDebugSnapshot() {
  try {
    const response = await fetch(`bpm-dashboard-debug.json?ts=${Date.now()}`);
    if (!response.ok) {
      bpmDebugSnapshot = null;
      return;
    }

    bpmDebugSnapshot = await response.json();
  } catch {
    bpmDebugSnapshot = null;
  }
}

function render() {
  syncSelectedSafeIds();
  updateFilterCounts();
  updateFilterButtons();
  updateCurrencyButtons();
  updateSortIndicators();
  updateBatchSummary();
  updateSelectAllControl();
  renderTable();
  renderAuditTrail();
  renderBpmDebugView();
  renderModal();
}

function renderTable() {
  const visibleApprovals = getVisibleApprovals();
  itemCount.textContent = `${visibleApprovals.length} items`;
  tableBody.innerHTML = "";

  visibleApprovals.forEach((item) => {
    const row = document.createElement("tr");
    row.className = `clickable-row ${getRowClass(item.status)}`.trim();
    row.dataset.selected = String(item.requestId === selectedRequestId && isModalOpen);

    row.innerHTML = `
      <td>${renderSelectionCell(item)}</td>
      <td>${item.title}</td>
      <td>${item.workflowType}</td>
      <td>${item.requester}</td>
      <td>${item.organization}</td>
      <td>${formatDate(item.submittedDate)}</td>
      <td>${getAgeLabel(item.submittedDate)}</td>
      <td>${formatDisplayAmount(item)}</td>
      <td>${item.recommendedAction}</td>
      <td>${renderConfidenceBar(item.confidence)}</td>
      <td><span class="badge ${getBadgeClass(item.status)}">${item.status}</span></td>
    `;

    row.addEventListener("click", () => {
      selectedRequestId = item.requestId;
      isModalOpen = true;
      render();
    });

    const checkbox = row.querySelector("input[data-select-safe]");
    if (checkbox) {
      checkbox.addEventListener("click", (event) => {
        event.stopPropagation();
      });

      checkbox.addEventListener("change", () => {
        toggleSafeSelection(item.requestId, checkbox.checked);
      });
    }

    tableBody.appendChild(row);
  });

  if (!visibleApprovals.length) {
    tableBody.innerHTML = `
      <tr>
        <td colspan="11"><p class="empty-note">No approval items match this filter.</p></td>
      </tr>
    `;
  }
}

function renderSelectionCell(item) {
  if (!isBatchSelectable(item)) {
    return `<input type="checkbox" disabled aria-label="${item.title} is not eligible for batch approval">`;
  }

  const checked = selectedSafeIds.includes(item.requestId) ? "checked" : "";
  return `<input type="checkbox" data-select-safe="true" ${checked} aria-label="Select ${item.title} for batch approval">`;
}

function renderAuditTrail() {
  if (!auditEntries.length) {
    auditTrailList.innerHTML = `<p class="empty-note audit-empty">No audit entries yet.</p>`;
    return;
  }

  auditTrailList.innerHTML = auditEntries
    .map((entry) => {
      return `
        <article class="audit-entry">
          <div class="audit-top">
            <span class="audit-time">${entry.timestamp}</span>
            <span class="audit-action">${entry.action}</span>
          </div>
          <div class="audit-meta">
            <span class="audit-request">${entry.requestId}</span>
            <span>${entry.title}</span>
          </div>
        </article>
      `;
    })
    .join("");
}

function renderBpmDebugView() {
  if (!bpmDebugList || !bpmDebugMeta) {
    return;
  }

  const items = bpmDebugSnapshot?.items || [];
  const generatedAt = bpmDebugSnapshot?.generatedAt || "";

  if (!items.length) {
    bpmDebugMeta.textContent = "No BPM snapshot loaded";
    bpmDebugList.innerHTML = `<p class="empty-note">Run the BPM connector first to generate a local debug snapshot.</p>`;
    return;
  }

  bpmDebugMeta.textContent = `${items.length} item${items.length === 1 ? "" : "s"} · Updated ${formatDebugTimestamp(generatedAt)}`;
  bpmDebugList.innerHTML = items
    .map((item) => {
      return `
        <article class="bpm-debug-card">
          <div class="bpm-debug-top">
            <div>
              <p class="bpm-debug-source">Read-Only BPM</p>
              <h3>${item.title}</h3>
            </div>
            <span class="badge badge-pending">${item.source}</span>
          </div>
          <div class="bpm-debug-grid">
            <div><span class="detail-label">ID</span>${item.id}</div>
            <div><span class="detail-label">Workflow Type</span>${item.workflowType || "Not mapped yet"}</div>
            <div><span class="detail-label">Requester</span>${item.requester || item.applicant || "Not mapped yet"}</div>
            <div><span class="detail-label">Department</span>${item.department || "Not mapped yet"}</div>
            <div><span class="detail-label">Amount</span>${formatBpmDebugAmount(item.amount, item.currency)}</div>
            <div><span class="detail-label">Submitted</span>${formatDebugDate(item.submittedDate)}</div>
            <div><span class="detail-label">Hold Days</span>${item.holdDays || "0.0"}</div>
            <div><span class="detail-label">Current Approver</span>${item.currentApprover || "Not mapped yet"}</div>
            <div><span class="detail-label">Recommended Action</span>${item.recommendedAction || "Placeholder"}</div>
            <div><span class="detail-label">Status</span>${item.status || "Placeholder"}</div>
            <div><span class="detail-label">Confidence</span>${item.confidence ?? "Placeholder"}</div>
            <div><span class="detail-label">External Recipient</span>${item.externalRecipient || "None"}</div>
            <div><span class="detail-label">Attachments</span>${item.attachmentCount}</div>
            <div><span class="detail-label">Expense Lines</span>${item.expenseLineItemCount}</div>
          </div>
        </article>
      `;
    })
    .join("");
}

function formatDebugTimestamp(dateText) {
  if (!dateText) {
    return "unknown time";
  }

  const date = new Date(dateText);
  if (Number.isNaN(date.getTime())) {
    return dateText;
  }

  return date.toLocaleString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit"
  });
}

function formatDebugDate(dateText) {
  if (!dateText) {
    return "Not mapped yet";
  }

  const date = new Date(`${dateText}T00:00:00`);
  if (Number.isNaN(date.getTime())) {
    return dateText;
  }

  return date.toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric"
  });
}

function formatBpmDebugAmount(amount, currency) {
  if (amount === null || amount === undefined || Number.isNaN(Number(amount))) {
    return "Not mapped yet";
  }

  const safeCurrency = currency || "";
  return `${safeCurrency} ${new Intl.NumberFormat("en-US", {
    maximumFractionDigits: 2
  }).format(Number(amount))}`.trim();
}

function renderModal() {
  const item = approvals.find((entry) => entry.requestId === selectedRequestId);

  if (!isModalOpen || !item) {
    detailModal.classList.add("hidden");
    detailModal.setAttribute("aria-hidden", "true");
    document.body.classList.remove("modal-open");
    return;
  }

  const riskFlags = renderTagList(item.riskFlags, "No risk flags listed.", "warning");
  const missingInformation = renderTagList(item.missingInformation, "No missing information listed.", "alert");
  const attachments = renderAttachments(item.attachments);
  const originalAmount = formatAmount(item.amount, item.currency);
  const displayedAmount = formatDisplayAmount(item);
  const explanation = buildExplanation(item);
  const rawRecord = renderRawRecord(item);

  detailContent.innerHTML = `
    <div class="detail-top">
      <div>
        <h2 class="detail-title">${item.title}</h2>
        <p class="detail-id">Request ID: ${item.requestId}</p>
      </div>
      <span class="badge ${getBadgeClass(item.status)}">${item.status}</span>
    </div>

    <div class="detail-grid">
      <div class="detail-field"><span class="detail-label">Workflow Type</span>${item.workflowType}</div>
      <div class="detail-field"><span class="detail-label">Requester</span>${item.requester}</div>
      <div class="detail-field"><span class="detail-label">Organization</span>${item.organization}</div>
      <div class="detail-field"><span class="detail-label">Department</span>${item.department}</div>
      <div class="detail-field"><span class="detail-label">Received</span>${formatDate(item.submittedDate)}</div>
      <div class="detail-field"><span class="detail-label">Age</span>${getAgeLabel(item.submittedDate)}</div>
      <div class="detail-field"><span class="detail-label">Amount</span>${displayedAmount}</div>
      <div class="detail-field"><span class="detail-label">Original Amount</span>${originalAmount}</div>
      <div class="detail-field recommendation-box ${getRecommendationClass(item.recommendedAction)}"><span class="detail-label">Recommended Action</span>${item.recommendedAction}</div>
      <div class="detail-field"><span class="detail-label">Confidence</span>${renderConfidenceBar(item.confidence)}</div>
      <div class="detail-field"><span class="detail-label">Current Status</span>${item.status}</div>
    </div>

    <section class="summary">
      <h3>Summary</h3>
      <p>${item.summary}</p>
    </section>

    <section class="section explanation-section">
      <h3>Explanation</h3>
      <div class="explanation-grid">
        <div class="detail-field explanation-card explanation-approve ${explanation.primary === "approve" ? "explanation-primary" : ""}">
          <span class="detail-label">Why This Looks Approvable</span>
          <p>${explanation.approve}</p>
        </div>
        <div class="detail-field explanation-card explanation-review ${explanation.primary === "review" ? "explanation-primary" : ""}">
          <span class="detail-label">Why This May Need Review</span>
          <p>${explanation.review}</p>
        </div>
        <div class="detail-field explanation-card explanation-deny ${explanation.primary === "deny" ? "explanation-primary" : ""}">
          <span class="detail-label">Why This May Need Denial</span>
          <p>${explanation.deny}</p>
        </div>
      </div>
    </section>

    <section class="section">
      <h3>Risk Flags</h3>
      ${riskFlags}
    </section>

    <section class="section">
      <h3>Missing Information</h3>
      ${missingInformation}
    </section>

    <section class="section">
      <h3>Attachments</h3>
      ${attachments}
    </section>
    <section class="section">
      <h3>Actions</h3>
      <div class="actions">
        <button type="button" data-action="Approve">Approve</button>
        <button type="button" data-action="Send for Review">Send for Review</button>
        <button type="button" data-action="Deny">Deny</button>
      </div>
    </section>

    <section class="section raw-record-section">
      <button type="button" class="raw-record-toggle" data-toggle-raw="true" aria-expanded="false">Show Raw Record</button>
      <div class="raw-record-panel hidden" data-raw-record-panel="true">
        <h3>Raw Record</h3>
        <p class="raw-record-note">For inspection and debugging only.</p>
        ${rawRecord}
      </div>
    </section>

  `;

  detailContent.querySelectorAll("button[data-action]").forEach((button) => {
    button.addEventListener("click", () => {
      updateStatus(item.requestId, button.dataset.action);
    });
  });

  const rawRecordToggle = detailContent.querySelector("[data-toggle-raw]");
  const rawRecordPanel = detailContent.querySelector("[data-raw-record-panel]");
  if (rawRecordToggle && rawRecordPanel) {
    rawRecordToggle.addEventListener("click", () => {
      const isHidden = rawRecordPanel.classList.contains("hidden");
      rawRecordPanel.classList.toggle("hidden", !isHidden);
      rawRecordToggle.textContent = isHidden ? "Hide Raw Record" : "Show Raw Record";
      rawRecordToggle.setAttribute("aria-expanded", String(isHidden));
    });
  }

  detailModal.classList.remove("hidden");
  detailModal.setAttribute("aria-hidden", "false");
  document.body.classList.add("modal-open");
}

function buildExplanation(item) {
  const hasMissing = hasMissingInformation(item);
  const notableRisk = item.riskFlags.length >= NOTABLE_RISK_FLAG_COUNT;
  const highConfidence = item.confidence >= HIGH_CONFIDENCE_THRESHOLD;
  const safe = isSafeToApprove(item);
  const amountText = formatAmount(item.amount, item.currency);
  const firstRisk = item.riskFlags[0] ? item.riskFlags[0].toLowerCase() : "no major control issue";
  const firstMissing = item.missingInformation[0] ? item.missingInformation[0].toLowerCase() : "no material document gap";

  let approveText = `This ${item.workflowType.toLowerCase()} has a defined business purpose and a manageable submitted amount of ${amountText}.`;
  let reviewText = "There is a reasonable basis to continue review if a second reviewer should confirm the record.";
  let denyText = "There is no immediate basis for denial if the supporting record remains consistent.";
  let primary = "review";

  if (safe) {
    approveText = `This item looks approvable because the recommendation is approval, confidence is ${item.confidence}%, and no missing information is listed.`;
    reviewText = item.riskFlags.length
      ? `A light review could still confirm ${firstRisk}, but the record otherwise appears well supported.`
      : "Only limited additional review appears necessary based on the current record.";
    denyText = "The current record does not point to a denial path.";
    primary = "approve";
  } else if (item.recommendedAction === "Deny") {
    approveText = "There is very little in the current record that supports approval as submitted.";
    reviewText = hasMissing
      ? `Additional review could confirm whether ${firstMissing} changes the overall judgment, but the current record is already weak.`
      : "Further review may confirm the issues already visible in the submission, but the current record is weak.";
    denyText = `This item may need denial because the recommendation is deny, confidence is only ${item.confidence}%, and clear control issues are present, including ${firstRisk}.`;
    primary = "deny";
  } else {
    approveText = hasMissing
      ? "There may still be an approvable business need, but the current support is not yet strong enough for approval."
      : `The request may still be valid, but the current record does not yet support a clean approval decision for ${amountText}.`;
    reviewText = `This item may need review because ${item.recommendedAction === "Review" ? "it is already flagged for review" : "the record still needs validation"}${hasMissing ? `, including ${firstMissing}` : notableRisk ? `, including ${firstRisk}` : !highConfidence ? `, with confidence at only ${item.confidence}%` : ""}.`;
    denyText = notableRisk
      ? `Denial is not the lead path yet, but the risk around ${firstRisk} should be resolved if concerns increase.`
      : "Denial does not appear to be the lead path at this stage, but unresolved issues should still be watched.";
    primary = "review";
  }

  return {
    approve: approveText,
    review: reviewText,
    deny: denyText,
    primary
  };
}


function updateFilterCounts() {
  setFilterCount("all", approvals.length);
  setFilterCount("safe", approvals.filter(isSafeToApprove).length);
  setFilterCount("review", approvals.filter(isReviewQueue).length);
  setFilterCount("deny", approvals.filter(isLikelyDeny).length);
}

function setFilterCount(filterName, count) {
  const element = document.getElementById(`count-${filterName}`);
  if (element) {
    element.textContent = `(${count})`;
  }
}

function updateFilterButtons() {
  filterButtons.forEach((button) => {
    button.classList.toggle("active", button.dataset.filter === activeFilter);
  });
}

function updateCurrencyButtons() {
  viewOriginalButton.classList.toggle("active", currencyViewMode === "original");
  viewSingleCurrencyButton.classList.toggle("active", currencyViewMode === "single");
  currencySelect.disabled = currencyViewMode === "original";
}

function updateSortIndicators() {
  sortButtons.forEach((button) => {
    const key = button.dataset.sortKey;
    const indicator = document.getElementById(`sort-${key}`);

    if (!indicator) {
      return;
    }

    if (sortState.key !== key) {
      indicator.textContent = "";
      return;
    }

    indicator.textContent = sortState.direction === "asc" ? "?" : "?";
  });
}

function updateBatchSummary() {
  const safeCount = approvals.filter(isBatchSelectable).length;
  const selectedCount = selectedSafeIds.length;

  selectionSummary.textContent = `Likely approve items (confidence >= ${HIGH_CONFIDENCE_THRESHOLD}%): ${safeCount} | Selected: ${selectedCount}`;
  approveSelectedButton.disabled = selectedCount === 0;
}

function updateSelectAllControl() {
  const visibleSafeIds = getVisibleApprovals()
    .filter(isBatchSelectable)
    .map((item) => item.requestId);

  const hasVisibleSafeItems = activeFilter === "safe" && visibleSafeIds.length > 0;
  selectAllWrap.classList.toggle("hidden", !hasVisibleSafeItems);

  if (!hasVisibleSafeItems) {
    selectAllSafeCheckbox.checked = false;
    return;
  }

  selectAllSafeCheckbox.checked = visibleSafeIds.every((id) => selectedSafeIds.includes(id));
}

function getVisibleApprovals() {
  return approvals
    .filter((item) => matchesFilter(item, activeFilter))
    .sort(compareApprovals);
}

function compareApprovals(a, b) {
  const direction = sortState.direction === "asc" ? 1 : -1;
  const left = getSortValue(a, sortState.key);
  const right = getSortValue(b, sortState.key);

  if (typeof left === "number" && typeof right === "number") {
    if (left < right) {
      return -1 * direction;
    }

    if (left > right) {
      return 1 * direction;
    }
  } else {
    const textCompare = String(left).localeCompare(String(right));
    if (textCompare !== 0) {
      return textCompare * direction;
    }
  }

  return a.title.localeCompare(b.title);
}

function getSortValue(item, key) {
  if (key === "selectable") {
    return isBatchSelectable(item) ? 1 : 0;
  }

  if (key === "title") {
    return item.title;
  }

  if (key === "workflowType") {
    return item.workflowType;
  }

  if (key === "requester") {
    return item.requester;
  }

  if (key === "organization") {
    return item.organization;
  }

  if (key === "submittedDate") {
    return new Date(`${item.submittedDate}T00:00:00`).getTime();
  }

  if (key === "ageDays") {
    return getAgeDays(item.submittedDate);
  }

  if (key === "amount") {
    return getAmountForSort(item);
  }

  if (key === "recommendedAction") {
    return item.recommendedAction;
  }

  if (key === "confidence") {
    return item.confidence;
  }

  if (key === "status") {
    return item.status;
  }

  return item.title;
}

function matchesFilter(item, filterName) {
  if (filterName === "safe") {
    return isSafeToApprove(item);
  }

  if (filterName === "review") {
    return isReviewQueue(item);
  }

  if (filterName === "deny") {
    return isLikelyDeny(item);
  }

  return true;
}

function isSafeToApprove(item) {
  return item.recommendedAction === "Approve"
    && !hasMissingInformation(item)
    && item.confidence >= HIGH_CONFIDENCE_THRESHOLD;
}

function isBatchSelectable(item) {
  return isSafeToApprove(item) && item.status !== "Approved";
}

function isReviewQueue(item) {
  return !isSafeToApprove(item)
    && !isLikelyDeny(item)
    && (
      item.recommendedAction === "Review"
      || hasMissingInformation(item)
      || item.riskFlags.length >= 1
      || item.confidence < HIGH_CONFIDENCE_THRESHOLD
    );
}

function isLikelyDeny(item) {
  return item.recommendedAction === "Deny"
    || item.riskFlags.length >= SEVERE_RISK_FLAG_COUNT
    || (item.confidence <= LOW_CONFIDENCE_DENY_THRESHOLD && item.riskFlags.length >= NOTABLE_RISK_FLAG_COUNT);
}


function hasMissingInformation(item) {
  return item.missingInformation.length > 0;
}
function toggleSafeSelection(requestId, isSelected) {
  if (isSelected) {
    if (!selectedSafeIds.includes(requestId)) {
      selectedSafeIds.push(requestId);
    }
  } else {
    selectedSafeIds = selectedSafeIds.filter((id) => id !== requestId);
  }

  render();
}

function toggleSelectAllSafeItems(isSelected) {
  const visibleSafeIds = getVisibleApprovals()
    .filter(isBatchSelectable)
    .map((item) => item.requestId);

  if (isSelected) {
    visibleSafeIds.forEach((id) => {
      if (!selectedSafeIds.includes(id)) {
        selectedSafeIds.push(id);
      }
    });
  } else {
    selectedSafeIds = selectedSafeIds.filter((id) => !visibleSafeIds.includes(id));
  }

  render();
}

function syncSelectedSafeIds() {
  selectedSafeIds = selectedSafeIds.filter((id) => {
    const item = approvals.find((entry) => entry.requestId === id);
    return item && isBatchSelectable(item);
  });
}

function approveSelectedSafeItems() {
  const approvedItems = [];

  approvals = approvals.map((item) => {
    if (selectedSafeIds.includes(item.requestId) && isBatchSelectable(item)) {
      approvedItems.push(item);
      return { ...item, status: "Approved" };
    }

    return item;
  });

  approvedItems.forEach((item) => {
    addAuditEntry(item, "Approved via Batch Approval");
  });

  selectedSafeIds = [];
  render();
}

function addAuditEntry(item, action) {
  auditEntries.unshift({
    timestamp: formatTimestamp(new Date()),
    requestId: item.requestId,
    title: item.title,
    action
  });
}

function formatTimestamp(date) {
  return date.toLocaleString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit"
  });
}

function renderTagList(items, emptyMessage, variant = "neutral") {
  if (!items.length) {
    return `<p class="empty-note">${emptyMessage}</p>`;
  }

  const tags = items.map((item) => `<span class="tag tag-${variant}">${item}</span>`).join("");
  return `<div class="tag-list">${tags}</div>`;
}

function renderAttachments(attachments) {
  if (!attachments.length) {
    return `<p class="empty-note">No attachments listed.</p>`;
  }

  const rows = attachments
    .map((attachment) => {
      return `
        <li>
          <span>${attachment.filename}</span>
          <span class="attachment-type">${attachment.type}</span>
        </li>
      `;
    })
    .join("");

  return `<ul class="attachment-list attachment-detailed">${rows}</ul>`;
}

function renderRawRecord(item) {
  return `<pre class="raw-record-block">${escapeHtml(JSON.stringify(item, null, 2))}</pre>`;
}

function escapeHtml(text) {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function renderConfidenceBar(confidence) {
  const safeConfidence = Math.max(0, Math.min(100, confidence));
  const visibleConfidence = safeConfidence === 0 ? 2 : safeConfidence;

  return `
    <div class="confidence-bar-wrap" aria-label="Confidence ${safeConfidence}%">
      <div class="confidence-bar-track">
        <div class="confidence-bar-scale"></div>
        <div class="confidence-bar-mask" style="width: ${Math.max(0, 100 - visibleConfidence)}%;"></div>
      </div>
      <span class="confidence-value">${safeConfidence}%</span>
    </div>
  `;
}

function formatDisplayAmount(item) {
  if (currencyViewMode === "original") {
    return formatAmount(item.amount, item.currency);
  }

  const convertedAmount = convertAmount(item.amount, item.currency, selectedCurrency);
  return formatAmount(convertedAmount, selectedCurrency);
}

function getAmountForSort(item) {
  if (currencyViewMode === "single") {
    return convertAmount(item.amount, item.currency, selectedCurrency);
  }

  return convertAmount(item.amount, item.currency, "USD");
}

function convertAmount(amount, fromCurrency, toCurrency) {
  const fromRate = CURRENCY_RATES_FROM_USD[fromCurrency];
  const toRate = CURRENCY_RATES_FROM_USD[toCurrency];

  if (!fromRate || !toRate) {
    return amount;
  }

  const usdAmount = amount / fromRate;
  return usdAmount * toRate;
}

function formatAmount(amount, currency) {
  const rounded = amount >= 1000 ? Math.round(amount) : Number(amount.toFixed(2));
  return `${currency} ${new Intl.NumberFormat("en-US", {
    maximumFractionDigits: 2
  }).format(rounded)}`;
}

function getAgeDays(dateText) {
  const today = new Date();
  const requestDate = new Date(`${dateText}T00:00:00`);
  const todayStart = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const differenceMs = todayStart.getTime() - requestDate.getTime();
  return Math.max(0, Math.floor(differenceMs / 86400000));
}

function getAgeLabel(dateText) {
  const ageDays = getAgeDays(dateText);
  return `${ageDays} day${ageDays === 1 ? "" : "s"}`;
}

function updateStatus(requestId, nextStatus) {
  const mappedStatus = mapStatus(nextStatus);
  let updatedItem = null;

  approvals = approvals.map((item) => {
    if (item.requestId === requestId) {
      updatedItem = { ...item, status: mappedStatus };
      return updatedItem;
    }

    return item;
  });

  if (updatedItem) {
    addAuditEntry(updatedItem, getIndividualAuditAction(nextStatus));
  }

  render();
}

function getIndividualAuditAction(action) {
  if (action === "Approve") {
    return "Approved";
  }

  if (action === "Send for Review") {
    return "Sent for Review";
  }

  return "Denied";
}

function mapStatus(status) {
  if (status === "Approve") {
    return "Approved";
  }

  if (status === "Deny") {
    return "Denied";
  }

  if (status === "Send for Review") {
    return "Sent for Review";
  }

  return status;
}

function getRecommendationClass(action) {
  return `recommendation-${action.toLowerCase()}`;
}

function getBadgeClass(status) {
  const safeStatus = status.toLowerCase().replace(/\s+/g, "-");
  return `badge-${safeStatus}`;
}

function getRowClass(status) {
  if (status === "Approved") {
    return "row-approved";
  }

  return "";
}

function formatDate(dateText) {
  const date = new Date(`${dateText}T00:00:00`);
  return date.toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric"
  });
}

function closeModal() {
  isModalOpen = false;
  render();
}

function updateSort(key) {
  if (sortState.key === key) {
    sortState.direction = sortState.direction === "asc" ? "desc" : "asc";
  } else {
    sortState.key = key;
    sortState.direction = "asc";
  }

  render();
}

filterButtons.forEach((button) => {
  button.addEventListener("click", () => {
    activeFilter = button.dataset.filter;
    render();
  });
});

sortButtons.forEach((button) => {
  button.addEventListener("click", () => {
    updateSort(button.dataset.sortKey);
  });
});

viewOriginalButton.addEventListener("click", () => {
  currencyViewMode = "original";
  render();
});

viewSingleCurrencyButton.addEventListener("click", () => {
  currencyViewMode = "single";
  render();
});

currencySelect.addEventListener("change", () => {
  selectedCurrency = currencySelect.value;
  render();
});

selectAllSafeCheckbox.addEventListener("change", () => {
  toggleSelectAllSafeItems(selectAllSafeCheckbox.checked);
});

approveSelectedButton.addEventListener("click", approveSelectedSafeItems);
closeModalButton.addEventListener("click", closeModal);
detailModal.addEventListener("click", (event) => {
  if (event.target.dataset.close === "modal") {
    closeModal();
  }
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && isModalOpen) {
    closeModal();
  }
});

async function initApp() {
  await Promise.all([
    loadApprovals(),
    loadBpmDebugSnapshot()
  ]);
  render();
}

initApp().catch(() => {
  detailContent.innerHTML = `
    <p class="empty-state">The app could not load data.json. Start the local server from the README and refresh the page.</p>
  `;
  detailModal.classList.remove("hidden");
  detailModal.setAttribute("aria-hidden", "false");
});























