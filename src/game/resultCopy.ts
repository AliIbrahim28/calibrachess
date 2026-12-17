/**
 * Games saved before Batch 4 stored result lines with a spaced em dash
 * ("Checkmate \u2014 White wins!"). UI copy uses no em dashes, so old
 * messages are tidied when shown.
 */
export function displayResultMessage(message: string): string {
  return message.replace(/\s*\u2014\s*/g, ', ');
}
