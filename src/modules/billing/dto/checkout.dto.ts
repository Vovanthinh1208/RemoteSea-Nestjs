import { z } from "zod";

export const checkoutSchema = z.object({
  jobId: z.string().cuid(),
  planType: z.enum(["STANDARD", "FEATURED", "HANDS_ON"]).optional(),
});

export type CheckoutDto = z.infer<typeof checkoutSchema>;

// POST /billing/confirm-session — the Stripe Checkout session id the
// success page received in its ?session_id= query string.
export const confirmSessionSchema = z.object({
  sessionId: z.string().trim().min(1).max(255),
});

export type ConfirmSessionDto = z.infer<typeof confirmSessionSchema>;
