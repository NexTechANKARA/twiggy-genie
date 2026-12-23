export type ErrorCode =
  | "NOT_FOUND"
  | "ALLERGEN_BLOCKED"
  | "DIET_BLOCKED"
  | "RESTAURANT_CLOSED"
  | "OUT_OF_DELIVERY_AREA"
  | "CART_RESTAURANT_CONFLICT"
  | "QUANTITY_LIMIT"
  | "CART_EMPTY"
  | "CART_CHANGED"
  | "CONFIRMATION_INVALID"
  | "CONFIRMATION_EXPIRED"
  | "CONFIRMATION_USED"
  | "HIGH_VALUE_CONFIRMATION_REQUIRED"
  | "CANCEL_NOT_ALLOWED"
  | "EMAIL_TAKEN"
  | "WRONG_LOGIN";

/** A rule said no. The message and next step are safe to show to users and agents. */
export class RuleError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly next_step: string,
    readonly details: Record<string, unknown> = {},
  ) {
    super(message);
  }

  toJSON() {
    return { code: this.code, message: this.message, next_step: this.next_step, ...this.details };
  }
}
