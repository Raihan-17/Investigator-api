'use strict';

function detectLanguage(text) {
  if (!text || typeof text !== 'string') return 'en';
  
  const banglaRegex = /[\u0980-\u09FF]/;
  const hasBangla = banglaRegex.test(text);
  
  // Count Bangla characters
  const banglaCount = (text.match(/[\u0980-\u09FF]/g) || []).length;
  const totalChars = text.replace(/\s/g, '').length;
  
  if (totalChars === 0) return 'en';
  
  const banglaRatio = banglaCount / totalChars;
  
  if (banglaRatio > 0.3) return 'bn';
  if (banglaRatio > 0.1) return 'mixed';
  return 'en';
}

module.exports = {
  detectLanguage
};