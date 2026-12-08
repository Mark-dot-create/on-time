/**
 * The app's public notification key. It's public by design: browsers use it to
 * check that a notification really comes from this app. Its private half is
 * VAPID_PRIVATE_KEY in .env and Vercel's settings; never put that one here.
 */
export const VAPID_PUBLIC_KEY =
  "BDFM8jnCUCAUekx5gy7jIjhoo0dS3bQRKz5m3xL_k1mNOqTD1mltFniOWfPfhQgcOXIL1WtefrfpSjZx1jAJyC0";
