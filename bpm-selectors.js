module.exports = {
  // Queue list selectors
  queueRow: "table tbody tr",
  queueCell: "td",
  queueClickTarget: null,
  title: "[data-col='title'], .title, td:nth-child(1)",
  requester: "[data-col='requester'], .requester, td:nth-child(2)",
  submittedDate: "[data-col='submitted-date'], .submitted-date, td:nth-child(3)",
  status: "[data-col='status'], .status, td:nth-child(4)",
  amount: "[data-col='amount'], .amount, td:nth-child(5)",
  workflowType: "[data-col='workflow-type'], .workflow-type, td:nth-child(6)",
  titleRowMarker: "Summary information",
  queuePreferredPath: "/GAIA/bpm/approve",

  // Detail page or detail panel selectors
  detailRoot: "body",
  detailTitle: "h1, h2, .form-title, .page-title, .title",
  detailFieldRows: "table tr, .form-group, .field-row, .info-row, .detail-row, .row",
  detailFieldLabel: "th, label, .label, .field-label, .name, td:first-child",
  detailFieldValue: "td, .value, .field-value, .content, td:last-child",
  detailInputs: "input, textarea, select",

  // Stable business labels. Add or edit labels here first when the BPM HTML changes.
  detailFieldLabels: {
    formNumber: ["Form No", "????"],
    applicant: ["Applicant", "???"],
    department: ["Applicant Dept.", "?????"],
    officeLocation: ["Office Location", "???????"],
    reimbursementOffice: ["Office", "????"],
    reimbursementCurrency: ["Reimbursement Currency", "????"],
    externalRecipient: ["External Recipient (Supplier)", "?????(???)"],
    paymentCurrency: ["Payment Currency", "????"]
  },

  paymentTotalLabels: {
    totalCompanyCreditCardAmount: ["Total Company Credit Card Amount (Payment Currency", "???????? (????)"],
    totalReimbursableAmountPayment: ["Total Reimbursable Amount (Payment Currency)", "????? (????)"],
    totalAmountPayment: ["Total Amount (Payment Currency)", "??? (????)"],
    totalAmountUsd: ["Total Amount (USD)", "??? (??)"],
    totalPerDiemUsd: ["Total Per Diem (USD)"],
    totalReimbursableAmountUsd: ["Total Reimbursable Amount (USD)"],
    totalPerDiemAndReimbursableUsd: ["Total Per Diem and Reimbursable Amount (USD)"]
  },

  // Known input names for the current Jupiter form. Edit these if the form implementation changes.
  paymentTotalInputNames: {
    totalCompanyCreditCardAmount: ["f65"],
    totalReimbursableAmountPayment: ["f66"],
    totalAmountPayment: ["f18"],
    totalAmountUsd: ["f27"]
  },

  expenseLineItemRows: "table tr",
  approvalHistoryRows: "table tr",
  attachmentRows: "a[href]",
  attachmentName: "a, .file-name, .name",

  expenseSectionStart: "EXPENSE ITEM",
  expenseSectionEnd: "Payment Method and Total Amount",
  approvalHistoryStart: "Approve List",
  approvalHistoryEnd: "Fill comments"
};
