'use strict';

const { sanitizeSummary } = require('../utils/sanitizer');

// ============ ENUMS ============
const CASE_TYPE = {
  WRONG_TRANSFER: 'wrong_transfer',
  PAYMENT_FAILED: 'payment_failed',
  REFUND_REQUEST: 'refund_request',
  DUPLICATE_PAYMENT: 'duplicate_payment',
  MERCHANT_SETTLEMENT: 'merchant_settlement_delay',
  AGENT_CASH_IN: 'agent_cash_in_issue',
  PHISHING: 'phishing_or_social_engineering',
  OTHER: 'other'
};

const DEPARTMENT = {
  WRONG_TRANSFER: 'dispute_resolution',
  PAYMENT_FAILED: 'payments_ops',
  REFUND_REQUEST: 'customer_support',
  DUPLICATE_PAYMENT: 'payments_ops',
  MERCHANT_SETTLEMENT: 'merchant_operations',
  AGENT_CASH_IN: 'agent_operations',
  PHISHING: 'fraud_risk',
  OTHER: 'customer_support'
};

const DEFAULT_SEVERITY = {
  [CASE_TYPE.WRONG_TRANSFER]: 'high',
  [CASE_TYPE.PAYMENT_FAILED]: 'high',
  [CASE_TYPE.REFUND_REQUEST]: 'low',
  [CASE_TYPE.DUPLICATE_PAYMENT]: 'high',
  [CASE_TYPE.MERCHANT_SETTLEMENT]: 'medium',
  [CASE_TYPE.AGENT_CASH_IN]: 'high',
  [CASE_TYPE.PHISHING]: 'critical',
  [CASE_TYPE.OTHER]: 'low'
};

// ============ KEYWORDS ============
const STRONG_KEYWORDS = {
  [CASE_TYPE.WRONG_TRANSFER]: [
    'wrong number', 'wrong account', 'wrong person', 'wrong recipient',
    'sent to wrong', 'mistakenly sent', 'accidentally sent', 'sent by mistake'
  ],
  [CASE_TYPE.PAYMENT_FAILED]: [
    'payment failed', 'transaction failed', 'payment declined', 'failed but balance deducted',
    'failed but money deducted', 'deducted but not received', 'money deducted but'
  ],
  [CASE_TYPE.REFUND_REQUEST]: [
    'please refund', 'want a refund', 'need a refund', 'request a refund',
    'refund my', 'give my money back', 'get my money back', 'changed my mind'
  ],
  [CASE_TYPE.DUPLICATE_PAYMENT]: [
    'charged twice', 'duplicate payment', 'double charged', 'paid twice', 'deducted twice'
  ],
  [CASE_TYPE.MERCHANT_SETTLEMENT]: [
    'merchant settlement', 'merchant payment not received', 'shop payment pending',
    'settlement not received', 'batch not settled'
  ],
  [CASE_TYPE.AGENT_CASH_IN]: [
    'agent cash in', 'deposit not reflected', 'cash deposit not showing',
    'agent deposit issue', 'cash in not received'
  ],
  [CASE_TYPE.PHISHING]: [
    'otp', 'pin', 'password', 'cvv', 'scam call', 'fake call', 'fraud call',
    'someone called asking', 'asking for otp', 'asking for pin'
  ]
};

// ============ MATCHER BUILDER ============
function buildMatchers(keywords) {
  return keywords.map(kw => {
    const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const isMultiWord = kw.includes(' ');
    return isMultiWord
      ? new RegExp(escaped, 'i')
      : new RegExp(`\\b${escaped}\\b`, 'i');
  });
}

const STRONG_MATCHERS = Object.fromEntries(
  Object.entries(STRONG_KEYWORDS).map(([k, v]) => [k, buildMatchers(v)])
);

// ============ CLASSIFICATION ============
function classify({ message, evidence_verdict = 'consistent' }) {
  if (!message || typeof message !== 'string') {
    return {
      case_type: CASE_TYPE.OTHER,
      severity: 'low',
      department: DEPARTMENT.OTHER,
      confidence: 0.3,
      human_review_required: false,
      agent_summary: 'Unable to classify due to invalid message.'
    };
  }

  const normalized = message.toLowerCase().trim();
  
  // Count matches for each case type
  const matches = {};
  for (const [caseType, matchers] of Object.entries(STRONG_MATCHERS)) {
    let count = 0;
    for (const re of matchers) {
      if (re.test(normalized)) count += 1;
    }
    matches[caseType] = count;
  }

  // Phishing override (safety first)
  if (matches[CASE_TYPE.PHISHING] > 0) {
    return buildResult(CASE_TYPE.PHISHING, matches[CASE_TYPE.PHISHING], evidence_verdict);
  }

  // Find best match
  let best = CASE_TYPE.OTHER;
  let bestCount = 0;
  for (const [caseType, count] of Object.entries(matches)) {
    if (count > bestCount) {
      bestCount = count;
      best = caseType;
    }
  }

  // Adjust confidence based on evidence verdict
  let confidenceBonus = 0;
  if (evidence_verdict === 'consistent') confidenceBonus = 0.1;
  else if (evidence_verdict === 'inconsistent') confidenceBonus = -0.15;
  else confidenceBonus = -0.1;

  const result = buildResult(best, bestCount, evidence_verdict);
  result.confidence = Math.min(0.98, Math.max(0.3, result.confidence + confidenceBonus));

  return result;
}

function buildResult(caseType, matchCount, evidenceVerdict) {
  const severity = DEFAULT_SEVERITY[caseType] || 'medium';
  const department = DEPARTMENT[caseType] || DEPARTMENT.OTHER;
  
  // Human review required for high/critical or inconsistent evidence
  const humanReviewRequired = (
    severity === 'critical' ||
    severity === 'high' ||
    caseType === CASE_TYPE.PHISHING ||
    caseType === CASE_TYPE.WRONG_TRANSFER ||
    caseType === CASE_TYPE.DUPLICATE_PAYMENT ||
    caseType === CASE_TYPE.AGENT_CASH_IN ||
    evidenceVerdict === 'inconsistent'
  );

  // Confidence based on match count
  let confidence = 0.3;
  if (matchCount >= 3) confidence = 0.9;
  else if (matchCount >= 2) confidence = 0.8;
  else if (matchCount >= 1) confidence = 0.65;
  else confidence = 0.4;

  return {
    case_type: caseType,
    severity,
    department,
    human_review_required: humanReviewRequired,
    confidence: Math.round(confidence * 100) / 100
  };
}

module.exports = {
  classify,
  CASE_TYPE,
  DEPARTMENT,
  DEFAULT_SEVERITY
};