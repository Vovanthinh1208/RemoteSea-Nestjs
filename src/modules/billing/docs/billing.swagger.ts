import { applyDecorators } from "@nestjs/common";
import {
  ApiBearerAuth,
  ApiBody,
  ApiCreatedResponse,
  ApiHeader,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from "@nestjs/swagger";
import {
  InternalServerErrorApiResponse,
  UnauthorizedApiResponse,
  rateLimitResponse,
} from "@/core/swagger/common.responses";
import {
  CheckoutRequestDto,
  CheckoutResponseDto,
  WebhookResponseDto,
} from "./billing.dto";
import {
  CheckoutRequestExample,
  CheckoutResponseExample,
  WebhookResponseExample,
} from "./billing.examples";
import {
  InvalidSignatureResponse,
  JobNotFoundResponse,
  JobNotPayableResponse,
  MissingSignatureResponse,
  ValidationErrorResponse,
} from "./billing.responses";

export const ApiBillingTag = () => applyDecorators(ApiTags("Billing"));

export const ApiCheckout = () =>
  applyDecorators(
    ApiBearerAuth("bearer"),
    ApiOperation({
      summary: "Create a Stripe Checkout session",
      description:
        "Creates a Stripe Checkout session for a DRAFT, unpaid job owned by the current user and stores the session id on the job. " +
        "Line item price comes from PLAN_PRICES[job.planType] in cents (STANDARD=15000, FEATURED=35000, HANDS_ON=120000).",
    }),
    ApiBody({
      type: CheckoutRequestDto,
      examples: { default: { value: CheckoutRequestExample } },
    }),
    ApiCreatedResponse({
      description: "Checkout session created",
      type: CheckoutResponseDto,
      schema: { example: CheckoutResponseExample },
    }),
    ValidationErrorResponse,
    JobNotPayableResponse,
    UnauthorizedApiResponse,
    JobNotFoundResponse,
    rateLimitResponse("10 req/60s per user"),
    InternalServerErrorApiResponse,
  );

export const ApiConfirmSession = () =>
  applyDecorators(
    ApiBearerAuth("bearer"),
    ApiOperation({
      summary: "Confirm a paid Stripe Checkout session",
      description:
        "Called by the checkout success page with the session id Stripe returned. Retrieves the session from Stripe, checks it is paid, " +
        "checks the caller is the OWNER of the job's company (404 otherwise, like checkout) and marks the job paid / submitted for review. " +
        "Idempotent with the Stripe webhook: a job already marked paid is returned unchanged.",
    }),
    ApiBody({
      schema: {
        type: "object",
        required: ["sessionId"],
        properties: {
          sessionId: { type: "string", example: "cs_test_a1b2c3" },
        },
      },
    }),
    ApiOkResponse({
      description: "Session confirmed",
      schema: {
        example: {
          success: true,
          jobId: "clx0job0000001",
          status: "PENDING_REVIEW",
        },
      },
    }),
    ValidationErrorResponse,
    UnauthorizedApiResponse,
    JobNotFoundResponse,
    rateLimitResponse("20 req/60s per user"),
    InternalServerErrorApiResponse,
  );

export const ApiWebhook = () =>
  applyDecorators(
    ApiOperation({
      summary: "Stripe webhook receiver",
      description:
        "On `checkout.session.completed`, marks the job paid, moves it to PENDING_REVIEW, and emails the employer. " +
        "**Auth**: no JWT/guard — authenticity is verified via the Stripe signature (`stripe.webhooks.constructEvent` against STRIPE_WEBHOOK_SECRET). " +
        "Relies on `rawBody: true` in main.ts. Non-`checkout.session.completed` events, or events missing `metadata.jobId`, are accepted (200) but are no-ops.",
    }),
    ApiHeader({
      name: "stripe-signature",
      required: true,
      description:
        "Stripe webhook signature, verified against STRIPE_WEBHOOK_SECRET",
    }),
    ApiBody({ description: "Raw Stripe Event JSON payload" }),
    ApiCreatedResponse({
      description: "Event processed (or accepted as a no-op)",
      type: WebhookResponseDto,
      schema: { example: WebhookResponseExample },
    }),
    MissingSignatureResponse,
    InvalidSignatureResponse,
    InternalServerErrorApiResponse,
  );

export const ApiReconcileStuckJobs = () =>
  applyDecorators(
    ApiOperation({
      summary: "Cron-triggered reconciliation of stuck paid jobs",
      description:
        "Finds jobs that are still PENDING_REVIEW well after planPaid flipped true — the webhook's own idempotency guard means a process crash (or a thrown error) between marking a job paid and its conditional auto-approval leaves it stuck forever with no automatic recovery. Re-evaluates auto-approval eligibility fresh for each and completes it if eligible. Meant for an external scheduler, not browser clients. " +
        "**Auth**: not JWT — requires the exact header `Authorization: Bearer <CRON_SECRET>`, same as `GET /jobs/cron/expire`.",
    }),
    ApiOkResponse({
      description: "Reconciliation summary",
      schema: { example: { checked: 1, approved: 1 } },
    }),
    ApiUnauthorizedResponse({
      description:
        "Missing or incorrect Authorization header (expected `Authorization: Bearer <CRON_SECRET>`)",
      schema: { example: { error: "Unauthorized" } },
    }),
    InternalServerErrorApiResponse,
  );
