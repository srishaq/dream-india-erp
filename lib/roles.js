// Roles and what each may do. Approvals follow maker and checker: the person who enters
// something can never approve it (checked in the API, see canApprove in lib/auth.js).
// Approvers agreed with Rafi Sir (25 Oct 2026): Head CRM approves bookings and demands,
// Head Accounts approves receipts, Management approves cancellations and contractor bills.
const PERMS = {
  'users.manage':        'Add and manage logins',
  'masters.edit':        'Edit companies, projects, buildings and payment plans',
  'audit.view':          'See the audit log',
  'inventory.view':      'See units and their status',
  'inventory.edit':      'Add units and change unit status',
  'booking.create':      'Enter bookings',
  'booking.approve':     'Approve bookings',
  'stage.record':        'Record a construction stage as complete',
  'demand.raise':        'Prepare demand runs',
  'demand.approve':      'Approve demand runs',
  'receipt.enter':       'Enter receipts',
  'receipt.approve':     'Approve receipts',
  'receipt.fix':         "Correct a waiting receipt's bank, UTR / cheque no. and proof (Accounts, CRM wing managers)",
  'cancellation.approve':'Approve cancellations (flat transfers are approved by Head CRM)',
  'ledger.view':         'See customer ledgers and dues',
  'buyer.kyc':           'See buyer PAN, Aadhaar and contact details in full',
  'buyer.name':          'Correct a buyer\'s name directly (no approval needed)',
  'price.manage':        'Set the price list',
  'brokerage.bill':      'Record channel partner brokerage bills',
  'brokerage.pay':       'Record brokerage paid to channel partners',
  'accounts.view':       'See the accounts registers and reports',
  'reports.view':        'Open the Reports tab (every CRM and Accounts report)',
  'audit.tabs':          'See the CRM/Accounts Audit tab (Tally vs CRM, checks, reconciling items, cancelled flats)',
  'accounts.enter':      'Enter bank receipts, payments, daily balances, PDC, TDS and reconciling items',
  'accounts.manage':     'Set up banks and cash flow heads, import and correct the accounts',
  'accounts.heads':      'Add and change cash flow heads (without the rest of Head Accounts\' set-up)',
  'ca.view':             'See the CA page: GST, TDS, RERA quarterly, cash flow statement and compliance',
  'mgmt.view':           'See the Management dashboard: key figures of every department',
  'marketing.view':      'See Marketing & social media: channels, content calendar, leads, campaigns and the design library',
  'marketing.edit':      'Plan posts, enter leads and campaigns, set up the marketing channels',
  'marketing.approve':   'Approve posts and campaign spend',
  'tm.view':             'See Partner & Telemarketing: partners, uploads, calling results and which partner registered a customer',
  'tm.manage':           'Approve partners, open launches for upload, make call sheets, import earlier numbers',
  'tm.entry':            'Print call sheets and type in the call outcomes',
  'tm.sheets':           'Call sheets: make the day\'s sheets for the telecallers, print them and type in the outcomes',
  'tm.callers':          'Telecallers: add a new telecaller who joins at the site, and edit their details',
  'leads.visited':       'Pre-sales & Sales: see and call every lead whose site visit is done (for the closing manager)',
  'leads.walkin':        'Pre-sales & Sales: enter a site visit when a customer comes to the site and pass them to sales',
  'leads.work':          'Pre-sales & Sales: call leads, note each call, qualify, book site visits, hand over and close',
  'leads.all':           'Pre-sales & Sales: see every lead and the team\'s figures, reassign leads',
  'sourcing.work':       'Sourcing: log channel partner office visits with location, photo and the person met',
  'sourcing.all':        'Sourcing: see every sourcing visit, the team\'s daily figures and each partner\'s visits and results',
  'approvals.work':      'Approvals: update a project\'s approval steps, documents and approvals (no money or accounts)',
};

