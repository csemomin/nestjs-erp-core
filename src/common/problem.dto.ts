/** RFC 9457 problem document. Some codes add fields, such as "available" for INSUFFICIENT_STOCK. */
export class ProblemDto {
  type: string;
  title: string;
  /** @example 409 */
  status: number;
  /**
   * Stable and meant for programs. The detail text can change.
   * @example INSUFFICIENT_STOCK
   */
  code: string;
  detail: string;
  /** Quote this when reporting a problem; it is in the server log and the audit log. */
  requestId: string;
  /** One message per invalid field, for VALIDATION_FAILED. */
  errors?: string[];
}
