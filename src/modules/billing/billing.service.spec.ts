import Stripe from "stripe";
import { BillingService } from "./billing.service";
import {
  BadRequestApiException,
  NotFoundApiException,
  ServiceUnavailableApiException,
} from "@/common/exceptions/api.exception";
import type { JobPayer } from "./guards/job-payer-ownership.guard";

// Ownership is enforced upstream by JobPayerOwnershipGuard — this test covers
// only what's left in the service: the payability check.

describe("BillingService.createCheckoutSession", () => {
  const makeService = (stripeCreate: jest.Mock) => {
    const stripe = { checkout: { sessions: { create: stripeCreate } } };
    const billingRepository = { setStripeSessionId: jest.fn() };
    const config = {
      get: jest.fn().mockReturnValue("https://app.example.com"),
    };
    return new BillingService(
      stripe as never,
      billingRepository as never,
      {} as never,
      config as never,
      {} as never,
    );
  };

  // A missing key must never reach Stripe: the placeholder client would still
  // get a session back, from an anonymous sandbox outside our account.
  it("answers 503 without calling Stripe when no key is configured", async () => {
    const stripeCreate = jest.fn();
    const service = new BillingService(
      { checkout: { sessions: { create: stripeCreate } } } as never,
      { setStripeSessionId: jest.fn() } as never,
      {} as never,
      { get: jest.fn().mockReturnValue(undefined) } as never,
      {} as never,
    );
    const job = { id: "job-1", status: "DRAFT", planPaid: false } as JobPayer;

    await expect(
      service.createCheckoutSession(job, "owner-1"),
    ).rejects.toBeInstanceOf(ServiceUnavailableApiException);
    expect(stripeCreate).not.toHaveBeenCalled();
  });

  it("rejects a job that isn't DRAFT", async () => {
    const service = makeService(jest.fn());
    const job = { status: "ACTIVE", planPaid: false } as JobPayer;

    await expect(
      service.createCheckoutSession(job, "owner-1"),
    ).rejects.toBeInstanceOf(BadRequestApiException);
  });

  it("rejects a job that's already paid", async () => {
    const service = makeService(jest.fn());
    const job = { status: "DRAFT", planPaid: true } as JobPayer;

    await expect(
      service.createCheckoutSession(job, "owner-1"),
    ).rejects.toBeInstanceOf(BadRequestApiException);
  });

  it("creates a checkout session for a payable job", async () => {
    const stripeCreate = jest.fn().mockResolvedValue({
      id: "cs_1",
      url: "https://checkout.stripe.com/cs_1",
    });
    const service = makeService(stripeCreate);
    const job = {
      id: "job-1",
      status: "DRAFT",
      planPaid: false,
      planType: "STANDARD",
      title: "Backend Engineer",
    } as JobPayer;

    const result = await service.createCheckoutSession(job, "owner-1");
    expect(stripeCreate).toHaveBeenCalled();
    expect(result.url).toBe("https://checkout.stripe.com/cs_1");
  });

  // PB43: a cancelled payment returns to the dashboard ("Pay to publish" on
  // the DRAFT row), not the wizard that would create a second job.
  it("sends a cancelled checkout back to the employer dashboard", async () => {
    const stripeCreate = jest
      .fn()
      .mockResolvedValue({ id: "cs_1", url: "https://checkout.stripe.com" });
    const service = makeService(stripeCreate);
    const job = {
      id: "job-1",
      status: "DRAFT",
      planPaid: false,
      planType: "STANDARD",
      title: "Backend Engineer",
    } as JobPayer;

    await service.createCheckoutSession(job, "owner-1");
    expect(stripeCreate.mock.calls[0][0].cancel_url).toBe(
      "https://app.example.com/employer-dashboard?checkout=cancelled",
    );
  });

  it("maps Stripe being unreachable to 503 and stores no session", async () => {
    const stripeCreate = jest.fn().mockRejectedValue(
      new Stripe.errors.StripeConnectionError({
        type: "api_error",
        message: "getaddrinfo ENOTFOUND api.stripe.com",
      }),
    );
    const billingRepository = { setStripeSessionId: jest.fn() };
    const service = new BillingService(
      { checkout: { sessions: { create: stripeCreate } } } as never,
      billingRepository as never,
      {} as never,
      { get: jest.fn().mockReturnValue("https://app.example.com") } as never,
      {} as never,
    );
    const job = {
      id: "job-1",
      status: "DRAFT",
      planPaid: false,
      planType: "STANDARD",
      title: "Backend Engineer",
    } as JobPayer;

    await expect(
      service.createCheckoutSession(job, "owner-1"),
    ).rejects.toBeInstanceOf(ServiceUnavailableApiException);
    expect(billingRepository.setStripeSessionId).not.toHaveBeenCalled();
  });

  // A placeholder/invalid STRIPE_SECRET_KEY on a deployment used to surface as
  // a bare 500 INTERNAL_ERROR ("Invalid API Key provided: REPLACE_…_KEY").
  it.each([
    [
      "an invalid key",
      () =>
        new Stripe.errors.StripeAuthenticationError({
          type: "invalid_request_error",
          message:
            "Invalid API Key provided: REPLACE_***************************_KEY",
          statusCode: 401,
        } as never),
    ],
    [
      "a restricted key without Checkout permission",
      () =>
        new Stripe.errors.StripePermissionError({
          type: "invalid_request_error",
          message:
            "The provided key 'rk_test_***' does not have the required permissions",
          statusCode: 403,
        } as never),
    ],
  ])(
    "maps Stripe rejecting %s to 503, stores no session and never logs the key",
    async (_label, makeError) => {
      const stripeCreate = jest.fn().mockRejectedValue(makeError());
      const billingRepository = { setStripeSessionId: jest.fn() };
      const service = new BillingService(
        { checkout: { sessions: { create: stripeCreate } } } as never,
        billingRepository as never,
        {} as never,
        { get: jest.fn().mockReturnValue("https://app.example.com") } as never,
        {} as never,
      );
      const logged = jest
        .spyOn(
          (service as unknown as { logger: { error: () => void } }).logger,
          "error",
        )
        .mockImplementation(() => undefined);
      const job = {
        id: "job-1",
        status: "DRAFT",
        planPaid: false,
        planType: "STANDARD",
        title: "Backend Engineer",
      } as JobPayer;

      await expect(
        service.createCheckoutSession(job, "owner-1"),
      ).rejects.toBeInstanceOf(ServiceUnavailableApiException);
      expect(billingRepository.setStripeSessionId).not.toHaveBeenCalled();
      expect(logged).toHaveBeenCalledTimes(1);
      const message = String((logged.mock.calls[0] as unknown[])[0]);
      expect(message).toContain("STRIPE_SECRET_KEY");
      expect(message).not.toMatch(/REPLACE_|rk_test_|sk_test_/);
    },
  );

  it("still propagates other Stripe errors (e.g. invalid request) unchanged", async () => {
    const error = new Stripe.errors.StripeInvalidRequestError({
      type: "invalid_request_error",
      message: "Invalid currency",
    } as never);
    const service = new BillingService(
      {
        checkout: { sessions: { create: jest.fn().mockRejectedValue(error) } },
      } as never,
      { setStripeSessionId: jest.fn() } as never,
      {} as never,
      { get: jest.fn().mockReturnValue("https://app.example.com") } as never,
      {} as never,
    );
    const job = {
      id: "job-1",
      status: "DRAFT",
      planPaid: false,
      planType: "STANDARD",
      title: "Backend Engineer",
    } as JobPayer;

    await expect(service.createCheckoutSession(job, "owner-1")).rejects.toBe(
      error,
    );
  });

  // Stripe rejects a reused idempotency key whose parameters changed, so a
  // retry after switching plan (or editing the title) needs a different key,
  // while a genuine double-submit must still share one.
  it("keys idempotency on the request: same for a repeat, new after a plan or title change", async () => {
    const stripeCreate = jest
      .fn()
      .mockResolvedValue({ id: "cs_1", url: "https://checkout.stripe.com" });
    const service = makeService(stripeCreate);
    const job = {
      id: "job-1",
      status: "DRAFT",
      planPaid: false,
      planType: "STANDARD",
      title: "Backend Engineer",
    } as JobPayer;

    await service.createCheckoutSession(job, "owner-1");
    await service.createCheckoutSession(job, "owner-1");
    await service.createCheckoutSession(
      { ...job, planType: "FEATURED" } as JobPayer,
      "owner-1",
    );
    await service.createCheckoutSession(
      { ...job, title: "Senior Backend Engineer" } as JobPayer,
      "owner-1",
    );
    const keys = stripeCreate.mock.calls.map(
      (call) => call[1].idempotencyKey as string,
    );
    expect(keys[0]).toBe(keys[1]);
    expect(keys[0]).toMatch(/^checkout:job-1:[0-9a-f]{32}$/);
    expect(new Set(keys).size).toBe(3);
  });

  // Same threshold/cooldown as EmailService's breaker (5 consecutive
  // failures) — verifies BillingService wires it up correctly, not the
  // breaker's own state machine (covered by circuit-breaker.spec.ts).
  it("fails fast with ServiceUnavailableApiException after 5 consecutive Stripe failures, without calling Stripe again", async () => {
    const stripeCreate = jest.fn().mockRejectedValue(new Error("stripe down"));
    const service = makeService(stripeCreate);
    const job = {
      id: "job-1",
      status: "DRAFT",
      planPaid: false,
      planType: "STANDARD",
      title: "Backend Engineer",
    } as JobPayer;

    for (let i = 0; i < 5; i += 1) {
      await expect(
        service.createCheckoutSession(job, "owner-1"),
      ).rejects.toThrow("stripe down");
    }
    expect(stripeCreate).toHaveBeenCalledTimes(5);

    await expect(
      service.createCheckoutSession(job, "owner-1"),
    ).rejects.toBeInstanceOf(ServiceUnavailableApiException);
    expect(stripeCreate).toHaveBeenCalledTimes(5);
  });
});