const ROLES = {
  admin:         { label: 'Admin', perms: Object.keys(PERMS) },
  management:    { label: 'Management', perms: ['leads.all', 'sourcing.all', 'reports.view', 'audit.tabs', 'audit.view', 'inventory.view', 'ledger.view', 'cancellation.approve', 'booking.approve', 'demand.approve', 'receipt.approve', 'buyer.kyc', 'price.manage', 'accounts.view', 'ca.view', 'mgmt.view', 'marketing.view', 'marketing.approve', 'tm.view', 'tm.manage'] },
  head_crm:      { label: 'Head CRM', perms: ['leads.all', 'reports.view', 'audit.tabs', 'audit.view', 'tm.view', 'inventory.view', 'inventory.edit', 'booking.create', 'receipt.enter', 'booking.approve', 'demand.raise', 'demand.approve', 'ledger.view', 'buyer.kyc', 'price.manage', 'brokerage.bill'] },
  crm:           { label: 'CRM Team', perms: ['inventory.view', 'booking.create', 'receipt.enter', 'demand.raise', 'ledger.view', 'buyer.kyc', 'brokerage.bill'] },
  // Rafi Sir, 2 Dec 2026 (ERP set-up for staff): the sales team sees Pre-sales & Sales and its own telemarketing work, nothing of
  // the CRM. Pre-sales (GRE) enters site visits and adds telecallers; sourcing makes call sheets and adds partners but not
  // inventory; the closing manager calls every lead whose site visit is done. See salesDesk below for the pages they lose.
  presales:      { label: 'Pre-sales (lead calling)', perms: ['leads.work', 'leads.all', 'leads.walkin', 'inventory.view', 'tm.callers'] },
  sales:         { label: 'Sales', perms: ['inventory.view', 'booking.create', 'tm.view', 'leads.work', 'leads.visited', 'leads.walkin'] },
  sourcing:      { label: 'Sourcing (channel partner visits)', perms: ['sourcing.work', 'tm.sheets'] }, // no tm.view: no Lookup, Overview or Partners (5 Dec 2026)
  telecalling:   { label: 'Telecalling data entry', perms: ['tm.entry'] },
  marketing:     { label: 'Marketing & social media', perms: ['marketing.view', 'marketing.edit'] },
  head_accounts: { label: 'Head Accounts', perms: ['reports.view', 'audit.tabs', 'inventory.view', 'receipt.enter', 'receipt.approve', 'ledger.view', 'audit.view', 'buyer.kyc', 'brokerage.pay', 'accounts.view', 'accounts.enter', 'accounts.manage', 'ca.view'] },
  accounts:      { label: 'Accounts Team', perms: ['inventory.view', 'receipt.enter', 'receipt.fix', 'ledger.view', 'accounts.view', 'accounts.enter'] },
  ca:            { label: 'CA (auditor)', perms: ['accounts.view', 'ca.view'] },
  site_head:     { label: 'Site Head', perms: ['stage.record'] },
  site_engineer: { label: 'Site Engineer', perms: ['stage.record'] },
  site_team:     { label: 'Site Team', perms: ['stage.record'] },
  purchase_team: { label: 'Purchase Team', perms: [] },
  approvals:     { label: 'Approvals & documentation', perms: ['approvals.work'] },
  staff:         { label: 'Staff', perms: [] },
  consultant:    { label: 'Consultant (drawings only)', perms: [] },
  viewer:        { label: 'View only', perms: ['inventory.view', 'ledger.view'] },
};

// extra permissions given to one login (users.extra_perms). The database driver hands a text[] back as "{a,b}", so read both forms.
// A permission given for a time is stored as "perm@YYYY-MM-DD" (the last day it works, IST); after that day it is ignored.
const istToday = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
const extras = (u) => (!u || u.extra_perms == null ? [] : Array.isArray(u.extra_perms) ? u.extra_perms
  : String(u.extra_perms).replace(/^\{|\}$/g, '').split(',').map((x) => x.trim().replace(/^"|"$/g, '')).filter(Boolean))
  .map((x) => { const m = String(x).match(/^(.+)@(\d{4}-\d{2}-\d{2})$/); return !m ? x : m[2] >= istToday() ? m[1] : null; }).filter(Boolean);
const has = (u, perm) => !!u && ((!!ROLES[u.role] && ROLES[u.role].perms.includes(perm)) || extras(u).includes(perm));

// The sales team (GRE / pre-sales, sales incl. the closing manager and sales head, sourcing): Rafi Sir, 2 Dec 2026, they do
// not see Sales & CRM (bookings and buyers of the developer and contractor, inventory & pricing, bookings & approvals),
// CRM tools, Data to verify, the CRM/Accounts Audit, Sales targets, Set-up or Site & purchase, whatever extra access a login has.
const SALES_TEAM = ['presales', 'sales', 'sourcing'];
const salesDesk = (u) => !!u && SALES_TEAM.includes(u.role);

module.exports = { extras, PERMS, ROLES, has, SALES_TEAM, salesDesk };
