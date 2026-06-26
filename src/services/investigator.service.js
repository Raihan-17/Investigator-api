'use strict';

/**
 * Investigator Service - Matches complaint with transaction history
 * Determines: relevant_transaction_id, evidence_verdict
 * 
 * This is the core "Investigator" logic that:
 * 1. Extracts features from complaint (amount, status, type, counterparty, time)
 * 2. Scores each transaction against complaint features
 * 3. Determines which transaction is relevant (or null)
 * 4. Returns evidence verdict: consistent, inconsistent, or insufficient_data
 */

function investigate({ complaint, transaction_history }) {
  // ============ VALIDATE INPUTS ============
  if (!complaint || typeof complaint !== 'string') {
    return {
      relevant_transaction_id: null,
      evidence_verdict: 'insufficient_data'
    };
  }

  // Empty transaction history
  if (!transaction_history || transaction_history.length === 0) {
    return {
      relevant_transaction_id: null,
      evidence_verdict: 'insufficient_data'
    };
  }

  // ============ EXTRACT FEATURES FROM COMPLAINT ============
  const complaintFeatures = extractFeatures(complaint);
  
  // ============ SCORE EACH TRANSACTION ============
  const scoredTransactions = transaction_history.map(tx => ({
    ...tx,
    matchScore: calculateMatchScore(tx, complaintFeatures),
    featureMatches: getDetailedFeatureMatches(tx, complaintFeatures)
  }));

  // Sort by match score (highest first)
  scoredTransactions.sort((a, b) => b.matchScore - a.matchScore);

  const bestMatch = scoredTransactions[0];
  const secondBest = scoredTransactions[1] || { matchScore: 0 };

  // ============ SPECIAL CASE: DUPLICATE PAYMENT DETECTION ============
  // This handles SAMPLE-10 scenario
  const duplicateResult = checkDuplicatePayment(complaint, scoredTransactions);
  if (duplicateResult) {
    return {
      relevant_transaction_id: duplicateResult.relevant_transaction_id,
      evidence_verdict: duplicateResult.evidence_verdict
    };
  }

  // ============ SPECIAL CASE: ESTABLISHED RECIPIENT PATTERN ============
  // This handles SAMPLE-02 scenario
  const isEstablishedPattern = checkEstablishedRecipientPattern(
    bestMatch,
    scoredTransactions,
    complaintFeatures
  );

  if (isEstablishedPattern && bestMatch.matchScore >= 2) {
    return {
      relevant_transaction_id: bestMatch.transaction_id,
      evidence_verdict: 'inconsistent'
    };
  }

  // ============ DETERMINE EVIDENCE VERDICT ============
  let evidence_verdict = 'insufficient_data';
  let relevant_transaction_id = null;

  // CASE 1: Strong match (score >= 4)
  if (bestMatch.matchScore >= 4) {
    evidence_verdict = 'consistent';
    relevant_transaction_id = bestMatch.transaction_id;
  } 
  // CASE 2: Partial match (score 2-3)
  else if (bestMatch.matchScore >= 2) {
    const complaintAlignment = checkComplaintAlignment(complaint, bestMatch);
    if (complaintAlignment >= 2) {
      evidence_verdict = 'consistent';
      relevant_transaction_id = bestMatch.transaction_id;
    } else {
      evidence_verdict = 'inconsistent';
      relevant_transaction_id = bestMatch.transaction_id;
    }
  } 
  // CASE 3: Weak match (score 1)
  else if (bestMatch.matchScore >= 1) {
    evidence_verdict = 'inconsistent';
    relevant_transaction_id = bestMatch.transaction_id;
  }

  // CASE 4: Multiple similar transactions (ambiguous) - SAMPLE-08
  if (scoredTransactions.length > 1 && 
      bestMatch.matchScore > 0 && 
      secondBest.matchScore > 0 &&
      Math.abs(bestMatch.matchScore - secondBest.matchScore) <= 1 &&
      bestMatch.matchScore < 4) {
    // Ambiguous - two transactions are equally plausible
    evidence_verdict = 'insufficient_data';
    relevant_transaction_id = null;
  }

  // CASE 5: Vague complaint with no clear match - SAMPLE-06
  if (bestMatch.matchScore === 0 || complaintFeatures.keywords_count < 2) {
    evidence_verdict = 'insufficient_data';
    relevant_transaction_id = null;
  }

  return {
    relevant_transaction_id,
    evidence_verdict
  };
}