describe("BillingService.handleWebhookEvent auto-approval", () => {
  const baseJob = {
    id: "job-1",
    title: "Backend Engineer",
    slug: "backend-engineer",
    description: "x".repeat(100),
    salaryMin: 1000,
    categories: [{ categoryId: "cat-1" }],
    employer: { isVerified: true, user: { email: "employer@acme.com" } },
  };

  const makeService = ({
    job,
    jobsService = { approveForReview: jest.fn() },
  }: {
    job: typeof baseJob | null;
    jobsService?: { approveForReview: jest.Mock };
  }) => {
    const stripe = {
      webhooks: {
        constructEvent: jest.fn().mockReturnValue({
          type: "checkout.session.completed",
          data: {
            object: {
              id: "cs_1",
              mode: "payment",
              payment_status: "paid",
              amount_total: 15000,
              currency: "usd",
              metadata: { jobId: "job-1" },
            },
          },
        }),
      },
    };
    const billingRepository = {
      markJobPaidAndSubmitted: jest.fn().mockResolvedValue(job),
    };
    const emailService = {
      sendJobLiveEmail: jest.fn().mockResolvedValue(undefined),
      sendJobSubmittedEmail: jest.fn().mockResolvedValue(undefined),
    };
    const config = { get: jest.fn().mockReturnValue("whsec_test") };
    const service = new BillingService(
      stripe as never,
      billingRepository as never,
      emailService as never,
      config as never,
      jobsService as never,
    );
    return { service, jobsService, emailService, config };
  };

  it("auto-approves and sends the live email for a verified employer with a complete job", async () => {
    const { service, jobsService, emailService } = makeService({
      job: baseJob,
    });

    await service.handleWebhookEvent(Buffer.from(""), "sig");

    expect(jobsService.approveForReview).toHaveBeenCalledWith("job-1");
    expect(emailService.sendJobLiveEmail).toHaveBeenCalledWith(
      "employer@acme.com",
      "Backend Engineer",
      "backend-engineer",
    );
  });

  it("leaves the job queued and sends the submitted email when the employer isn't verified", async () => {
    const { service, jobsService, emailService } = makeService({
      job: { ...baseJob, employer: { ...baseJob.employer, isVerified: false } },
    });

    await service.handleWebhookEvent(Buffer.from(""), "sig");

    expect(jobsService.approveForReview).not.toHaveBeenCalled();
    expect(emailService.sendJobSubmittedEmail).toHaveBeenCalledWith(
      "employer@acme.com",
      "Backend Engineer",
    );
  });

  it("leaves the job queued when a criterion (e.g. no categories) is missing", async () => {
    const { service, jobsService, emailService } = makeService({
      job: { ...baseJob, categories: [] },
    });

    await service.handleWebhookEvent(Buffer.from(""), "sig");

    expect(jobsService.approveForReview).not.toHaveBeenCalled();
    expect(emailService.sendJobSubmittedEmail).toHaveBeenCalled();
  });

  it("leaves the job queued when its text contains a JOB_BANNED_KEYWORDS entry (PB44 AC2.1)", async () => {
    const { service, jobsService, emailService, config } = makeService({
      job: {
        ...baseJob,
        description: `Casino promo role. ${baseJob.description}`,
      },
    });
    config.get.mockImplementation((key: string) =>
      key === "JOB_BANNED_KEYWORDS" ? "casino, gambling" : "whsec_test",
    );

    await service.handleWebhookEvent(Buffer.from(""), "sig");

    expect(jobsService.approveForReview).not.toHaveBeenCalled();
    expect(emailService.sendJobSubmittedEmail).toHaveBeenCalled();
  });

  it("does nothing when the job was already handled (markJobPaidAndSubmitted returns null)", async () => {
    const { service, jobsService, emailService } = makeService({ job: null });

    await service.handleWebhookEvent(Buffer.from(""), "sig");

    expect(jobsService.approveForReview).not.toHaveBeenCalled();
    expect(emailService.sendJobLiveEmail).not.toHaveBeenCalled();
    expect(emailService.sendJobSubmittedEmail).not.toHaveBeenCalled();
  });
});

