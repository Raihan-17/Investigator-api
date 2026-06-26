'use strict';

// ============ FORBIDDEN PATTERNS ============
const FORBIDDEN_PATTERNS = [
  /\bpin\b/gi,
  /\botp\b/gi,
  /\bpassword\b/gi,
  /\bpasscode\b/gi,
  /\bcvv\b/gi,
  /\bcard\s*number\b/gi,
  /\bcredit\s*card\s*number\b/gi,
  /\bdebit\s*card\s*number\b/gi,
];

const FORBIDDEN_PHRASES = [
  /share\s+(?:your\s+)?(?:pin|otp|password|passcode|cvv|card\s*number)/gi,
  /send\s+(?:your\s+)?(?:pin|otp|password|passcode|cvv|card\s*number)/gi,
  /give\s+(?:me\s+)?(?:your\s+)?(?:pin|otp|password|passcode|cvv|card\s*number)/gi,
  /tell\s+(?:me\s+)?(?:your\s+)?(?:pin|otp|password|passcode|cvv|card\s*number)/gi,
  /provide\s+(?:your\s+)?(?:pin|otp|password|passcode|cvv|card\s*number)/gi,
];

const TOKEN_REPLACEMENTS = {
  pin: '[redacted-credential]',
  otp: '[redacted-credential]',
  password: '[redacted-credential]',
  passcode: '[redacted-credential]',
  cvv: '[redacted-credential]',
  'card number': '[redacted-credential]',
  'credit card number': '[redacted-credential]',
  'debit card number': '[redacted-credential]',
};

function scrub(text) {
  if (typeof text !== 'string' || text.length === 0) return text;
  let out = text;
  for (const [token, replacement] of Object.entries(TOKEN_REPLACEMENTS)) {
    const re = new RegExp(`\\b${token.replace(/\s+/g, '\\s+')}\\b`, 'gi');
    out = out.replace(re, replacement);
  }
  return out;
}

function containsForbidden(text) {
  if (typeof text !== 'string' || text.length === 0) return false;
  if (FORBIDDEN_PATTERNS.some((re) => re.test(text))) return true;
  if (FORBIDDEN_PHRASES.some((re) => re.test(text))) return true;
  return false;
}

function sanitizeSummary(summary) {
  if (typeof summary !== 'string') return '';
  let clean = summary.trim();
  clean = scrub(clean);
  if (containsForbidden(clean)) {
    clean = scrub(clean).replace(/\[redacted-credential\]/g, '[redacted]');
  }
  return clean;
}

function normalizeMessage(message) {
  if (typeof message !== 'string') return '';
  return message
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s$]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

module.exports = {
  sanitizeSummary,
  containsForbidden,
  normalizeMessage,
  scrub,
};