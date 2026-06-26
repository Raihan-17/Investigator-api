'use strict';

const { classify } = require('../services/classifier.service');
const { investigate } = require('../services/investigator.service');
const { sanitizeSummary } = require('../utils/sanitizer');
const { validateRequest } = require('../utils/validators');
const { detectLanguage } = require('../utils/language_detector');

/**
 * GET /health - Service health check
 */
function health(_req, res) {
    return res.status(200).json({
        status: 'ok',
        service: 'investigator-api',
        uptime_seconds: Math.round(process.uptime()),
        timestamp: new Date().toISOString(),
    });
}

/**
 * POST /analyze-ticket - Main analysis endpoint
 */
async function analyzeTicket(req, res, next) {
    try {
        // ============ 1. VALIDATE INPUT ============
        const validation = validateRequest(req.body);
        if (!validation.valid) {
            return res.status(400).json({
                error: 'BadRequest',
                message: validation.message,
                field: validation.field,
            });
        }

        const { 
            ticket_id, 
            complaint, 
            transaction_history = [], 
            language, 
            channel, 
            user_type 
        } = req.body;

        // ============ 2. DETECT LANGUAGE ============
        const detectedLanguage = language || detectLanguage(complaint);

        // ============ 3. INVESTIGATE (Match with transactions) ============
        const investigation = investigate({
            complaint,
            transaction_history,
        });

        // ============ 4. CLASSIFY (Determine case type) ============
        const classification = classify({
            message: complaint,
            evidence_verdict: investigation.evidence_verdict,
        });

        // ============ 5. OVERRIDE FOR DUPLICATE PAYMENT ============
        // If investigation detected a duplicate pattern, override classification
        if (investigation.is_duplicate) {
            classification.case_type = 'duplicate_payment';
            classification.department = 'payments_ops';
            classification.severity = 'high';
            classification.human_review_required = true;
            classification.confidence = 0.93;
        }

        // ============ 6. ADJUST SEVERITY BASED ON EVIDENCE ============
        let severity = classification.severity;
        if (investigation.evidence_verdict === 'inconsistent') {
            if (severity === 'critical') severity = 'high';
            else if (severity === 'high') severity = 'medium';
        }

        // ============ 7. GENERATE RESPONSE COMPONENTS ============
        const agent_summary = generateAgentSummary(
            classification,
            investigation,
            complaint,
            transaction_history
        );

        const recommended_next_action = generateNextAction(
            classification,
            investigation,
            user_type
        );

        const customer_reply = generateCustomerReply(
            classification,
            investigation,
            detectedLanguage,
            user_type
        );

        const human_review_required = determineHumanReview(
            classification,
            investigation,
            severity
        );

        const confidence = calculateConfidence(
            classification,
            investigation
        );

        const reason_codes = generateReasonCodes(
            classification,
            investigation
        );

        // ============ 8. SANITIZE ============
        const sanitizedSummary = sanitizeSummary(agent_summary);
        const sanitizedReply = sanitizeSummary(customer_reply);

        // ============ 9. RETURN RESPONSE ============
        return res.status(200).json({
            ticket_id,
            relevant_transaction_id: investigation.relevant_transaction_id,
            evidence_verdict: investigation.evidence_verdict,
            case_type: classification.case_type,
            severity,
            department: classification.department,
            agent_summary: sanitizedSummary,
            recommended_next_action,
            customer_reply: sanitizedReply,
            human_review_required,
            confidence,
            reason_codes,
        });

    } catch (err) {
        return next(err);
    }
}

// ============ HELPER FUNCTIONS ============

function generateAgentSummary(classification, investigation, complaint, transactions) {
    const txId = investigation.relevant_transaction_id || 'unknown transaction';
    const amount = extractAmount(complaint);
    const counterparty = extractCounterparty(complaint);
    
    let summary = '';
    
    switch (classification.case_type) {
        case 'wrong_transfer':
            summary = `Customer reports sending ${amount} BDT via ${txId} to ${counterparty || 'a recipient'}, which they believe was the wrong recipient.`;
            if (investigation.evidence_verdict === 'inconsistent') {
                summary += ' However, transaction history suggests this may be an established recipient pattern.';
            }
            break;
            
        case 'payment_failed':
            summary = `Customer attempted a ${amount} BDT payment (${txId}) which failed, but reports balance was deducted.`;
            break;
            
        case 'refund_request':
            summary = `Customer requests refund of ${amount} BDT for ${txId} due to change of mind or dispute.`;
            break;
            
        case 'duplicate_payment':
            summary = `Customer reports duplicate payment. Two identical ${amount} BDT payments found (${txId} and another).`;
            break;
            
        case 'merchant_settlement_delay':
            summary = `Merchant reports settlement of ${amount} BDT (${txId}) is delayed beyond expected timeframe.`;
            break;
            
        case 'agent_cash_in_issue':
            summary = `Customer reports cash-in of ${amount} BDT via agent ${counterparty || 'unknown'} (${txId}) not reflected in balance.`;
            break;
            
        case 'phishing_or_social_engineering':
            summary = `Customer reports a suspicious call/message asking for credentials. No credentials shared yet.`;
            break;
            
        default:
            summary = `Customer reports an issue: "${complaint.substring(0, 100)}..."`;
            if (investigation.evidence_verdict === 'insufficient_data') {
                summary += ' Insufficient detail to identify specific transaction.';
            }
            break;
    }
    
    return summary.substring(0, 250);
}

