const secretKeyPattern = /api[-_]?key|authorization|access.?token|refresh.?token|password|secret/i;
const emailPattern = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
const phonePattern = /\b(?:\+?1[-.\s]?)?(?:\(\d{3}\)|\d{3})[-.\s]?\d{3}[-.\s]?\d{4}\b/g;
let configuredSecret: string | undefined;

export function configureRedaction(secret?: string): void {
  configuredSecret = secret?.trim() || undefined;
}

export function redactText(value: string, additionalSecret?: string): string {
  let redacted = value.replace(emailPattern, "[REDACTED_EMAIL]").replace(phonePattern, "[REDACTED_PHONE]");
  if (configuredSecret) redacted = redacted.split(configuredSecret).join("[REDACTED_SECRET]");
  if (additionalSecret) redacted = redacted.split(additionalSecret).join("[REDACTED_SECRET]");
  return redacted;
}

function redactValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redactValue);
  if (typeof value === "string") return redactText(value);
  if (typeof value !== "object" || value === null) return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [
      key,
      secretKeyPattern.test(key) ? "[REDACTED_SECRET]" : redactValue(item)
    ])
  );
}

export function logEvent(
  level: "info" | "warn" | "error",
  event: string,
  fields: Record<string, unknown> = {}
): void {
  const record = redactValue({
    timestamp: new Date().toISOString(),
    level,
    event,
    ...fields
  });
  const output = JSON.stringify(record);
  if (level === "error") console.error(output);
  else if (level === "warn") console.warn(output);
  else console.info(output);
}
