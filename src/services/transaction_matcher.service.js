'use strict';

/**
 * Transaction Matcher Service
 * 
 * Core "Investigator" logic:
 * 1. Extract features from complaint
 * 2. Score each transaction against complaint
 * 3. Determine which transaction is relevant
 * 4. Return evidence verdict: consistent, inconsistent, insufficient_data
 */

/**
 * Main matching function
 * @param {string} complaint - Customer complaint text
 * @param {Array} transactionHistory - List of transactions
 * @returns {Object} { relevant_transaction_id, evidence_verdict, match_score }
 */
function matchTransaction(complaint, transactionHistory) {
    // ============ VALIDATE INPUTS ============
    if (!complaint || typeof complaint !== 'string' || complaint.trim().length === 0) {
        return {
            relevant_transaction_id: null,
            evidence_verdict: 'insufficient_data',
            match_score: 0
        };
    }

    if (!transactionHistory || !Array.isArray(transactionHistory) || transactionHistory.length === 0) {
        return {
            relevant_transaction_id: null,
            evidence_verdict: 'insufficient_data',
            match_score: 0
        };
    }

    // ============ EXTRACT FEATURES FROM COMPLAINT ============
    const complaintFeatures = extractComplaintFeatures(complaint);
    
    // ============ SCORE EACH TRANSACTION ============
    const scoredTransactions = transactionHistory.map(tx => ({
        ...tx,
        matchScore: calculateMatchScore(tx, complaintFeatures),
        featureMatches: getDetailedFeatureMatches(tx, complaintFeatures)
    }));

    // Sort by match score (highest first)
    scoredTransactions.sort((a, b) => b.matchScore - a.matchScore);

    const bestMatch = scoredTransactions[0];
    const secondBest = scoredTransactions[1] || { matchScore: 0 };

    // ============ DETERMINE VERDICT ============
    return determineVerdict(bestMatch, secondBest, complaintFeatures, scoredTransactions);
}

// ============ FEATURE EXTRACTION ============

/**
 * Extract key features from complaint text
 */
