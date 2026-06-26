'use strict';

const VALID_CHANNELS = new Set(['in_app_chat', 'call_center', 'email', 'merchant_portal', 'field_agent']);
const VALID_USER_TYPES = new Set(['customer', 'merchant', 'agent', 'unknown']);
const VALID_LANGUAGES = new Set(['en', 'bn', 'mixed']);
const VALID_TRANSACTION_TYPES = new Set(['transfer', 'payment', 'cash_in', 'cash_out', 'settlement', 'refund']);
const VALID_TRANSACTION_STATUS = new Set(['completed', 'failed', 'pending', 'reversed']);

function validateRequest(body) {
  // Check if body exists
  if (!body || typeof body !== 'object') {
    return { valid: false, message: 'Request body must be a JSON object.', field: null };
  }

  // Check required fields
  if (!body.ticket_id || typeof body.ticket_id !== 'string') {
    return { valid: false, message: 'ticket_id is required and must be a string.', field: 'ticket_id' };
  }

  if (!body.complaint || typeof body.complaint !== 'string') {
    return { valid: false, message: 'complaint is required and must be a string.', field: 'complaint' };
  }

  if (body.complaint.trim().length === 0) {
    return { valid: false, message: 'complaint cannot be empty.', field: 'complaint' };
  }

  // Validate optional fields if present
  if (body.channel && !VALID_CHANNELS.has(body.channel)) {
    return { 
      valid: false, 
      message: 'channel must be one of: in_app_chat, call_center, email, merchant_portal, field_agent.', 
      field: 'channel' 
    };
  }

  if (body.user_type && !VALID_USER_TYPES.has(body.user_type)) {
    return { 
      valid: false, 
      message: 'user_type must be one of: customer, merchant, agent, unknown.', 
      field: 'user_type' 
    };
  }

  if (body.language && !VALID_LANGUAGES.has(body.language)) {
    return { 
      valid: false, 
      message: 'language must be one of: en, bn, mixed.', 
      field: 'language' 
    };
  }

  // Validate transaction history if present
  if (body.transaction_history && !Array.isArray(body.transaction_history)) {
    return { 
      valid: false, 
      message: 'transaction_history must be an array.', 
      field: 'transaction_history' 
    };
  }

  if (body.transaction_history) {
    for (let i = 0; i < body.transaction_history.length; i++) {
      const tx = body.transaction_history[i];
      if (!tx.transaction_id || typeof tx.transaction_id !== 'string') {
        return { 
          valid: false, 
          message: `transaction_history[${i}].transaction_id is required and must be a string.`, 
          field: `transaction_history[${i}]` 
        };
      }
      if (tx.type && !VALID_TRANSACTION_TYPES.has(tx.type)) {
        return { 
          valid: false, 
          message: `transaction_history[${i}].type must be one of: transfer, payment, cash_in, cash_out, settlement, refund.`, 
          field: `transaction_history[${i}].type` 
        };
      }
      if (tx.status && !VALID_TRANSACTION_STATUS.has(tx.status)) {
        return { 
          valid: false, 
          message: `transaction_history[${i}].status must be one of: completed, failed, pending, reversed.`, 
          field: `transaction_history[${i}].status` 
        };
      }
    }
  }

  return { valid: true };
}

module.exports = {
  validateRequest,
  VALID_CHANNELS,
  VALID_USER_TYPES,
  VALID_LANGUAGES,
  VALID_TRANSACTION_TYPES,
  VALID_TRANSACTION_STATUS
};