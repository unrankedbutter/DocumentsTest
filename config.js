/*
 * Runtime configuration for Docs.
 *
 * The app works out of the box with local demo rooms (same browser, multiple tabs).
 * To sync shared documents and parties across devices, create a free Supabase
 * project, run supabase.sql in the SQL editor, then paste the project URL and
 * anon public key below. See README.md for the step-by-step setup.
 */
window.PAPERDOCS_CONFIG = {
  supabaseUrl: "",
  supabaseAnonKey: "",
  pollMs: 1400,
  heartbeatMs: 9000,

  // Shown in the share dialog and account panel.
  appName: "Docs",
  supportEmail: ""
};