function extractComplaintFeatures(complaint) {
    const lower = complaint.toLowerCase();
    const features = {
        amount: null,
        status: null,
        type: null,
        counterparty: null,
        timestamp_hint: null,
        keywords: []
    };

    // ---------- 1. Extract Amount ----------
    // Matches: 5000, 5,000, 5000.50, 5000 taka, 5000tk, 5000 BDT
    const amountPatterns = [
        /(\d{1,3}(?:,\d{3})*\.?\d*)\s*(?:taka|tk|bdt|৳)/i,
        /(?:taka|tk|bdt|৳)\s*(\d{1,3}(?:,\d{3})*\.?\d*)/i,
        /(\d{1,3}(?:,\d{3})*\.?\d*)/ // Plain number
    ];

    for (const pattern of amountPatterns) {
        const match = complaint.match(pattern);
        if (match) {
            const raw = match[1] || match[0];
            features.amount = parseFloat(raw.replace(/,/g, ''));
            break;
        }
    }

    // ---------- 2. Extract Status ----------
    const statusMap = {
        'failed': ['failed', 'fail', 'declined', 'unsuccessful'],
        'completed': ['completed', 'successful', 'success', 'done'],
        'pending': ['pending', 'waiting', 'not yet', 'still in process'],
        'reversed': ['reversed', 'reversal', 'reversed back', 'returned']
    };

    for (const [status, keywords] of Object.entries(statusMap)) {
        if (keywords.some(kw => lower.includes(kw))) {
            features.status = status;
            features.keywords.push(status);
            break;
        }
    }

    // ---------- 3. Extract Transaction Type ----------
    const typeMap = {
        'transfer': ['transfer', 'sent to', 'sent money', 'transferred'],
        'payment': ['payment', 'pay', 'paid', 'purchase', 'bill'],
        'cash_in': ['cash in', 'cash-in', 'deposit', 'deposited'],
        'cash_out': ['cash out', 'cash-out', 'withdraw', 'withdrew'],
        'settlement': ['settlement', 'settle', 'batch', 'merchant settlement'],
        'refund': ['refund', 'refunded', 'money back']
    };

    for (const [type, keywords] of Object.entries(typeMap)) {
        if (keywords.some(kw => lower.includes(kw))) {
            features.type = type;
            features.keywords.push(type);
            break;
        }
    }

    // ---------- 4. Extract Counterparty (Phone Number) ----------
    // Bangladesh phone number: +8801XXXXXXXXX or 01XXXXXXXXX
    const phonePatterns = [
        /(\+?88?01[3-9]\d{8})/,
        /(01[3-9]\d{8})/
    ];

    for (const pattern of phonePatterns) {
        const match = complaint.match(pattern);
        if (match) {
            features.counterparty = match[0];
            features.keywords.push('counterparty_found');
            break;
        }
    }

    // ---------- 5. Extract Merchant/Agent ID ----------
    const merchantPatterns = [
        /(MERCHANT[-_ ]?[A-Z0-9]+)/i,
        /(AGENT[-_ ]?[A-Z0-9]+)/i,
        /(BILLER[-_ ]?[A-Z0-9]+)/i
    ];

    for (const pattern of merchantPatterns) {
        const match = complaint.match(pattern);
        if (match) {
            features.counterparty = match[0];
            features.keywords.push('counterparty_found');
            break;
        }
    }

    // ---------- 6. Extract Time Hint ----------
    const timeHints = [
        'today', 'yesterday', 'this morning', 'this afternoon', 'this evening',
        'tonight', 'now', 'just now', 'a few minutes ago', 'an hour ago',
        '2pm', '2 pm', '3pm', '4pm', '5pm', '11am', '12pm'
    ];

    for (const hint of timeHints) {
        if (lower.includes(hint)) {
            features.timestamp_hint = hint;
            features.keywords.push('time_hint');
            break;
        }
    }

    // ---------- 7. Extract Duplicate/Repeated Keywords ----------
    if (lower.includes('duplicate') || 
        lower.includes('twice') || 
        lower.includes('double') ||
        lower.includes('again') ||
        lower.includes('multiple')) {
        features.keywords.push('duplicate_mentioned');
    }

    // ---------- 8. Extract Refund/Buyer's Remorse Keywords ----------
    if (lower.includes('changed my mind') || 
        lower.includes('no longer want') ||
        lower.includes('decided not to')) {
        features.keywords.push('buyers_remorse');
    }

    return features;
}

// ============ MATCH SCORING ============

/**
 * Calculate match score between transaction and complaint features
 * Higher score = better match
 */
function calculateMatchScore(transaction, features) {
    let score = 0;
    const matches = [];

    // ---------- 1. Amount Match (HIGHEST WEIGHT - 3 points) ----------
    if (features.amount && transaction.amount) {
        const diff = Math.abs(transaction.amount - features.amount);
        if (diff === 0) {
            score += 3;
            matches.push('amount_exact');
        } else if (diff <= 10) {
            score += 2;
            matches.push('amount_close');
        } else if (diff <= 100) {
            score += 1;
            matches.push('amount_approximate');
        }
    }

    // ---------- 2. Status Match (2 points) ----------
    if (features.status && transaction.status) {
        if (features.status.toLowerCase() === transaction.status.toLowerCase()) {
            score += 2;
            matches.push('status_match');
        }
    }

    // ---------- 3. Type Match (2 points) ----------
    if (features.type && transaction.type) {
        if (features.type.toLowerCase() === transaction.type.toLowerCase()) {
            score += 2;
            matches.push('type_match');
        }
    }

    // ---------- 4. Counterparty Match (3 points - STRONG EVIDENCE) ----------
    if (features.counterparty && transaction.counterparty) {
        const complaintParty = features.counterparty.replace(/[^a-zA-Z0-9]/g, '');
        const txParty = transaction.counterparty.replace(/[^a-zA-Z0-9]/g, '');
        
        if (complaintParty.length > 0 && txParty.length > 0) {
            // Check if one contains the other
            if (txParty.includes(complaintParty) || complaintParty.includes(txParty)) {
                score += 3;
                matches.push('counterparty_match');
            }
        }
    }

    // ---------- 5. Time Proximity (1 point) ----------
    if (features.timestamp_hint && transaction.timestamp) {
        // Check if transaction time is reasonably close to complaint time
        const txDate = new Date(transaction.timestamp);
        const now = new Date();
        const hoursDiff = Math.abs(now - txDate) / (1000 * 60 * 60);
        
        // If transaction is within last 24 hours and complaint mentions "today"
        if (hoursDiff <= 24 && features.timestamp_hint.includes('today')) {
            score += 1;
            matches.push('time_proximity');
        }
        // If transaction is within last 48 hours and complaint mentions "yesterday"
        else if (hoursDiff <= 48 && features.timestamp_hint.includes('yesterday')) {
            score += 1;
            matches.push('time_proximity');
        }
    }

    // ---------- 6. Duplicate Detection Bonus (1 point) ----------
    if (features.keywords.includes('duplicate_mentioned')) {
        // Check if there are multiple transactions with same amount
        // This is handled separately in determineVerdict
        if (transaction.amount === features.amount) {
            score += 1;
            matches.push('duplicate_candidate');
        }
    }

    // Store matches for debugging
    transaction._matches = matches;

    return score;
}