// Covers the gap where markJobPaidAndSubmitted and the conditional
// approveForReview in handleWebhookEvent above are two separate, non-atomic
// writes — a crash (or thrown error) between them leaves a job stuck
// planPaid:true, status:PENDING_REVIEW forever, since a Stripe retry's
// markJobPaidAndSubmitted call sees planPaid already true and no-ops.
describe("BillingService.reconcileStuckJobs", () => {
  const stuckJob = {
    id: "job-1",
    title: "Backend Engineer",
    slug: "backend-engineer",
    description: "x".repeat(100),
    salaryMin: 1000,
    categories: [{ categoryId: "cat-1" }],
    employer: { isVerified: true, user: { email: "employer@acme.com" } },
  };

  const makeService = ({
    stuckJobs,
    approveForReview = jest.fn().mockResolvedValue({ status: "ACTIVE" }),
  }: {
    stuckJobs: (typeof stuckJob)[];
    approveForReview?: jest.Mock;
  }) => {
    const billingRepository = {
      findStuckPaidJobs: jest.fn().mockResolvedValue(stuckJobs),
    };
    const emailService = {
      sendJobLiveEmail: jest.fn().mockResolvedValue(undefined),
    };
    const jobsService = { approveForReview };
    const service = new BillingService(
      {} as never,
      billingRepository as never,
      emailService as never,
      { get: jest.fn() } as never,
      jobsService as never,
    );
    return { service, billingRepository, jobsService, emailService };
  };

  it("approves an eligible stuck job and sends the live email", async () => {
    const { service, jobsService, emailService } = makeService({
      stuckJobs: [stuckJob],
    });

    const result = await service.reconcileStuckJobs();

    expect(jobsService.approveForReview).toHaveBeenCalledWith("job-1");
    expect(emailService.sendJobLiveEmail).toHaveBeenCalledWith(
      "employer@acme.com",
      "Backend Engineer",
      "backend-engineer",
    );
    expect(result).toEqual({ checked: 1, approved: 1 });
  });

  it("leaves a stuck job alone (and never calls approveForReview) when it isn't actually auto-approval-eligible", async () => {
    const { service, jobsService, emailService } = makeService({
      stuckJobs: [
        { ...stuckJob, employer: { ...stuckJob.employer, isVerified: false } },
      ],
    });

    const result = await service.reconcileStuckJobs();

    expect(jobsService.approveForReview).not.toHaveBeenCalled();
    expect(emailService.sendJobLiveEmail).not.toHaveBeenCalled();
    expect(result).toEqual({ checked: 1, approved: 0 });
  });

  it("skips the email when approveForReview's own CAS finds the job already moved on", async () => {
    const { service, emailService } = makeService({
      stuckJobs: [stuckJob],
      approveForReview: jest.fn().mockResolvedValue(null),
    });

    const result = await service.reconcileStuckJobs();

    expect(emailService.sendJobLiveEmail).not.toHaveBeenCalled();
    expect(result).toEqual({ checked: 1, approved: 0 });
  });

  it("skips a run that starts while a previous one on this instance is still in progress", async () => {
    let resolveFindStuckPaidJobs!: (jobs: (typeof stuckJob)[]) => void;
    const billingRepository = {
      findStuckPaidJobs: jest.fn(
        () =>
          new Promise<(typeof stuckJob)[]>((resolve) => {
            resolveFindStuckPaidJobs = resolve;
          }),
      ),
    };
    const service = new BillingService(
      {} as never,
      billingRepository as never,
      { sendJobLiveEmail: jest.fn() } as never,
      { get: jest.fn() } as never,
      { approveForReview: jest.fn() } as never,
    );

    const first = service.reconcileStuckJobs();
    const secondResult = await service.reconcileStuckJobs();

    expect(secondResult).toEqual({ checked: 0, approved: 0 });
    expect(billingRepository.findStuckPaidJobs).toHaveBeenCalledTimes(1);

    resolveFindStuckPaidJobs([]);
    await expect(first).resolves.toEqual({ checked: 0, approved: 0 });
  });
});

