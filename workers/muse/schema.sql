CREATE TABLE IF NOT EXISTS brouillons (
  id TEXT PRIMARY KEY,
  jour TEXT NOT NULL,
  revision TEXT NOT NULL,
  etat TEXT NOT NULL,
  texte TEXT,
  cree_le TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS par_jour ON brouillons(jour);
CREATE TABLE IF NOT EXISTS suivi (
  id INTEGER PRIMARY KEY CHECK(id=1),
  passage TEXT,
  statut TEXT,
  test_avant TEXT
);
