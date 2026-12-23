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
CREATE TABLE IF NOT EXISTS passages (
  id INTEGER PRIMARY KEY,
  passage TEXT NOT NULL,
  statut TEXT NOT NULL
);
CREATE TRIGGER IF NOT EXISTS conserver_passage
AFTER UPDATE OF statut ON suivi
WHEN NEW.statut <> 'lecture'
BEGIN
  INSERT INTO passages(passage,statut) VALUES(NEW.passage,NEW.statut);
  DELETE FROM passages WHERE id <= (SELECT MAX(id) FROM passages)-168;
END;
