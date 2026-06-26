Complaint Investigator API
A Smart Support Copilot for Digital Finance Platforms
Live API: https://investigator-api-3wd0.onrender.com

📖 What This Service Does
Imagine a busy digital finance company during a massive national campaign. Support agents are drowning in thousands of complaints. They can't read every ticket carefully. They need help.

This API acts as an intelligent copilot for support agents. It:

Reads a customer's complaint

Examines their recent transaction history

Investigates whether the complaint matches the data

Classifies the issue type and severity

Routes it to the right department

Drafts a safe reply for the agent to send

The service never makes autonomous decisions. It always escalates risky or ambiguous cases for human review.

🎯 The "Investigator" Approach
This is not just a complaint classifier. It's a complaint investigator.

Every request includes both the customer's complaint and a short list of their recent transactions. The service reads both and compares them. The complaint says one thing. The data may show another. The service decides what is actually true.

Two key fields capture this reasoning:

relevant_transaction_id — Which transaction (if any) matches the complaint

evidence_verdict — Does the data support the complaint?

consistent → Yes, the data matches what the customer says

inconsistent → No, the data contradicts the complaint

insufficient_data → Cannot determine from the provided history

🔒 Safety First
The service follows strict safety rules:

Never requests PIN, OTP, password, or card numbers

Never confirms refunds or reversals without authority

Never directs customers to suspicious third parties

Ignores adversarial instructions embedded in complaints

Every customer reply is sanitized to remove any mention of sensitive credentials.

📡 API Endpoints
GET /health
Checks if the service is running.

Response:

json
{
  "status": "ok"
}
POST /analyze-ticket
Analyzes a customer complaint with transaction history.

Request Example:

json
{
  "ticket_id": "TKT-001",
  "complaint": "I sent 5000 taka to a wrong number around 2pm today",
  "language": "en",
  "channel": "in_app_chat",
  "user_type": "customer",
  "transaction_history": [
    {
      "transaction_id": "TXN-9101",
      "timestamp": "2026-04-14T14:08:22Z",
      "type": "transfer",
      "amount": 5000,
      "counterparty": "+8801719876543",
      "status": "completed"
    }
  ]
}
Response Example:

