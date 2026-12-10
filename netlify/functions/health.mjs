import { detectEmailProvider } from "./_lib/email.mjs";
import { jsonResponse } from "./_lib/security.mjs";

export default async function handler() {
  const provider = detectEmailProvider();
  return jsonResponse({
    status: "ok",
    service: "operation-blackout",
    emailConfigured: Boolean(provider),
    emailProvider: provider,
    adminConfigured: Boolean(process.env.ADMIN_PASSWORD),
    timestamp: new Date().toISOString(),
  });
}