/**
 * Get detailed feature matches for logging/debugging
 */
function getDetailedFeatureMatches(transaction, features) {
    const matches = {
        amount: false,
        status: false,
        type: false,
        counterparty: false,
        time: false
    };

    if (features.amount && transaction.amount) {
        const diff = Math.abs(transaction.amount - features.amount);
        if (diff <= 100) matches.amount = true;
    }

    if (features.status && transaction.status) {
        if (features.status.toLowerCase() === transaction.status.toLowerCase()) {
            matches.status = true;
        }
    }

    if (features.type && transaction.type) {
        if (features.type.toLowerCase() === transaction.type.toLowerCase()) {
            matches.type = true;
        }
    }

    if (features.counterparty && transaction.counterparty) {
        const complaintParty = features.counterparty.replace(/[^a-zA-Z0-9]/g, '');
        const txParty = transaction.counterparty.replace(/[^a-zA-Z0-9]/g, '');
        if (txParty.includes(complaintParty) || complaintParty.includes(txParty)) {
            matches.counterparty = true;
        }
    }

    return matches;
}

// ============ VERDICT DETERMINATION ============

/**
 * Determine final verdict based on match scores
 */
function determineVerdict(bestMatch, secondBest, features, allTransactions) {
    // ---------- CASE 1: No good match ----------
    if (bestMatch.matchScore === 0) {
        return {
            relevant_transaction_id: null,
            evidence_verdict: 'insufficient_data',
            match_score: 0
        };
    }

    // ---------- CASE 2: Ambiguous match (multiple similar transactions) ----------
    // This handles SAMPLE-08 scenario
    if (secondBest.matchScore > 0 && 
        Math.abs(bestMatch.matchScore - secondBest.matchScore) <= 1 &&
        bestMatch.matchScore < 4) {
        return {
            relevant_transaction_id: null,
            evidence_verdict: 'insufficient_data',
            match_score: bestMatch.matchScore,
            note: 'ambiguous_multiple_transactions'
        };
    }

    // ---------- CASE 3: Strong match (score >= 4) ----------
    if (bestMatch.matchScore >= 4) {
        // Check if complaint aligns with transaction
        const alignment = checkComplaintAlignment(features, bestMatch);
        
        if (alignment >= 2) {
            return {
                relevant_transaction_id: bestMatch.transaction_id,
                evidence_verdict: 'consistent',
                match_score: bestMatch.matchScore,
                alignment_score: alignment
            };
        } else {
            return {
                relevant_transaction_id: bestMatch.transaction_id,
                evidence_verdict: 'inconsistent',
                match_score: bestMatch.matchScore,
                alignment_score: alignment,
                note: 'strong_match_but_alignment_weak'
            };
        }
    }

    // ---------- CASE 4: Medium match (score 2-3) ----------
    if (bestMatch.matchScore >= 2) {
        const alignment = checkComplaintAlignment(features, bestMatch);
        
        // Check for repeated transfers to same recipient (SAMPLE-02 scenario)
        const isEstablishedRecipient = checkEstablishedRecipientPattern(
            bestMatch.counterparty,
            allTransactions
        );

        if (isEstablishedRecipient && bestMatch.matchScore >= 2) {
            // If complaint says "wrong number" but they've sent to this person before
            if (features.keywords.includes('wrong') || 
                features.keywords.includes('mistake') ||
                features.keywords.includes('accidentally')) {
                return {
                    relevant_transaction_id: bestMatch.transaction_id,
                    evidence_verdict: 'inconsistent',
                    match_score: bestMatch.matchScore,
                    note: 'established_recipient_pattern'
                };
            }
        }

        if (alignment >= 2) {
            return {
                relevant_transaction_id: bestMatch.transaction_id,
                evidence_verdict: 'consistent',
                match_score: bestMatch.matchScore,
                alignment_score: alignment
            };
        } else {
            return {
                relevant_transaction_id: bestMatch.transaction_id,
                evidence_verdict: 'inconsistent',
                match_score: bestMatch.matchScore,
                alignment_score: alignment
            };
        }
    }

    // ---------- CASE 5: Weak match (score 1) ----------
    if (bestMatch.matchScore >= 1) {
        return {
            relevant_transaction_id: bestMatch.transaction_id,
            evidence_verdict: 'inconsistent',
            match_score: bestMatch.matchScore,
            note: 'weak_match'
        };
    }

    // ---------- DEFAULT ----------
    return {
        relevant_transaction_id: null,
        evidence_verdict: 'insufficient_data',
        match_score: 0
    };
}

