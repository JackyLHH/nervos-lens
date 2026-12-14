declare namespace Cloudflare {
  interface Env {
    DB?: D1Database;
    BUCKET?: R2Bucket;
    GROK_INTAKE_KEY?: string;
    GROK_RECEIPT_KEY?: string;
    X_REVIEWER_EMAIL?: string;
  }
}
