CREATE TABLE IF NOT EXISTS admin_activity (
  jour TEXT NOT NULL,
  pays TEXT NOT NULL,
  uid TEXT NOT NULL,
  connections INTEGER NOT NULL,
  email TEXT,
  PRIMARY KEY (jour, pays, uid)
);
CREATE INDEX IF NOT EXISTS admin_activity_email ON admin_activity(email) WHERE email IS NOT NULL;
CREATE TABLE IF NOT EXISTS admin_account_days (
  email TEXT NOT NULL,
  jour TEXT NOT NULL,
  pays TEXT NOT NULL,
  PRIMARY KEY (email, jour, pays)
);
CREATE INDEX IF NOT EXISTS admin_account_days_jour ON admin_account_days(jour);
