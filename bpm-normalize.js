function parseAmount(value) {
  if (value === null || value === undefined || value === "") {
    return null;
  }

  const numeric = Number.parseFloat(String(value).replace(/,/g, ""));
  return Number.isFinite(numeric) ? numeric : null;
}

function chooseRecommendedAction(summary) {
  if ((summary.expenseLineItemCount || 0) > 1) {
    return "Review";
  }

  if (summary.externalRecipient) {
    return "Review";
  }

  return "Approve";
}

function mapSummaryToDashboardItem(summary) {
  const amountRaw = summary.paymentTotals?.totalAmountPayment?.raw || "";
  const amount = parseAmount(amountRaw);

  return {
    id: summary.formNumber ? `BPM-${summary.formNumber}` : `BPM-VISIBLE-${summary.visibleQueueIndex}`,
    title: summary.title || "",
    workflowType: summary.workflowType || "",
    requester: summary.applicant || "",
    applicant: summary.applicant || "",
    department: summary.department || "",
    amount,
    currency: summary.paymentCurrency || summary.reimbursementCurrency || "",
    submittedDate: summary.queueSubmittedDate || "",
    holdDays: summary.holdDays || "",
    currentApprover: summary.currentApprover || "",
    recommendedAction: chooseRecommendedAction(summary),
    status: "Read Only",
    confidence: null,
    attachmentCount: summary.attachmentCount ?? 0,
    expenseLineItemCount: summary.expenseLineItemCount ?? 0,
    externalRecipient: summary.externalRecipient || "",
    source: "bpm"
  };
}

function buildDashboardDebugSnapshot(results) {
  const summaries = results.map((result) => result.normalizedSummary);
  const items = summaries.map(mapSummaryToDashboardItem);

  return {
    generatedAt: new Date().toISOString(),
    source: "bpm",
    items,
    summaries
  };
}

module.exports = {
  buildDashboardDebugSnapshot,
  mapSummaryToDashboardItem
};
