# QA Seed - RemoteSEA application workflow

An application on RemoteSEA moves through these statuses: APPLIED (shown as Pending), REVIEWING (In review), SHORTLISTED, INTERVIEW, OFFERED (Offer extended), and the end states ACCEPTED, DECLINED, REJECTED and WITHDRAWN.

Employers can move an application only along these transitions: APPLIED to REVIEWING, SHORTLISTED or REJECTED; REVIEWING to SHORTLISTED or REJECTED; SHORTLISTED to INTERVIEW or REJECTED; INTERVIEW to OFFERED or REJECTED; OFFERED to REJECTED. ACCEPTED and DECLINED are set only by the talent when responding to an offer.

A talent can withdraw an application while it is APPLIED, REVIEWING, SHORTLISTED or INTERVIEW. Once an offer is extended the talent cannot withdraw; they accept or decline the offer instead, and declining requires a reason of up to 1000 characters.

A talent can apply to the same job only once. A second attempt returns the error "Already applied".
