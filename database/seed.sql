-- Seed 4 realistic initial prospects across stages: new, researched, drafted, approved

INSERT INTO prospects (id, name, email, company, role, website, notes, status, created_at, updated_at) VALUES
  (1, 'Maya Lin', 'maya.lin@northstarcloud.io', 'Northstar Cloud', 'VP of Revenue Operations', 'https://northstarcloud.io', 'Scaling enterprise GTM team from 15 to 40 reps in Q2.', 'new', datetime('now', '-4 hours'), datetime('now', '-4 hours')),
  (2, 'David Okafor', 'david.okafor@finledger.com', 'FinLedger', 'Head of Growth', 'https://finledger.com', 'Recently launched B2B treasury API; focused on outbound conversion.', 'researched', datetime('now', '-3 hours'), datetime('now', '-2 hours')),
  (3, 'Elena Rostova', 'elena.rostova@vektor.ai', 'Vektor AI', 'Director of Sales Engineering', 'https://vektor.ai', 'Evaluating human-in-the-loop QA for technical outbound sequences.', 'drafted', datetime('now', '-2 hours'), datetime('now', '-1 hours')),
  (4, 'Marcus Vance', 'marcus.vance@relayops.io', 'RelayOps', 'Chief Operating Officer', 'https://relayops.io', 'Looking to consolidate fragmented SDR research and approval workflows.', 'approved', datetime('now', '-1 hours'), datetime('now', '-30 minutes'));

INSERT INTO research_notes (id, prospect_id, summary, pain_points, talking_points, source, created_at) VALUES
  (
    1,
    2,
    'FinLedger is expanding its B2B treasury API into mid-market finance teams. As Head of Growth, David Okafor oversees pipeline velocity and outbound personalization quality.',
    '["Generic outbound templates underperforming with technical CFO and controller personas","Manual account research slows SDR ramp time across new verticals","Lack of centralized visibility into which messaging angles convert"]',
    '["Reference FinLedger''s recent B2B treasury API launch and mid-market expansion","Highlight structured prospect research notes tied directly to draft generation","Show how human review gates preserve brand trust in regulated fintech"]',
    'deterministic_enrichment',
    datetime('now', '-2 hours')
  ),
  (
    2,
    3,
    'Vektor AI builds developer-facing ML infrastructure, and Elena Rostova leads Sales Engineering. Technical buyers expect accurate, context-rich outreach rather than generic cadences.',
    '["Automated outreach often misstates technical capabilities without engineering review","High-value enterprise accounts require tailored rationale before sending","Disjointed handoffs between research notes, draft copy, and approval sign-off"]',
    '["Acknowledge Vektor AI''s developer-first positioning and SE-led evaluation cycle","Emphasize human-in-the-loop approval with inline subject and body editing","Demonstrate full audit trail from research note to approved dispatch"]',
    'deterministic_enrichment',
    datetime('now', '-90 minutes')
  ),
  (
    3,
    4,
    'RelayOps is streamlining internal operations tooling, and COO Marcus Vance is focused on consolidating fragmented GTM workflows without sacrificing compliance or quality.',
    '["SDR research, copywriting, and manager approvals live in separate tools","No single audit log linking approval decisions to outbound dispatches","Risk of unapproved drafts being triggered by automated sequences"]',
    '["Align with RelayOps''s operational consolidation goals","Highlight strict send-gate enforcement requiring explicit approval before dispatch","Point out webhook-ready orchestration for existing n8n automation stacks"]',
    'deterministic_enrichment',
    datetime('now', '-50 minutes')
  );

INSERT INTO email_drafts (id, prospect_id, subject, body, personalization_rationale, status, created_at, updated_at) VALUES
  (
    1,
    3,
    'Keeping technical outbound accurate at Vektor AI',
    'Hi Elena,

I noticed Vektor AI''s focus on developer-facing ML infrastructure and how closely Sales Engineering supports enterprise evaluations.

When technical teams scale outbound, generic automation often misses key architectural nuances. OutreachFlow pairs structured account research directly with personalized drafts and a mandatory human-in-the-loop approval step—so your team can edit copy inline and keep a full audit trail before anything sends.

Would you be open to a 15-minute walkthrough this week to see how it fits your SE review workflow?

Best,
OutreachFlow Team',
    'Tailored to Elena''s Sales Engineering leadership at Vektor AI, addressing technical accuracy in outbound and inline human review.',
    'pending_review',
    datetime('now', '-1 hours'),
    datetime('now', '-1 hours')
  ),
  (
    2,
    4,
    'Consolidating research & approval workflows at RelayOps',
    'Hi Marcus,

As RelayOps scales its GTM operations, keeping prospect research, email drafting, and manager sign-off in one auditable flow can remove a lot of operational friction.

OutreachFlow enforces an explicit approval gate before any message is dispatched—and plugs directly into n8n webhooks when you are ready to automate downstream delivery.

Happy to share a quick demo tailored to your ops team if useful.

Best,
OutreachFlow Team',
    'Aligned with Marcus Vance''s COO mandate at RelayOps around workflow consolidation, auditability, and n8n readiness.',
    'approved',
    datetime('now', '-45 minutes'),
    datetime('now', '-30 minutes')
  );

INSERT INTO approval_events (id, draft_id, prospect_id, decision, reviewer, comment, created_at) VALUES
  (1, 2, 4, 'approved', 'RevOps Lead', 'Approved for dispatch—strong alignment with COO operational priorities.', datetime('now', '-30 minutes'));