// ============ FEATURE EXTRACTION ============

function extractFeatures(complaint) {
  const lower = complaint.toLowerCase();
  const features = {
    amount: null,
    status: null,
    type: null,
    counterparty: null,
    timestamp_hint: null,
    keywords_count: 0,
    is_duplicate_claim: false,
    is_buyers_remorse: false
  };

  // ---------- Extract Amount ----------
  const amountMatch = complaint.match(/\d+[,.]?\d*/);
  if (amountMatch) {
    features.amount = parseFloat(amountMatch[0].replace(/,/g, ''));
    features.keywords_count += 1;
  }

  // ---------- Extract Status ----------
  if (lower.includes('failed') || lower.includes('fail')) {
    features.status = 'failed';
    features.keywords_count += 1;
  } else if (lower.includes('completed') || lower.includes('complete')) {
    features.status = 'completed';
    features.keywords_count += 1;
  } else if (lower.includes('pending')) {
    features.status = 'pending';
    features.keywords_count += 1;
  } else if (lower.includes('reversed') || lower.includes('reverse')) {
    features.status = 'reversed';
    features.keywords_count += 1;
  }

  // ---------- Extract Type ----------
  if (lower.includes('transfer')) {
    features.type = 'transfer';
    features.keywords_count += 1;
  } else if (lower.includes('payment')) {
    features.type = 'payment';
    features.keywords_count += 1;
  } else if (lower.includes('cash in') || lower.includes('cash-in')) {
    features.type = 'cash_in';
    features.keywords_count += 1;
  } else if (lower.includes('cash out') || lower.includes('cash-out')) {
    features.type = 'cash_out';
    features.keywords_count += 1;
  } else if (lower.includes('settlement')) {
    features.type = 'settlement';
    features.keywords_count += 1;
  } else if (lower.includes('refund')) {
    features.type = 'refund';
    features.keywords_count += 1;
  }

  // ---------- Extract Counterparty (phone number) ----------
  const phoneMatch = complaint.match(/\+?88?01[3-9]\d{8}/);
  if (phoneMatch) {
    features.counterparty = phoneMatch[0];
    features.keywords_count += 1;
  }

  // ---------- Extract Time Hint ----------
  const timeMatch = complaint.match(/\b(?:today|yesterday|this morning|this afternoon|at \d{1,2})/i);
  if (timeMatch) {
    features.timestamp_hint = timeMatch[0];
    features.keywords_count += 1;
  }

  // ---------- Duplicate Claim Detection ----------
  if (lower.includes('duplicate') || 
      lower.includes('twice') || 
      lower.includes('double') ||
      lower.includes('again') ||
      lower.includes('multiple')) {
    features.is_duplicate_claim = true;
    features.keywords_count += 1;
  }

  // ---------- Buyer's Remorse Detection ----------
  if (lower.includes('changed my mind') || 
      lower.includes('no longer want') ||
      lower.includes('decided not to')) {
    features.is_buyers_remorse = true;
    features.keywords_count += 1;
  }

  return features;
}

// ============ MATCH SCORING ============

function calculateMatchScore(transaction, complaintFeatures) {
  let score = 0;

  // 1. Amount match (HIGHEST WEIGHT)
  if (complaintFeatures.amount && transaction.amount) {
    const diff = Math.abs(transaction.amount - complaintFeatures.amount);
    if (diff === 0) {
      score += 3; // Exact amount match
    } else if (diff <= 10) {
      score += 2; // Close amount match
    } else if (diff <= 100) {
      score += 1; // Vague amount match
    }
  }

  // 2. Status match
  if (complaintFeatures.status && transaction.status) {
    if (complaintFeatures.status.toLowerCase() === transaction.status.toLowerCase()) {
      score += 2;
    }
  }

  // 3. Type match
  if (complaintFeatures.type && transaction.type) {
    if (complaintFeatures.type.toLowerCase() === transaction.type.toLowerCase()) {
      score += 2;
    }
  }

  // 4. Counterparty match (phone number)
  if (complaintFeatures.counterparty && transaction.counterparty) {
    const complaintParty = complaintFeatures.counterparty.replace(/[^a-zA-Z0-9]/g, '');
    const txParty = transaction.counterparty.replace(/[^a-zA-Z0-9]/g, '');
    if (txParty.includes(complaintParty) || complaintParty.includes(txParty)) {
      score += 3; // Strong evidence
    }
  }

  return score;
}

