import {
  Body,
  Controller,
  Get,
  Post,
  Req,
  UseGuards,
  HttpCode,
} from "@nestjs/common";
import type { RawBodyRequest } from "@nestjs/common";
import type { Request } from "express";
import { BillingService } from "./billing.service";
import { checkoutSchema, type CheckoutDto } from "./dto/checkout.dto";
import { RATE_LIMITS } from "./constants";
import { ZodValidationPipe } from "@/core/pipes/zod-validation.pipe";
import { JwtAuthGuard } from "@/core/guards/jwt-auth.guard";
import { CronSecretGuard } from "@/modules/alerts/guards/cron-secret.guard";
import { CurrentUser } from "@/core/decorators/current-user.decorator";
import { CurrentResource } from "@/common/authorization/current-resource.decorator";
import { RateLimitService } from "@/common/services/rate-limit.service";
import { BadRequestApiException } from "@/common/exceptions/api.exception";
import { ErrorCode } from "@/common/exceptions/error-codes";
import type { AuthenticatedUser } from "@/common/interfaces/authenticated-user.interface";
import {
  JobPayerOwnershipGuard,
  type JobPayer,
} from "./guards/job-payer-ownership.guard";
import {
  ApiBillingTag,
  ApiCheckout,
  ApiReconcileStuckJobs,
  ApiWebhook,
} from "./docs/billing.swagger";

@ApiBillingTag()
@Controller("billing")
export class BillingController {
  constructor(
    private readonly billingService: BillingService,
    private readonly rateLimitService: RateLimitService,
  ) {}

  @ApiCheckout()
  @Post("checkout")
  @UseGuards(JwtAuthGuard, JobPayerOwnershipGuard)
  async checkout(
    @Req() req: Request,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentResource() job: JobPayer,
    @Body(new ZodValidationPipe(checkoutSchema)) body: CheckoutDto,
  ) {
    this.rateLimitService.enforce(
      `checkout:${user.id}`,
      RATE_LIMITS.CHECKOUT.limit,
      RATE_LIMITS.CHECKOUT.windowMs,
      req,
    );
    if (body.planType && body.planType !== job.planType) {
      throw new BadRequestApiException(
        "Checkout plan must match the job's selected plan",
      );
    }
    const origin =
      (req.headers.origin as string) || (req.headers.referer as string);
    const result = await this.billingService.createCheckoutSession(
      job,
      user.id,
      origin,
    );
    return { ...result, checkoutUrl: result.url };
  }

  @Post("checkout-session")
  @UseGuards(JwtAuthGuard, JobPayerOwnershipGuard)
  async checkoutSession(
    @Req() req: Request,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentResource() job: JobPayer,
    @Body(new ZodValidationPipe(checkoutSchema)) body: CheckoutDto,
  ) {
    return this.checkout(req, user, job, body);
  }

  @Post("confirm-session")
  @UseGuards(JwtAuthGuard)
  async confirmSession(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: { sessionId: string },
  ) {
    if (!body?.sessionId || typeof body.sessionId !== "string") {
      throw new BadRequestApiException("Missing sessionId");
    }
    return this.billingService.confirmSession(body.sessionId, user.id);
  }

  @ApiWebhook()
  @Post("webhook")
  @HttpCode(200)
  async webhook(@Req() req: RawBodyRequest<Request>) {
    const signature = req.headers["stripe-signature"];
    if (!signature || Array.isArray(signature) || !req.rawBody) {
      throw new BadRequestApiException(
        "Missing signature",
        ErrorCode.MISSING_WEBHOOK_SIGNATURE,
      );
    }
    return this.billingService.handleWebhookEvent(req.rawBody, signature);
  }

  // External scheduler only (CronSecretGuard, same as the other cron
  // endpoints) — never a user JWT.
  @ApiReconcileStuckJobs()
  @Get("cron/reconcile")
  @UseGuards(CronSecretGuard)
  reconcileStuckJobs() {
    return this.billingService.reconcileStuckJobs();
  }
}