function generateNextAction(classification, investigation, user_type) {
    const isMerchant = user_type === 'merchant';
    const verdict = investigation.evidence_verdict;
    
    const actions = {
        'wrong_transfer': `Verify transaction details with the customer. ${verdict === 'inconsistent' ? 'Flag for human review due to established recipient pattern.' : 'Initiate wrong-transfer dispute workflow per policy.'}`,
        
        'payment_failed': `Investigate transaction status in payment gateway. Verify if amount was actually deducted from customer balance.`,
        
        'refund_request': `Check original transaction details. Refund eligibility depends on merchant policy. ${isMerchant ? 'Coordinate with merchant operations.' : 'Advise customer to contact merchant directly.'}`,
        
        'duplicate_payment': `Verify with biller/merchant if duplicate payment was received. Initiate reversal of the duplicate transaction if confirmed.`,
        
        'merchant_settlement_delay': `Check settlement batch status. If delayed, communicate revised ETA to merchant.`,
        
        'agent_cash_in_issue': `Investigate pending cash-in transaction with agent operations. Verify settlement state.`,
        
        'phishing_or_social_engineering': `Escalate to fraud_risk team immediately. Log reported number for pattern analysis.`,
        
        'default': `Review case details and follow standard operating procedure. ${verdict === 'insufficient_data' ? 'Request clarification from customer.' : ''}`
    };
    
    return actions[classification.case_type] || actions.default;
}

function generateCustomerReply(classification, investigation, language, user_type) {
    const txId = investigation.relevant_transaction_id || 'the transaction';
    const isMerchant = user_type === 'merchant';
    
    let reply = '';
    
    switch (classification.case_type) {
        case 'wrong_transfer':
            reply = `We have noted your concern about ${txId}. Our dispute team will review the case and contact you through official support channels.`;
            break;
            
        case 'payment_failed':
            reply = `We are checking the status of ${txId}. Any eligible amount will be returned through official channels.`;
            break;
            
        case 'refund_request':
            reply = `Thank you for reaching out. Refunds for ${isMerchant ? 'merchant payments' : 'transactions'} depend on the applicable policy. Any eligible amount will be returned through official channels.`;
            break;
            
        case 'duplicate_payment':
            reply = `We have noted the possible duplicate payment for ${txId}. Our payments team will verify and any eligible amount will be returned through official channels.`;
            break;
            
        case 'merchant_settlement_delay':
            reply = `We have noted your concern about settlement ${txId}. Our merchant operations team will check the status and update you on the expected settlement time.`;
            break;
            
        case 'agent_cash_in_issue':
            reply = `We have noted your concern about cash-in ${txId}. Our agent operations team will verify and resolve this through official channels.`;
            break;
            
        case 'phishing_or_social_engineering':
            reply = `Thank you for reaching out before sharing any information. We never ask for your PIN, OTP, or password. Our fraud team has been notified.`;
            break;
            
        default:
            reply = `We have received your ticket and our team is reviewing it. We will provide an update shortly.`;
            if (investigation.evidence_verdict === 'insufficient_data') {
                reply += ' To help you faster, please share the transaction ID and a short description of what went wrong.';
            }
            break;
    }
    
    // ============ ALWAYS ADD SAFETY FOOTER ============
    reply += ' Please do not share your PIN or OTP with anyone. For urgent assistance, contact our official support channel.';
    
    // ============ IF MERCHANT, USE FORMAL TONE ============
    if (isMerchant) {
        reply = reply.replace('Thank you for reaching out', 'Thank you for contacting merchant support');
    }
    
    return reply;
}

function determineHumanReview(classification, investigation, severity) {
    return (
        severity === 'critical' ||
        severity === 'high' ||
        classification.case_type === 'phishing_or_social_engineering' ||
        classification.case_type === 'duplicate_payment' ||
        classification.case_type === 'agent_cash_in_issue' ||
        investigation.evidence_verdict === 'inconsistent'
    );
}

function calculateConfidence(classification, investigation) {
    let base = classification.confidence || 0.7;
    
    if (investigation.evidence_verdict === 'consistent') {
        base += 0.1;
    } else if (investigation.evidence_verdict === 'inconsistent') {
        base -= 0.15;
    } else if (investigation.evidence_verdict === 'insufficient_data') {
        base -= 0.1;
    }
    
    return Math.min(0.98, Math.max(0.3, Math.round(base * 100) / 100));
}

function generateReasonCodes(classification, investigation) {
    const codes = [classification.case_type];
    
    if (investigation.evidence_verdict === 'consistent') codes.push('evidence_match');
    else if (investigation.evidence_verdict === 'inconsistent') codes.push('evidence_mismatch');
    else codes.push('insufficient_evidence');
    
    if (classification.human_review_required) codes.push('requires_review');
    if (investigation.relevant_transaction_id) codes.push('transaction_identified');
    
    return codes;
}

function extractAmount(text) {
    const match = text.match(/\d+[,.]?\d*/);
    return match ? match[0] : 'unspecified';
}

function extractCounterparty(text) {
    const match = text.match(/\+?88?01[3-9]\d{8}/);
    return match ? match[0] : null;
}

module.exports = {
    health,
    analyzeTicket,
};