describe("BillingService.confirmSession", () => {
  it("throws BadRequestApiException if session retrieval fails or is invalid", async () => {
    const stripe = {
      checkout: {
        sessions: {
          retrieve: jest.fn().mockRejectedValue(new Error("Stripe error")),
        },
      },
    };
    const service = new BillingService(
      stripe as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );

    await expect(
      service.confirmSession("cs_invalid", "user-1"),
    ).rejects.toBeInstanceOf(BadRequestApiException);
  });

  it("confirms session, marks job paid and returns status", async () => {
    const session = {
      id: "cs_123",
      payment_status: "paid",
      status: "complete",
      metadata: { jobId: "job-1" },
      amount_total: 15000,
      currency: "usd",
    };
    const stripe = {
      checkout: {
        sessions: {
          retrieve: jest.fn().mockResolvedValue(session),
        },
      },
    };
    const mockJob = {
      id: "job-1",
      title: "Backend Engineer",
      slug: "backend-engineer",
      status: "PENDING_REVIEW",
      description: "x".repeat(100),
      salaryMin: 1000,
      categories: [{ categoryId: "cat-1" }],
      employerId: "emp-1",
      employer: { isVerified: false, user: { email: "employer@acme.com" } },
    };
    const billingRepository = {
      findJobWithEmployer: jest.fn().mockResolvedValue(mockJob),
      findCompanyMembership: jest
        .fn()
        .mockResolvedValue({ employerId: "emp-1", role: "OWNER" }),
      markJobPaidAndSubmitted: jest.fn().mockResolvedValue(mockJob),
    };
    const emailService = {
      sendJobSubmittedEmail: jest.fn().mockResolvedValue(undefined),
    };
    const jobsService = { approveForReview: jest.fn() };
    const config = { get: jest.fn().mockReturnValue(undefined) };

    const service = new BillingService(
      stripe as never,
      billingRepository as never,
      emailService as never,
      config as never,
      jobsService as never,
    );

    const result = await service.confirmSession("cs_123", "user-1");
    expect(result).toEqual({
      success: true,
      jobId: "job-1",
      status: "PENDING_REVIEW",
    });
    expect(billingRepository.markJobPaidAndSubmitted).toHaveBeenCalledWith(
      "job-1",
      "cs_123",
      15000,
      "usd",
    );
    expect(jobsService.approveForReview).not.toHaveBeenCalled();
    expect(emailService.sendJobSubmittedEmail).toHaveBeenCalledWith(
      "employer@acme.com",
      "Backend Engineer",
    );
  });

  it("returns ACTIVE when a verified company's paid job is auto-approved (PB44)", async () => {
    const session = {
      id: "cs_789",
      payment_status: "paid",
      status: "complete",
      metadata: { jobId: "job-1" },
      amount_total: 15000,
      currency: "usd",
    };
    const stripe = {
      checkout: {
        sessions: { retrieve: jest.fn().mockResolvedValue(session) },
      },
    };
    const paidJob = {
      id: "job-1",
      title: "Backend Engineer",
      slug: "backend-engineer",
      status: "PENDING_REVIEW",
      description: "x".repeat(100),
      salaryMin: 1000,
      categories: [{ categoryId: "cat-1" }],
      employerId: "emp-1",
      employer: { isVerified: true, user: { email: "employer@acme.com" } },
    };
    const billingRepository = {
      findJobWithEmployer: jest
        .fn()
        .mockResolvedValueOnce({
          id: "job-1",
          employerId: "emp-1",
          status: "DRAFT",
        })
        .mockResolvedValueOnce({
          id: "job-1",
          employerId: "emp-1",
          status: "ACTIVE",
        }),
      findCompanyMembership: jest
        .fn()
        .mockResolvedValue({ employerId: "emp-1", role: "OWNER" }),
      markJobPaidAndSubmitted: jest.fn().mockResolvedValue(paidJob),
    };
    const emailService = {
      sendJobLiveEmail: jest.fn().mockResolvedValue(undefined),
    };
    const jobsService = {
      approveForReview: jest.fn().mockResolvedValue({ status: "ACTIVE" }),
    };
    const config = { get: jest.fn().mockReturnValue(undefined) };
    const service = new BillingService(
      stripe as never,
      billingRepository as never,
      emailService as never,
      config as never,
      jobsService as never,
    );

    const result = await service.confirmSession("cs_789", "user-1");
    expect(jobsService.approveForReview).toHaveBeenCalledWith("job-1");
    expect(result).toEqual({ success: true, jobId: "job-1", status: "ACTIVE" });
  });

  it.each([
    ["no company membership", null],
    ["a member of another company", { employerId: "emp-2", role: "OWNER" }],
    [
      "a RECRUITER of the same company",
      { employerId: "emp-1", role: "RECRUITER" },
    ],
  ])(
    "returns 404 and does not mark the job paid when the caller is %s",
    async (_label, membership) => {
      const stripe = {
        checkout: {
          sessions: {
            retrieve: jest.fn().mockResolvedValue({
              id: "cs_123",
              payment_status: "paid",
              status: "complete",
              metadata: { jobId: "job-1" },
              amount_total: 15000,
              currency: "usd",
            }),
          },
        },
      };
      const billingRepository = {
        findJobWithEmployer: jest
          .fn()
          .mockResolvedValue({ id: "job-1", employerId: "emp-1" }),
        findCompanyMembership: jest.fn().mockResolvedValue(membership),
        markJobPaidAndSubmitted: jest.fn(),
      };
      const service = new BillingService(
        stripe as never,
        billingRepository as never,
        {} as never,
        {} as never,
        {} as never,
      );

      await expect(
        service.confirmSession("cs_123", "user-2"),
      ).rejects.toBeInstanceOf(NotFoundApiException);
      expect(billingRepository.markJobPaidAndSubmitted).not.toHaveBeenCalled();
    },
  );
});

