# QA Seed - Job posting plans and moderation

Employers create a job as a draft, then pay for a plan through Stripe Checkout: STANDARD, FEATURED or HANDS_ON. A paid job is auto-approved unless its title or description contains a banned keyword, in which case it waits in the admin moderation queue (PENDING_REVIEW). Admins approve or reject; a rejection requires a note that is shown to the employer.

A job needs a title of 5 to 200 characters, a description of 100 to 20,000 characters, between 1 and 3 categories, up to 15 skills and up to 10 benefits. The maximum salary must be greater than or equal to the minimum salary.

An active job expires automatically when its expiry date passes (status EXPIRED). The owner can also close a job (status CLOSED).

Any signed-in user can report a job once, with one of these reasons: scam, illegal fee, misleading, discriminatory or other. Admins resolve or dismiss reports with a reason.