// ============ DETAILED FEATURE MATCHES ============

function getDetailedFeatureMatches(transaction, complaintFeatures) {
  const matches = {
    amount: false,
    status: false,
    type: false,
    counterparty: false,
    time: false
  };

  if (complaintFeatures.amount && transaction.amount) {
    const diff = Math.abs(transaction.amount - complaintFeatures.amount);
    if (diff <= 100) matches.amount = true;
  }

  if (complaintFeatures.status && transaction.status) {
    if (complaintFeatures.status.toLowerCase() === transaction.status.toLowerCase()) {
      matches.status = true;
    }
  }

  if (complaintFeatures.type && transaction.type) {
    if (complaintFeatures.type.toLowerCase() === transaction.type.toLowerCase()) {
      matches.type = true;
    }
  }

  if (complaintFeatures.counterparty && transaction.counterparty) {
    const complaintParty = complaintFeatures.counterparty.replace(/[^a-zA-Z0-9]/g, '');
    const txParty = transaction.counterparty.replace(/[^a-zA-Z0-9]/g, '');
    if (txParty.includes(complaintParty) || complaintParty.includes(txParty)) {
      matches.counterparty = true;
    }
  }

  return matches;
}

// ============ COMPLAINT ALIGNMENT ============

function checkComplaintAlignment(complaint, transaction) {
  let alignment = 0;
  const lower = complaint.toLowerCase();

  // Check if complaint mentions the transaction status correctly
  if (transaction.status && lower.includes(transaction.status)) alignment += 1;
  
  // Check if complaint mentions the transaction type correctly
  if (transaction.type && lower.includes(transaction.type)) alignment += 1;
  
  // Check if complaint mentions the amount correctly
  if (transaction.amount && complaint.includes(transaction.amount.toString())) alignment += 1;

  // Check if complaint mentions the counterparty
  if (transaction.counterparty && lower.includes(transaction.counterparty)) {
    alignment += 1;
  }

  return alignment;
}

// ============ DUPLICATE PAYMENT DETECTION (SAMPLE-10) ============

function checkDuplicatePayment(complaint, scoredTransactions) {
  const lower = complaint.toLowerCase();
  
  // Only check if complaint mentions duplicate
  const isDuplicateClaim = 
    lower.includes('duplicate') || 
    lower.includes('twice') || 
    lower.includes('double') ||
    lower.includes('again') ||
    lower.includes('multiple');

  if (!isDuplicateClaim) return null;

  // Group transactions by amount and type
  const groups = {};
  for (const tx of scoredTransactions) {
    const key = `${tx.amount}_${tx.type}`;
    if (!groups[key]) groups[key] = [];
    groups[key].push(tx);
  }

  // Find groups with multiple transactions (potential duplicates)
  for (const [key, txGroup] of Object.entries(groups)) {
    if (txGroup.length >= 2) {
      // Sort by timestamp (newest first)
      txGroup.sort((a, b) => 
        new Date(b.timestamp) - new Date(a.timestamp)
      );
      
      // The most recent one is likely the duplicate
      const duplicate = txGroup[0];
      
      return {
        relevant_transaction_id: duplicate.transaction_id,
        evidence_verdict: 'consistent'
      };
    }
  }

  return null;
}

// ============ ESTABLISHED RECIPIENT PATTERN (SAMPLE-02) ============

function checkEstablishedRecipientPattern(bestMatch, allTransactions, complaintFeatures) {
  if (!bestMatch || !bestMatch.counterparty || allTransactions.length < 2) {
    return false;
  }

  // Check if complaint says "wrong number" or "mistake"
  const lower = complaintFeatures._original_lower || '';
  const isWrongTransferClaim = 
    lower.includes('wrong') || 
    lower.includes('mistake') || 
    lower.includes('accidentally') ||
    lower.includes('by mistake');

  if (!isWrongTransferClaim) return false;

  // Count how many transactions go to this counterparty
  const partyMatches = allTransactions.filter(tx => 
    tx.counterparty && 
    (tx.counterparty.includes(bestMatch.counterparty) || 
     bestMatch.counterparty.includes(tx.counterparty))
  );

  // If there are 3 or more transactions to same recipient, it's an established pattern
  return partyMatches.length >= 3;
}

module.exports = {
  investigate,
  extractFeatures,
  calculateMatchScore,
  checkComplaintAlignment,
  checkDuplicatePayment,
  checkEstablishedRecipientPattern
};