describe("BillingService.syncEmployerPendingPayments", () => {
  it("syncs paid draft jobs for employer", async () => {
    const session = {
      id: "cs_456",
      payment_status: "paid",
      status: "complete",
      amount_total: 15000,
      currency: "usd",
    };
    const stripe = {
      checkout: {
        sessions: {
          retrieve: jest.fn().mockResolvedValue(session),
        },
      },
    };
    const draftJob = {
      id: "job-draft-1",
      stripeSessionId: "cs_456",
      employerId: "emp-1",
      planType: "STANDARD",
    };
    const mockPaidJob = {
      id: "job-draft-1",
      title: "Backend Engineer",
      slug: "backend-engineer",
      status: "PENDING_REVIEW",
      description: "x".repeat(100),
      salaryMin: 1000,
      categories: [{ categoryId: "cat-1" }],
      employer: { isVerified: false, user: { email: "employer@acme.com" } },
    };
    const billingRepository = {
      findDraftJobsWithStripeSession: jest.fn().mockResolvedValue([draftJob]),
      markJobPaidAndSubmitted: jest.fn().mockResolvedValue(mockPaidJob),
    };
    const emailService = {
      sendJobSubmittedEmail: jest.fn().mockResolvedValue(undefined),
    };
    const jobsService = { approveForReview: jest.fn() };
    const config = { get: jest.fn().mockReturnValue("sk_test_key") };

    const service = new BillingService(
      stripe as never,
      billingRepository as never,
      emailService as never,
      config as never,
      jobsService as never,
    );

    const synced = await service.syncEmployerPendingPayments("emp-1");
    expect(synced).toBe(1);
    expect(billingRepository.markJobPaidAndSubmitted).toHaveBeenCalledWith(
      "job-draft-1",
      "cs_456",
      15000,
      "usd",
    );
  });
});