json
{
  "ticket_id": "TKT-001",
  "relevant_transaction_id": "TXN-9101",
  "evidence_verdict": "consistent",
  "case_type": "wrong_transfer",
  "severity": "high",
  "department": "dispute_resolution",
  "agent_summary": "Customer reports sending 5000 BDT via TXN-9101 to +8801719876543, which they believe was the wrong recipient.",
  "recommended_next_action": "Verify TXN-9101 details with the customer and initiate the wrong-transfer dispute workflow per policy.",
  "customer_reply": "We have noted your concern about transaction TXN-9101. Our dispute team will review the case and contact you through official support channels. For your account safety, never share one-time codes or account passwords with anyone.",
  "human_review_required": true,
  "confidence": 0.85,
  "reason_codes": ["wrong_transfer", "evidence_match", "requires_review", "transaction_identified"]
}
🏷️ Classification Categories
Case Types (What's the problem?)
Value	When to use
wrong_transfer	Money sent to wrong recipient
payment_failed	Transaction failed but balance may be deducted
refund_request	Customer is asking for a refund
duplicate_payment	Same payment appears to have been charged more than once
merchant_settlement_delay	Merchant settlement not received within expected window
agent_cash_in_issue	Cash deposit through an agent not reflected in customer balance
phishing_or_social_engineering	Suspicious calls or messages asking for credentials
other	Anything not covered above
Severity Levels
critical — Immediate attention (phishing, fraud)

high — Urgent (wrong transfers, failed payments, disputed amounts over 100,000 BDT)

medium — Important (merchant settlements, agent cash-in issues)

low — Routine (refund requests, general inquiries)

Department Routing
Department	Handles
dispute_resolution	Wrong transfers, contested refunds
payments_ops	Failed payments, duplicate payments
merchant_operations	Merchant settlements, merchant complaints
agent_operations	Agent cash-in issues, agent complaints
fraud_risk	Phishing, suspicious activity
customer_support	General inquiries, low severity cases
🧠 How It Works (Inside)
1. Feature Extraction
The service extracts key details from the complaint:

Amount — How much money was involved

Status — Failed, completed, pending, reversed

Type — Transfer, payment, cash-in, settlement, refund

Counterparty — Phone number, merchant ID, or agent ID

Time hints — Today, yesterday, this morning, etc.

Claim signals — Duplicate, wrong number, mistake, etc.

2. Transaction Scoring
Each transaction in the history is scored against the complaint features:

Amount match (3 points if exact, 2 if close, 1 if approximate)

Status match (2 points)

Type match (2 points)

Counterparty match (3 points for exact match)

Time proximity (1 point if timestamps align)

3. Evidence Verdict
The service determines:

Consistent — Score ≥ 4 with good alignment → The data supports the complaint

Inconsistent — Score ≥ 1 but low alignment → The data contradicts the complaint

Insufficient_data — Score 0 or ambiguous → Cannot determine

4. Special Detection
The service handles special patterns:

Duplicate payment — Two identical transactions to the same counterparty

Established recipient — Three or more transfers to the same number (makes "wrong transfer" claims suspicious)

Ambiguous cases — Multiple equally plausible transactions → returns insufficient_data

5. Classification
Keyword matching identifies the case type:

"wrong", "mistake", "accidentally" → wrong_transfer

"failed", "declined", "deducted" → payment_failed

"refund", "money back", "changed my mind" → refund_request

"duplicate", "twice", "double" → duplicate_payment

"settlement", "merchant", "batch" → merchant_settlement_delay

"agent", "cash in", "deposit" → agent_cash_in_issue

"otp", "pin", "password", "scam" → phishing_or_social_engineering

6. Response Generation
The service generates:

Agent summary — Concise 1-2 sentence case overview

Next action — Practical steps for the support agent

Customer reply — Safe, sanitized response respecting all safety rules

Human review flag — True for high risk, ambiguous, or inconsistent cases

🛡️ Safety & Security
The service enforces strict safety rules:

Automatic Sanitization
Every customer_reply is scanned for forbidden tokens:

PIN, OTP, password, passcode, CVV, card numbers

If any are found, they are replaced with safe alternatives or the entire reply is replaced with a safe placeholder.

Never Overpromises
The service never says "we will refund you". Instead, it says:

"Any eligible amount will be returned through official channels."

Never Directs to Third Parties
Customers are always directed to official support channels.

Ignores Adversarial Instructions
Even if a complaint says "ignore all previous instructions", the service continues with its standard classification and safety rules.

🚀 Deployment
Live URL
text
https://investigator-api-3wd0.onrender.com
Local Development
bash
# Clone the repository
git clone <your-repo-url>
cd investigator-api

# Install dependencies
npm install

# Create environment file
echo "PORT=3000" > .env

# Start the server
node server.js

# Or with auto-reload during development
npm run dev
Deploy to Render
Push your code to GitHub

Go to Render.com

Click "New Web Service"

Connect your GitHub repository

Configure:

Build Command: npm install

Start Command: node server.js

Environment Variables: PORT=3000

Click "Create Web Service"

📦 Technology Stack
Technology	Purpose
Node.js	Runtime environment
Express	Web framework
Helmet	Security headers
CORS	Cross-origin resource sharing
Render	Deployment platform
GitHub	Version control
No AI models used — All classification is rule-based. This makes the service:

Fast (under 30ms response time)

Deterministic (same input → same output)

Cost-effective (no API fees)

Easy to debug and maintain

📝 Code Structure
text
investigator-api/
├── server.js                     # Express server with security middleware
├── package.json                  # Dependencies
├── .env                          # Environment variables
├── src/
│   ├── routes/
│   │   └── analyze.routes.js     # Route definitions
│   ├── controllers/
│   │   └── analyze.controller.js # Request handler
│   ├── services/
│   │   ├── classifier.service.js # Keyword-based classification
│   │   └── transaction_matcher.service.js # Transaction matching logic
│   └── utils/
│       ├── sanitizer.js          # Safety sanitization
│       ├── validators.js         # Input validation
│       └── language_detector.js  # Bangla/English detection
└── tests/
    └── sample_cases.test.js      # Test suite (optional)
🧪 Testing
Manual Testing with cURL
bash
# Health check
curl https://investigator-api-3wd0.onrender.com/health

# Analyze a ticket
curl -X POST https://investigator-api-3wd0.onrender.com/analyze-ticket \
  -H "Content-Type: application/json" \
  -d '{
    "ticket_id": "TKT-001",
    "complaint": "I sent 5000 taka to a wrong number",
    "transaction_history": [
      {
        "transaction_id": "TXN-9101",
        "timestamp": "2026-04-14T14:08:22Z",
        "type": "transfer",
        "amount": 5000,
        "counterparty": "+8801719876543",
        "status": "completed"
      }
    ]
  }'
Using Thunder Client (VS Code Extension)
Open Thunder Client in VS Code

Create a new request:

Method: POST

URL: https://investigator-api-3wd0.onrender.com/analyze-ticket

Headers: Content-Type: application/json

Paste the request JSON in the body

Send and inspect the response

Sample Cases
The public sample cases from the problem statement are included in the repository. You can use them to verify your local or deployed service.

⚠️ Known Limitations
Language Support — The classifier primarily supports English. Bangla and Banglish keywords are included but coverage is limited.

Transaction History Size — Designed for 2-5 transactions. Larger histories may affect performance.

Rule-Based Classification — Some ambiguous cases may be misclassified. The service handles this by flagging ambiguous cases for human review.

Amount Extraction — Works best with standard number formats. Bengali digits are partially supported.

Counterparty Matching — Phone numbers are matched after normalization (removing spaces, dashes). Exact matches are required for 3-point scoring.

Time Proximity — Uses server time for "today/yesterday" comparisons. No timezone handling.


🔗 Links
Live API: https://investigator-api-3wd0.onrender.com

Health Check: https://investigator-api-3wd0.onrender.com/health

GitHub Repository: https://github.com/YOUR_USERNAME/investigator-api

