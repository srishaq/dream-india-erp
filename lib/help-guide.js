// The staff guide the Help page answers from (api/help.js). Plain rules only: no buyer or bank data (the repo is public).
// Keep it current when a rule changes.
module.exports = `# How the Dream India ERP works: the answers staff need most

The ERP (erp.dreamindiarealty.com) is the one place where entries are made. Tally only receives entries from the ERP.
Projects: Dream Signature (Prime Realtors) and Dream Aspire (Dream India Builders). Their books are kept separate.

## The one rule for Accounts
- Nothing is typed into Tally by hand, ever. Not receipts, payments, contra, journals or bills. Every entry is made in
  the ERP, and Tally gets it by import: on the Tally link page, "Entries for Tally" (receipts, payments, contra) and
  "Bills for Tally". Choose the dates, press Show, then Download, and in TallyPrime: Gateway of Tally > Import >
  Transactions, choose the file, Import. Only when Tally shows no error, press "Tally imported them".
- Entries the ERP shows as "not yet in Tally" stay there until "Tally imported them" is pressed, so days that did not
  import are simply in the next file. Importing the same file twice does not make double entries.
- Tally says "Ledger '...' does not exist" on import: in TallyPrime export the List of Accounts to Excel and upload it on
  the Tally link page (Ledger in Tally). The ERP then knows Tally's ledgers exactly; an entry whose ledger Tally does not
  have goes to "ERP Suspense", to be moved to the right ledger by journal in Tally. Press Show again, then Download.
- If something does not reach Tally or looks wrong in Tally, do not fix it in Tally. Report it here (Help page,
  "Report a problem") with the entry number. It is fixed in the ERP and comes through on its own.
- The Tally link's start date is 17 Dec 2026: only entries from that date on are sent to Tally.

## Payments Out: "Paid To" and "Payment For"
- Paid To = the Payee field in the ERP = the vendor's (party's) ledger in Tally.
- Payment For = the Cash Flow Head = the expense or service.
- With a vendor bill: the bill goes to Tally through the "Bills for Tally" box on the Tally link page (download the
  file, then in Tally: Import > Transactions). The bill debits the expense ledger and credits the vendor. The payment
  then debits the vendor and credits the bank. So the expense ledger is only needed on the bill.
- Without a bill (for example a card payment under Rs 50,000 on an expense head): the payment debits the expense head
  directly.
- A new vendor: create the vendor ledger in Tally once, with exactly the same name as the Payee in the ERP, then upload
  Tally's ledger list on the Tally link page so the ERP knows the new name.
- A new service: do not create a new expense ledger for every vendor. Use the head that already fits (for example
  Professional Fees, Software, Marketing). Only for a completely new type of expense: add a cash flow head in the ERP
  and create the same-named ledger in Tally once. The names in the ERP and Tally must match exactly.

## Cash flow heads
- Head Accounts, Mrunali (Signature) and Dixita (Aspire) can add a cash flow head: type the new head straight into the
  entry and save, or add it on "Banks, heads & import". Others pick from the list and ask one of them.
- New banks are set up by Head Accounts.

## Vendor invoices (bills)
- Most payment heads need the vendor's bill before a payment is saved.
- Expense heads like marketing, ads and social media promotion, events, sample flat items, repairs and maintenance and
  site expenses need no invoice for a payment under Rs 50,000 (it may have been paid by card). From Rs 50,000 up the
  invoice is needed. Material, contractors, professionals, commission and rent always need the invoice.

## Bank statements
- Receipts and Payments Out come from the bank statements, checked automatically at 2 pm and 7 pm. A row cannot be
  added by hand (only cash). Find the line the statement brought in (search by amount or date) and fill its head, unit
  and payer there.
- Money moved between the company's own accounts (for example RERA 30% to HDFC 8650) goes to Tally as one Contra entry
  automatically. Do not enter it as a payment and a receipt.

## CRM receipts (buyer payments)
- The CRM enters each cheque or transfer. The bank check finds it in the bank by itself (cheque number / UTR and
  amount) and approves it.
- A receipt waiting because of a wrong date, bank or UTR: Accounts and the CRM wing managers (Hussain, Manisha,
  Tejaswini) click "Bank / UTR / date..." on the receipt, put the details as on the proof, and save. The bank is checked
  straight after and it is approved if the money is there. The date can only be changed while the receipt waits.
  Approved receipts' bank name and UTR can still be corrected.
- Wrong proof attached: "Replace proof" on a waiting receipt (Accounts and the wing managers).
- TDS entries never appear on the bank statement: Head Accounts approves them against the TDS certificate.
- A bounced cheque is marked by the bank check when the cheque comes back returned.
- A cheque the company issued (to a supplier or contractor) that comes back unpaid ("CLG(REJ)" on the statement) is
  also recorded by the bank check: a receipt that reverses that payment, linked to it, and the PDC cheque set to
  Bounced. Do not change or delete the payment. A replacement payment (RTGS or a new cheque) is a separate entry.

## Refunds on cancelled flats
- A refund saves only when the flat is on the Cancelled flats list, and only to that buyer (RERA rule). First add the
  flat on Cancelled flats with the buyer's name, then save the refund. Otherwise ask an approver (Rafi Sir or Sameer)
  for an exception.

## Approvals
- Rafi Sir and Sameer approve material requests and bills for payment on the "Waiting for approval" page.

## Dream Aspire specifics
- Each buyer's actual payments come from the CRM transaction sheet: Savita checks it on "Data to verify", Dixita
  presses "Save the payments". GST shows as received only where it was paid.
- Stamp duty, registration and legal charges come from the "SDR amount" sheet in the Aspire CRM folder on Drive; the
  ERP picks up changes to it by itself.
- Documents (agreements, cost sheets) placed in the Aspire CRM Drive folder with the flat number at the start of the
  file name (like "1204 Agreement Deed") go onto the flat the next morning.

## When to report a problem
- Something the ERP should do but does not, an error message that blocks your work, a number that looks wrong, or an
  entry that did not reach Tally. Report it on the Help page with a screenshot. Do not message Rafi Sir about it.
`;
