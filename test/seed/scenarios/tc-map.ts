// Test case → accounts. One line per test case:
//   <test case id> | <primary account> | <supporting accounts, comma separated>
// GUEST = anonymous visitor (no account), SYSTEM = cron / Stripe webhook caller
// (authenticated by CRON_SECRET / Stripe signature, not by a user account).
// Every non-GUEST/SYSTEM name must be an account in fixtures.ts; the
// scenarios CLI refuses to run if one is not (validateTcMap).
const TABLE = `
TC-SEC-GUEST-01 | GUEST |
TC-SEC-CORS-01 | GUEST |
TC-SEC-HDR-01 | GUEST |
TC-SEC-JWT-01 | candidate.xc-sec.talent |
TC-SEC-EXPOSE-01 | candidate.xc-sec.talent | candidate.pb03.totp
TC-SEC-MASS-01 | candidate.xc-sec.talent |
TC-SEC-XSS-01 | candidate.xc-sec.talent | employer.xc-sec.owner
TC-SEC-SQLI-01 | candidate.xc-sec.talent | employer.xc-sec.owner
TC-SEC-RBAC-01 | admin.xc-sec.admin | candidate.xc-sec.talent, employer.xc-sec.owner
TC-UI-GUEST | GUEST |
TC-UI-GUEST-register | GUEST |
TC-UI-GUEST-login | GUEST |
TC-UI-GUEST-forgot-password | GUEST |
TC-UI-GUEST-company-page-companies-slug | GUEST | employer.pb33.company
TC-UI-GUEST-jobs | GUEST | employer.pb47.owner
TC-UI-GUEST-salary-insights | GUEST | employer.pb82.owner
TC-UI-TALENT-talent-applications | candidate.xc-ui.talent | employer.xc-ui.owner
TC-UI-TALENT-talent-saved-jobs | candidate.xc-ui.talent |
TC-UI-TALENT-settings | candidate.xc-ui.talent |
TC-UI-TALENT-talent-profile | candidate.xc-ui.talent |
TC-UI-TALENT-talent-dashboard | candidate.xc-ui.talent |
TC-UI-TALENT-talent-profile-views | candidate.xc-ui.talent | employer.xc-ui.owner
TC-UI-TALENT-job-detail-shows-Apply-Save | candidate.xc-ui.talent | employer.xc-ui.owner
TC-UI-TALENT-notifications | candidate.xc-ui.talent |
TC-UI-TALENT-talent-alerts | candidate.xc-ui.talent |
TC-UI-RBAC-talent-cannot-open-admin-users | candidate.xc-ui.talent |
TC-UI-EMPLOYER-employer-dashboard-interviews | employer.xc-ui.owner | candidate.xc-ui.talent
TC-UI-EMPLOYER-employer-dashboard-talent | employer.xc-ui.owner |
TC-UI-EMPLOYER-employer-company-settings | employer.xc-ui.owner |
TC-UI-EMPLOYER-employer-dashboard | employer.xc-ui.owner |
TC-UI-EMPLOYER-employer-team | employer.xc-ui.owner |
TC-UI-EMPLOYER-employer-jobs-new | employer.xc-ui.owner |
TC-UI-ADMIN-admin-employers | admin.xc-ui.admin | employer.pb83.pending
TC-UI-ADMIN-admin-jobs-queue | admin.xc-ui.admin | employer.pb86.owner
TC-UI-ADMIN-admin-reports | admin.xc-ui.admin | candidate.pb89.reporter
TC-UI-ADMIN-admin-users | admin.xc-ui.admin |
TC-UI-ADMIN-admin-audit-logs | admin.xc-ui.admin |
TC-UI-AI-CHAT-widget-open-ask-get-answer-with-histo | candidate.pb95.chat |
PW-i18n-locale-switching-›-k | GUEST |
PW-i18n-locale-switching-›-s | GUEST |

TC-PB01-01 | GUEST |
TC-PB01-02 | GUEST |
TC-PB01-03 | GUEST | candidate.pb01.existing
TC-PB01-04 | GUEST |
TC-PB01-05 | GUEST |
TC-PB01-06 | GUEST |
TC-PB01-07 | GUEST | candidate.pb01.existing
RT-PB01-click-Create-account-registers-the-user | GUEST |
TC-PB02-01 | candidate.pb02.success | employer.pb02.success, admin.pb02.success
TC-PB02-02 | candidate.pb02.wrong-password |
TC-PB02-03 | candidate.pb02.locked |
TC-PB02-04 | candidate.pb02.lockout |
RT-PB02-enter-email-password-and-click-Sign-in | candidate.pb02.success | employer.pb02.success, admin.pb02.success
TC-PB03-01 | candidate.pb03.totp |
TC-PB03-02 | candidate.pb03.wrong-code |
TC-PB03-03 | candidate.pb03.totp |
TC-PB03-04 | candidate.pb03.backup |
TC-PB03-05 | candidate.pb03.wrong-code |
RT-PB03-2FA-challenge-with-a-backup-code | candidate.pb03.backup |
RT-PB03-2FA-challenge-with-authenticator-code-th | candidate.pb03.totp |
TC-PB04-01 | GUEST |
TC-PB04-02 | GUEST | candidate.pb04.google-linked
TC-PB05-01 | candidate.pb05.no-links |
RT-PB05-Disconnect-a-linked-account-while-a-pas | candidate.pb05.password-linked |
RT-PB05-click-Connect-starts-the-provider-s-OAut | candidate.pb05.no-links |
TC-PB06-01 | GUEST | candidate.pb06.forgot
RT-PB06-enter-email-and-click-Send-reset-link | GUEST | candidate.pb06.forgot
TC-PB07-01 | GUEST | candidate.pb07.short
TC-PB07-02 | candidate.pb07.reset |
TC-PB07-03 | candidate.pb07.short |
RT-PB07-open-the-reset-link-from-the-email-at-re | candidate.pb07.reset |
TC-PB08-01 | candidate.pb08.me | employer.pb08.me, admin.pb08.me
TC-PB08-02 | GUEST | candidate.pb08.me
TC-PB08-03 | candidate.pb08.me |
RT-PB08-client-calls-GET-auth-me-with-the-access | candidate.pb08.me |
TC-PB09-01 | candidate.pb09.logout |
RT-PB09-click-Sign-out-shows-a-confirmation-dial | candidate.pb09.logout |
TC-PB10-01 | candidate.pb10.setup |
TC-PB10-02 | candidate.pb10.wrong-code |
TC-PB10-03 | candidate.pb10.setup |
RT-PB10-scan-QR-setup-key-and-enter-the-6-digit | candidate.pb10.setup |
TC-PB11-01 | candidate.pb11.wrong-password |
TC-PB11-02 | candidate.pb11.enabled |
RT-PB11-enter-the-correct-password-to-disable-2F | candidate.pb11.enabled |
TC-PB12-01 | candidate.pb12.wrong-current |
TC-PB12-02 | candidate.pb12.same |
TC-PB12-03 | candidate.pb12.change |
TC-PB12-04 | candidate.pb12.short |
PW-PB12-E2E-01 | candidate.pb12.ui |
PW-PB12-E2E-02 | candidate.pb12.ui |
TC-PB13-01 | candidate.pb13.rename |
TC-PB13-02 | candidate.pb13.invalid |
PW-PB13-E2E-01 | candidate.pb13.rename |
PW-PB13-E2E-02 | employer.pb13.rename |
PW-PB13-E2E-03 | candidate.pb13.invalid |
TC-PB14-01 | candidate.pb14.settings |
TC-PB14-02 | candidate.pb14.invalid-phone |
TC-PB14-03 | candidate.pb14.avatar |
TC-PB14-04 | candidate.pb14.avatar |
PW-PB14-E2E-01 | candidate.pb14.invalid-phone |
PW-PB14-E2E-02 | candidate.pb14.settings |
PW-PB14-E2E-03 | candidate.pb14.avatar |
RT-PB14-click-Save-changes-in-the-account-sectio | candidate.pb14.settings |
TC-PB15-01 | candidate.pb15.prefs | employer.pb15.prefs
PW-PB15-E2E-01 | candidate.pb15.prefs |
TC-PB16-01 | candidate.pb16.active |
TC-PB16-02 | candidate.pb16.paused |
TC-REG-D1-01 | candidate.pb16.token |
PW-PB16-E2E-01 | candidate.pb16.active |
PW-PB16-E2E-02 | candidate.pb16.paused |
TC-PB17-01 | candidate.pb17.export | employer.pb17.owner
TC-PB17-02 | candidate.pb17.export |
TC-PB17-03 | GUEST |
PW-PB17-E2E-01 | candidate.pb17.export |
TC-PB18-01 | candidate.pb18.linked |
TC-PB18-02 | candidate.pb18.linked |
TC-PB18-03 | candidate.pb18.oauth-only |
PW-PB18-E2E-01 | candidate.pb18.linked | candidate.pb18.oauth-only
PW-PB18-E2E-02 | candidate.pb18.linked |
TC-PB19-01 | candidate.pb19.sessions |
TC-PB19-02 | candidate.pb19.sessions |
TC-PB19-03 | candidate.pb19.sessions |
TC-PB19-04 | candidate.pb19.sessions | candidate.pb19.other
PW-PB19-E2E-01 | candidate.pb19.sessions |
PW-PB19-E2E-02 | candidate.pb19.sessions |
TC-PB20-01 | candidate.pb20.wrong-confirm |
TC-PB20-02 | candidate.pb20.delete |
TC-PB20-03b | employer.pb20.active-job |
TC-PB20-04 | admin.pb20.self |
TC-REG-D1-02 | candidate.pb20.token |
PW-PB20-E2E-01 | candidate.pb20.ui |

TC-PB21-01 | candidate.pb21.new |
TC-PB21-02 | candidate.pb21.invalid |
TC-PB21-03 | employer.pb21.blocked |
PW-PB21-E2E-01 | candidate.pb21.new |
PW-PB21-E2E-02 | employer.pb21.blocked |
TC-PB22-01 | candidate.pb22.unverified |
TC-PB22-02 | candidate.pb22.pending |
PW-PB22-E2E-01 | candidate.pb22.pending |
PW-PB22-E2E-02 | candidate.pb22.unverified |
PW-PB22-E2E-03 | candidate.pb22.unverified |
TC-PB23-01 | candidate.pb23.public | GUEST
TC-PB23-02 | candidate.pb23.restricted | employer.pb23.verified, employer.pb23.unverified, GUEST
RT-PB23-choose-a-visibility-and-click-save | candidate.pb23.public |
TC-PB24-01 | candidate.pb24.experience |
TC-PB24-02 | candidate.pb24.experience |
TC-PB24-03 | candidate.pb24.experience | candidate.pb24.other
TC-PB25-01 | candidate.pb25.highlights |
TC-PB25-02 | candidate.pb25.invalid |
TC-PB26-01 | candidate.pb26.dashboard | employer.pb26.owner
RT-PB26-talent-dashboard-shows-quick-links-to-ea | candidate.pb26.dashboard |
TC-PB27-01 | candidate.pb27.viewed | employer.pb27.viewer, employer.pb27.viewer-2
TC-PB27-02 | candidate.pb27.viewed | employer.pb27.viewer
TC-PB28-01 | employer.pb28.viewer | candidate.pb28.public, GUEST
TC-PB28-02 | GUEST |
TC-PB29-01 | employer.pb29.search | candidate.pb29.match-senior, candidate.pb29.match-mid
TC-PB29-02 | employer.pb29.search | candidate.pb29.match-senior, candidate.pb29.match-mid
TC-PB29-03 | candidate.pb29.searcher | GUEST
TC-PB29-04 | employer.pb29.search | candidate.pb29.paused
RT-PB29-click-Search-then-open-a-candidate-card | employer.pb29.search | candidate.pb29.match-senior
TC-PB30-01 | employer.pb30.no-company |
TC-PB30-02 | employer.pb30.has-company |
TC-PB30-03 | candidate.pb30.become-employer |
TC-PB30-04 | employer.pb30.logo |
RT-PB30-new-EMPLOYER-opens-employer-onboarding-a | employer.pb30.no-company |
TC-PB31-01 | employer.pb31.owner |
TC-PB31-02 | employer.pb31.invalid |
RT-PB31-upload-a-company-logo-and-click-Save-cha | employer.pb31.owner |
TC-PB32-01 | employer.pb32.unverified |
TC-PB32-02 | employer.pb32.mismatch |
TC-PB32-03 | employer.pb32.otp-limit |
TC-REG-D11-02 | employer.pb32.unverified |
TC-PB33-01 | GUEST | employer.pb33.company
RT-PB33-public-company-page-shows-community-revi | GUEST | employer.pb33.company, candidate.pb33.reviewer
TC-PB34-01 | employer.pb34.owner | employer.pb34.recruiter, candidate.pb34.applicant-1, candidate.pb34.applicant-2
TC-REG-D11-03 | employer.pb34.owner |
RT-PB34-employer-dashboard-links-to-manage-each | employer.pb34.owner |
TC-PB35-01 | employer.pb35.owner | employer.pb35.invitee
TC-PB35-02 | employer.pb35.owner | employer.pb35.recruiter, employer.pb35.pending
RT-PB35-fill-the-invite-form-and-click-Send-invi | employer.pb35.owner | employer.pb35.invitee
TC-PB36-01 | employer.pb36.invitee |
TC-PB36-02 | employer.pb36.other | employer.pb36.owner
TC-PB36-03 | employer.pb36.invitee | employer.pb36.owner
RT-PB36-invitee-opens-the-invitation-link-from-t | employer.pb36.invitee | employer.pb36.owner
TC-PB37-01 | employer.pb37.owner | employer.pb37.recruiter, employer.pb37.hiring-manager, employer.pb37.interviewer, employer.pb37.invitee
TC-PB38-01 | employer.pb38.owner | employer.pb38.invitee-1
TC-PB38-02 | employer.pb38.recruiter | employer.pb38.owner
RT-PB38-revoking-a-pending-invitation-shows-a-co | employer.pb38.owner | employer.pb38.invitee-2
TC-PB39-01 | employer.pb39.owner | employer.pb39.recruiter
TC-PB39-02 | employer.pb39.transfer-owner | employer.pb39.transfer-target
TC-PB39-03 | employer.pb39.hiring-manager | employer.pb39.recruiter
TC-PB39-04 | employer.pb39.transfer-owner | employer.pb39.transfer-target
RT-PB39-OWNER-selects-a-member-and-changes-the-r | employer.pb39.owner | employer.pb39.recruiter
TC-PB40-01 | employer.pb40.owner | employer.pb40.member
TC-PB40-02 | employer.pb40.owner |
RT-PB40-remove-member-shows-a-confirmation-dialo | employer.pb40.owner | employer.pb40.member-ui

TC-PB41-01 | employer.pb41.owner |
TC-PB41-02 | employer.pb41.owner |
TC-PB41-03 | candidate.pb41.talent | employer.pb41.no-company
TC-PB42-01 | employer.pb42.owner |
TC-PB42-02 | employer.pb42.owner |
TC-PB42-03 | employer.pb42.other | employer.pb42.owner
RT-PB42-open-a-DRAFT-job-and-edit-it | employer.pb42.owner |
RT-PB42-open-a-REJECTED-job-and-edit-it | employer.pb42.owner |
TC-PB43-01 | employer.pb43.owner |
TC-PB43-02 | employer.pb43.recruiter | employer.pb43.owner
TC-PB43-03 | employer.pb43.owner |
RT-PB43-pay-on-Stripe-hosted-Checkout-with-a-tes | employer.pb43.owner |
PW-apply-to-hire | employer.pb43.owner | candidate.pb43.hire
PW-checkout-to-job-live | employer.pb43.unverified | admin.pb43.moderator
TC-PB44-01 | SYSTEM | employer.pb44.verified
TC-PB44-02 | SYSTEM | employer.pb44.unverified
TC-PB44-03 | SYSTEM | employer.pb44.keyword
TC-PB45-01 | employer.pb45.owner | employer.pb45.other
TC-PB45-02 | employer.pb45.owner | candidate.pb45.applicant, candidate.pb45.late
RT-PB45-select-an-ACTIVE-job-and-click-Close-lis | employer.pb45.owner |
TC-PB46-01 | SYSTEM |
TC-PB46-02 | SYSTEM | employer.pb46.owner
TC-REG-D22-01 | SYSTEM | employer.pb46.owner
TC-PB47-01 | GUEST | employer.pb47.owner
TC-PB47-02 | GUEST | employer.pb47.owner
TC-PB47-03 | candidate.pb47.searcher | employer.pb47.owner
TC-PB47-04 | GUEST | employer.pb47.owner
TC-PB48-01 | GUEST | employer.pb48.owner, candidate.pb48.viewer
TC-PB48-02 | GUEST |
TC-PB49-01 | candidate.pb49.saver | employer.pb49.owner
TC-PB49-02 | GUEST | candidate.pb49.saved
TC-PB50-01 | candidate.pb50.skills | employer.pb50.owner
RT-PB50-talent-with-skills-sees-match-score-with | candidate.pb50.skills | employer.pb50.owner
RT-PB50-talent-without-skills-sees-a-prompt-to-u | candidate.pb50.no-skills | employer.pb50.owner
TC-PB51-01 | GUEST | employer.pb51.owner
TC-PB51-02 | GUEST | employer.pb51.owner
TC-PB52-01 | GUEST |
RT-PB52-pick-a-skill-from-the-suggestions-to-tag | candidate.pb52.tagger |

TC-PB53-01 | candidate.pb53.success | employer.pb53.review
TC-PB53-02 | candidate.pb53.duplicate | employer.pb53.review
TC-PB53-03 | candidate.pb53.no-cv | employer.pb53.review
TC-PB53-04 | candidate.pb53.invalid | employer.pb53.review
TC-PB53-05 | candidate.pb53.profile-cv | employer.pb53.review, candidate.pb53.multi-cv
RT-PB53-click-Send-application-on-the-job-page | candidate.pb53.ui | employer.pb53.review
TC-PB54-01 | candidate.pb54.owner | employer.pb54.company
TC-PB54-02 | candidate.pb54.other | candidate.pb54.owner
TC-PB55-01 | candidate.pb55.applied | employer.pb55.owner, candidate.pb55.final
RT-PB55-withdraw-from-application-detail-with-co | candidate.pb55.ui | employer.pb55.owner
TC-PB56-01 | employer.pb56.owner | candidate.pb56.interview
TC-PB56-02 | candidate.pb56.offered-decline | employer.pb56.owner
TC-PB56-03 | candidate.pb56.offered-accept | employer.pb56.owner, candidate.pb56.outsider
TC-PB57-01 | employer.pb57.owner | candidate.pb57.applicant-1, candidate.pb57.applicant-2, candidate.pb57.formula
TC-PB57-02 | employer.pb57.other | candidate.pb57.applicant-1
TC-PB57-03 | employer.pb57.owner | candidate.pb57.formula
TC-PB58-01 | employer.pb58.owner | candidate.pb58.applied
TC-PB58-02 | employer.pb58.owner | candidate.pb58.reviewing
TC-PB58-03 | employer.pb58.owner | candidate.pb58.reject, employer.pb58.interviewer
RT-PB58-employer-opens-the-application-and-moves | employer.pb58.owner | candidate.pb58.ui
TC-PB59-01 | employer.pb59.owner | candidate.pb59.applied-1, candidate.pb59.applied-2, candidate.pb59.offered, candidate.pb59.accepted
TC-PB59-02 | employer.pb59.owner | employer.pb59.other, candidate.pb59.foreign
TC-PB59-03 | employer.pb59.owner | candidate.pb59.accepted
RT-PB59-select-several-applicants-bulk-toolbar-c | employer.pb59.owner | candidate.pb59.applied-1, candidate.pb59.applied-2
TC-PB60-01 | employer.pb60.owner | candidate.pb60.applied, candidate.pb60.interview
TC-PB60-02 | employer.pb60.owner | candidate.pb60.interview, employer.pb60.interviewer
RT-PB60-on-an-INTERVIEW-candidate-click-Schedule | employer.pb60.owner | candidate.pb60.ui
TC-PB61-01 | candidate.pb61.proposed | employer.pb61.owner
TC-PB61-02 | candidate.pb61.other | candidate.pb61.proposed
RT-PB61-talent-opens-the-proposed-interview-deta | candidate.pb61.ui | employer.pb61.owner
TC-PB62-01 | employer.pb62.owner | candidate.pb62.confirmed
RT-PB62-employer-clicks-Cancel-interview-enters | employer.pb62.owner | candidate.pb62.ui
TC-PB63-01 | candidate.pb63.confirmed | employer.pb63.owner
RT-PB63-open-a-CONFIRMED-interview-and-download | candidate.pb63.confirmed | employer.pb63.owner
TC-PB64-01 | employer.pb64.interviewer | candidate.pb64.interviewed, employer.pb64.owner
TC-PB64-02 | employer.pb64.interviewer | candidate.pb64.interviewed
TC-PB64-03 | employer.pb64.interviewer | candidate.pb64.scored
RT-PB64-interviewer-opens-the-candidate-after-th | employer.pb64.interviewer | candidate.pb64.interviewed
TC-PB65-01 | employer.pb65.owner | employer.pb65.interviewer-1, employer.pb65.interviewer-2, candidate.pb65.scored
RT-PB65-employer-opens-the-scorecards-section-of | employer.pb65.owner | candidate.pb65.scored
TC-PB66-01 | employer.pb66.owner | candidate.pb66.cv
TC-PB66-02 | employer.pb66.owner | candidate.pb66.cv
TC-PB66-03 | employer.pb66.owner | candidate.pb66.no-cv, employer.pb66.interviewer
RT-PB66-Analyze-with-AI-calls-the-model-then-Reg | employer.pb66.owner | candidate.pb66.cv
TC-PB67-01 | employer.pb67.owner | candidate.pb67.cv
TC-PB68-01 | candidate.pb68.applicant | employer.pb68.owner
TC-PB68-02 | candidate.pb68.applicant | candidate.pb68.outsider
RT-PB68-open-the-Messages-tab-a-new-message-appe | candidate.pb68.applicant | employer.pb68.owner
TC-PB69-01 | employer.pb69.owner | employer.pb69.recruiter, candidate.pb69.applicant
RT-PB69-company-member-opens-Private-notes-on-th | employer.pb69.recruiter | candidate.pb69.applicant
TC-PB70-01 | candidate.pb70.future | employer.pb70.owner
TC-PB70-02 | candidate.pb70.past | employer.pb70.owner
RT-PB70-open-the-partner-review-page-client-chec | candidate.pb70.past | employer.pb70.owner
TC-PB71-01 | candidate.pb71.eligible | employer.pb71.owner, candidate.pb71.reviewed
RT-PB71-eligible-user-opens-the-review-form-and | candidate.pb71.eligible | employer.pb71.owner
TC-PB72-01 | GUEST | candidate.pb72.reviewed, employer.pb72.owner
RT-PB72-open-the-reviews-section-on-a-public-tal | GUEST | candidate.pb72.reviewed

TC-PB73-01 | candidate.pb73.inbox | employer.pb73.inbox
RT-PB73-click-the-bell-icon-in-the-navbar | candidate.pb73.inbox |
TC-PB74-01 | candidate.pb74.unread | candidate.pb74.zero
RT-PB74-bell-shows-the-unread-count-badge-hides | candidate.pb74.unread | candidate.pb74.zero
TC-PB75-01 | candidate.pb75.reader |
TC-PB75-02 | candidate.pb75.reader |
TC-PB75-03 | candidate.pb75.reader | candidate.pb75.other
TC-PB76-01 | candidate.pb76.alerts |
TC-PB76-02 | candidate.pb76.alerts | employer.pb76.forbidden
RT-PB76-fill-the-alert-form-and-click-Create-ale | candidate.pb76.ui |
TC-PB77-01 | candidate.pb77.alerts | candidate.pb77.other
TC-PB78-01 | SYSTEM |
TC-PB78-02 | SYSTEM | candidate.pb78.immediate, employer.pb78.owner
TC-PB78-03 | SYSTEM | candidate.pb78.paused, employer.pb78.owner
TC-REG-D16-01 | SYSTEM | candidate.pb78.immediate, candidate.pb79.invited, employer.pb86.owner
TC-PB79-01 | employer.pb79.owner | candidate.pb79.target
TC-PB79-02 | employer.pb79.owner | candidate.pb79.invited, candidate.pb79.other
TC-PB79-03 | candidate.pb79.invited | candidate.pb79.other
RT-PB79-employer-views-a-candidate-profile-and-c | employer.pb79.owner | candidate.pb79.target
TC-PB80-01 | employer.pb80.owner |
TC-REG-D11-01 | employer.pb80.owner |
RT-PB80-OWNER-picks-a-plan-for-a-DRAFT-job-befor | employer.pb80.owner |
TC-PB81-01 | SYSTEM | employer.pb81.owner
TC-PB81-02 | SYSTEM | employer.pb81.owner
TC-PB81-03 | SYSTEM | employer.pb81.owner
TC-PB82-01 | GUEST | employer.pb82.owner
TC-PB82-02 | GUEST | employer.pb82.owner

TC-PB83-01 | admin.pb83.verifier | employer.pb83.pending
TC-PB83-02 | admin.pb83.verifier | employer.pb83.pending, candidate.pb83.talent, employer.pb83.employer
RT-PB83-ADMIN-clicks-Verify-on-a-pending-company | admin.pb83.verifier | employer.pb83.pending-ui
TC-PB84-01 | admin.pb84.moderator | employer.pb84.target
RT-PB84-ADMIN-opens-the-company-and-clicks-Suspe | admin.pb84.moderator | employer.pb84.target-ui
TC-PB85-01 | admin.pb85.reviewer | employer.pb85.pending-job
TC-PB85-02 | candidate.pb85.talent |
TC-PB86-01 | admin.pb86.moderator | employer.pb86.owner
TC-PB86-02 | admin.pb86.moderator | employer.pb86.owner
TC-PB87-01 | admin.pb87.moderator | employer.pb87.owner
RT-PB87-ADMIN-sees-the-AI-risk-check-in-the-revi | admin.pb87.moderator | employer.pb87.owner
TC-PB88-01 | candidate.pb88.reporter | employer.pb88.owner
TC-PB88-02 | candidate.pb88.duplicate | GUEST
RT-PB88-click-Report-this-job-on-the-job-page | candidate.pb88.reporter | employer.pb88.owner
TC-PB89-01 | admin.pb89.moderator | employer.pb89.owner, candidate.pb89.reporter
TC-PB89-02 | admin.pb89.moderator | employer.pb89.owner, candidate.pb89.reporter
TC-PB90-01 | admin.pb90.viewer | candidate.pb90.searchable, employer.pb90.searchable, candidate.pb90.banned
TC-PB91-01 | admin.pb91.moderator | candidate.pb91.target
TC-PB91-02 | admin.pb91.moderator | candidate.pb91.banned
TC-REG-D1-03 | admin.pb91.moderator | candidate.pb91.token
RT-PB91-ADMIN-selects-a-user-and-clicks-Ban | admin.pb91.moderator | candidate.pb91.ui
TC-PB92-01 | admin.pb92.moderator | candidate.pb92.target
TC-PB92-02 | employer.pb92.non-admin | candidate.pb92.target
TC-REG-D1-04 | admin.pb92.moderator | candidate.pb92.token
RT-PB92-ADMIN-changes-a-user-s-role-and-clicks-S | admin.pb92.moderator | candidate.pb92.ui
TC-PB93-01 | admin.pb93.auditor |
TC-PB94-00 | SYSTEM |
TC-PB94-01 | candidate.pb94.chat |
TC-PB94-02 | candidate.pb94.chat | GUEST
TC-PB94-03 | employer.pb94.recruiter | employer.pb94.other, candidate.pb94.applicant
TC-PB94-04 | candidate.pb94.chat |
TC-PB95-01 | candidate.pb95.chat |
TC-PB96-01 | candidate.pb96.chat |
TC-PB96-02 | candidate.pb96.other | candidate.pb96.chat
RT-PB96-open-the-conversation-history-list-in-th | candidate.pb96.chat |
`;

export interface TcAccounts {
  tc: string;
  primary: string;
  supporting: string[];
}

export const TC_ACCOUNTS: TcAccounts[] = TABLE.split("\n")
  .map((l) => l.trim())
  .filter(Boolean)
  .map((l) => {
    const [tc, primary, rest] = l.split("|").map((s) => s.trim());
    return {
      tc: tc!,
      primary: primary!,
      supporting: (rest ?? "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
    };
  });
