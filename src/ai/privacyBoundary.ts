export type AiCallBoundary = {
  provider: string;
  model: string;
  localVsRemote: "local" | "remote";
  fieldsSent: string[];
  redactionsApplied: string[];
  retentionTrainingSetting: "not_sent" | "zero_retention" | "provider_default" | "unknown";
  userConsentState: "not_required_local" | "approved_for_case" | "denied" | "unknown";
  privacyTags: string[];
  sensitiveFields?: string[];
};

export function assertRemoteAiAllowed(boundary: AiCallBoundary): void {
  if (boundary.localVsRemote === "local") return;
  if (boundary.userConsentState !== "approved_for_case") {
    throw new Error("remote AI call requires explicit case-level user consent");
  }
  if (boundary.privacyTags.includes("local_only")) {
    throw new Error("remote AI call is blocked while the case is tagged local_only");
  }
  if (boundary.retentionTrainingSetting !== "zero_retention") {
    throw new Error("remote AI call requires a confirmed zero-retention setting");
  }
  const unredactedSensitive = (boundary.sensitiveFields ?? []).filter(
    (field) => boundary.fieldsSent.includes(field) && !boundary.redactionsApplied.includes(field)
  );
  if (unredactedSensitive.length > 0) {
    throw new Error(`remote AI call contains unredacted sensitive fields: ${unredactedSensitive.join(", ")}`);
  }
}