// ============ HELPER FUNCTIONS ============

/**
 * Check if complaint aligns with transaction details
 * Higher alignment = complaint accurately describes the transaction
 */
function checkComplaintAlignment(features, transaction) {
    let alignment = 0;

    // Check if amount mentioned matches
    if (features.amount && transaction.amount) {
        const diff = Math.abs(transaction.amount - features.amount);
        if (diff === 0) alignment += 1;
    }

    // Check if status mentioned matches
    if (features.status && transaction.status) {
        if (features.status.toLowerCase() === transaction.status.toLowerCase()) {
            alignment += 1;
        }
    }

    // Check if type mentioned matches
    if (features.type && transaction.type) {
        if (features.type.toLowerCase() === transaction.type.toLowerCase()) {
            alignment += 1;
        }
    }

    // Check if counterparty mentioned matches
    if (features.counterparty && transaction.counterparty) {
        const complaintParty = features.counterparty.replace(/[^a-zA-Z0-9]/g, '');
        const txParty = transaction.counterparty.replace(/[^a-zA-Z0-9]/g, '');
        if (txParty.includes(complaintParty) || complaintParty.includes(txParty)) {
            alignment += 1;
        }
    }

    return alignment;
}

/**
 * Check if customer has an established pattern with this recipient
 * This detects the SAMPLE-02 scenario (multiple transfers to same number)
 */
function checkEstablishedRecipientPattern(counterparty, allTransactions) {
    if (!counterparty || !allTransactions || allTransactions.length < 2) {
        return false;
    }

    // Count how many transactions go to this counterparty
    const partyMatches = allTransactions.filter(tx => 
        tx.counterparty && 
        tx.counterparty.includes(counterparty)
    );

    // If there are 3 or more transactions to same recipient, it's an established pattern
    return partyMatches.length >= 3;
}

/**
 * Get the most likely duplicate transaction
 * Used for SAMPLE-10 scenario (duplicate payment)
 */
function findDuplicateTransaction(transactionHistory, features) {
    if (!transactionHistory || transactionHistory.length < 2) {
        return null;
    }

    // Group transactions by amount and type
    const groups = {};
    for (const tx of transactionHistory) {
        const key = `${tx.amount}_${tx.type}`;
        if (!groups[key]) groups[key] = [];
        groups[key].push(tx);
    }

    // Find groups with duplicates (more than 1 transaction)
    for (const [key, transactions] of Object.entries(groups)) {
        if (transactions.length > 1) {
            // Sort by timestamp (newest first)
            transactions.sort((a, b) => 
                new Date(b.timestamp) - new Date(a.timestamp)
            );
            // Return the most recent one (likely the duplicate)
            return transactions[0];
        }
    }

    return null;
}

module.exports = {
    matchTransaction,
    extractComplaintFeatures,
    calculateMatchScore,
    checkComplaintAlignment,
    checkEstablishedRecipientPattern,
    findDuplicateTransaction,
    determineVerdict
};